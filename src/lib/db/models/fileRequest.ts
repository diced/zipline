import { verifyAccessToken } from '@/lib/accessToken';
import { ApiError } from '@/lib/api/errors';
import { partialReservations } from '@/lib/api/partial';
import { config } from '@/lib/config';
import { db, type DbClient } from '@/lib/db';
import { fileRequests, files, filesToTags, folders, tags } from '@/lib/db/schema';
import { fileRequestAccepts, getFileRequestStatus } from '@/lib/fileRequestTypes';
import { discordComponentEmbedSchema, discordFileRequestPreviewModeSchema } from '@/lib/discord';
import { formatRootUrl } from '@/lib/url';
import { and, count, desc, eq, getColumns, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-orm/zod';
import { z } from 'zod';
import { fileSchema } from './file';

export const fileRequestScalarSchema = createSelectSchema(fileRequests, {
  allowedTypes: z.array(z.string()),
  tagIds: z.array(z.string()),
  discordPreviewMode: discordFileRequestPreviewModeSchema,
  discordComponentEmbed: discordComponentEmbedSchema.nullable(),
}).omit({ password: true, userId: true });

export const fileRequestSchema = fileRequestScalarSchema.extend({
  passwordProtected: z.boolean(),
  receivedFiles: z.number(),
  receivedBytes: z.number(),
  folderName: z.string().nullable(),
});

export const publicFileRequestSchema = fileRequestSchema
  .pick({
    id: true,
    vanity: true,
    name: true,
    description: true,
    expiresAt: true,
    maxFiles: true,
    maxBytes: true,
    closeAtBytes: true,
    allowedTypes: true,
    showReceivedFiles: true,
    allowUploaderInfo: true,
    allowUploadOptions: true,
    passwordProtected: true,
    receivedFiles: true,
    receivedBytes: true,
  })
  .extend({
    open: z.boolean(),
    files: z.array(fileSchema).optional(),
    canExport: z.boolean().optional(),
    filesPages: z.number().optional(),
    filesTotal: z.number().optional(),
  });

export type FileRequest = z.infer<typeof fileRequestSchema>;
export type PublicFileRequest = z.infer<typeof publicFileRequestSchema>;

export const publicExportFilter = and(isNull(files.password), isNull(files.maxViews));

const { password, userId, ...fileRequestColumns } = getColumns(fileRequests);
const {
  folderId: _folderId,
  tagIds: _tagIds,
  discordPreviewMode: _discordPreviewMode,
  discordComponentEmbed: _discordComponentEmbed,
  ...publicRequestColumns
} = fileRequestColumns;
const fileRequestUsage = {
  receivedFiles: count(files.id),
  receivedBytes: sql<number>`coalesce(sum(${files.size}), 0)`.mapWith(Number),
};

function matchesSlug(slug: string) {
  return or(eq(fileRequests.id, slug), eq(fileRequests.vanity, slug));
}

export async function listFileRequests(userId: string, id?: string, client: DbClient = db) {
  return client
    .select({
      ...fileRequestColumns,
      passwordProtected: isNotNull(fileRequests.password).mapWith(Boolean),
      ...fileRequestUsage,
      folderName: folders.name,
    })
    .from(fileRequests)
    .leftJoin(files, eq(files.fileRequestId, fileRequests.id))
    .leftJoin(folders, eq(folders.id, fileRequests.folderId))
    .where(and(eq(fileRequests.userId, userId), id ? eq(fileRequests.id, id) : undefined))
    .groupBy(fileRequests.id, folders.name)
    .orderBy(desc(fileRequests.createdAt));
}

export async function getPublicFileRequest(slug: string, client: DbClient = db) {
  const [request] = await client
    .select({ ...publicRequestColumns, userId, password, ...fileRequestUsage })
    .from(fileRequests)
    .leftJoin(files, eq(files.fileRequestId, fileRequests.id))
    .where(matchesSlug(slug))
    .groupBy(fileRequests.id)
    .limit(1);

  return request ?? null;
}

export async function findFileRequestBySlug(slug: string, client: DbClient = db) {
  const [request] = await client
    .select({
      id: fileRequests.id,
      userId: fileRequests.userId,
      name: fileRequests.name,
      description: fileRequests.description,
      vanity: fileRequests.vanity,
      showReceivedFiles: fileRequests.showReceivedFiles,
      password: fileRequests.password,
      discordPreviewMode: fileRequests.discordPreviewMode,
      discordComponentEmbed: fileRequests.discordComponentEmbed,
    })
    .from(fileRequests)
    .where(matchesSlug(slug))
    .limit(1);

  return request ?? null;
}

export async function fileRequestIdentifierExists(
  identifier: string,
  excludeId?: string,
  client: DbClient = db,
) {
  const condition = matchesSlug(identifier);
  const [existing] = await client
    .select({ id: fileRequests.id })
    .from(fileRequests)
    .where(excludeId ? and(condition, ne(fileRequests.id, excludeId)) : condition)
    .limit(1);

  return Boolean(existing);
}

export async function findOpenFolderFileRequest(folderId: string, client: DbClient = db) {
  if (!config.features.fileRequests) return null;

  const candidates = await client
    .select({
      id: fileRequests.id,
      vanity: fileRequests.vanity,
      enabled: fileRequests.enabled,
      expiresAt: fileRequests.expiresAt,
      maxFiles: fileRequests.maxFiles,
      closeAtBytes: fileRequests.closeAtBytes,
      ...fileRequestUsage,
    })
    .from(fileRequests)
    .leftJoin(files, eq(files.fileRequestId, fileRequests.id))
    .where(and(eq(fileRequests.folderId, folderId), eq(fileRequests.enabled, true)))
    .groupBy(fileRequests.id)
    .orderBy(desc(fileRequests.createdAt));

  const openRequest = candidates.find((request) => getFileRequestStatus(request) === 'open');
  return openRequest ? formatRootUrl(config.fileRequests.route, openRequest.vanity ?? openRequest.id) : null;
}

export async function getFileRequestUploadContext(
  id: string,
  accessToken: string | undefined,
  tx?: DbClient,
) {
  if (!config.features.fileRequests) throw new ApiError(3020);

  const query = (tx ?? db).select().from(fileRequests).where(eq(fileRequests.id, id));
  const [request] = await (tx ? query.for('update') : query);
  if (!request) throw new ApiError(4012);
  if (!request.enabled || (request.expiresAt && request.expiresAt <= new Date())) throw new ApiError(1073);
  if (request.password && !verifyAccessToken(accessToken, 'fileRequest', request.id))
    throw new ApiError(3004);

  return request;
}

export async function validateFileRequestUpload(
  { id, token }: { id: string; token?: string },
  incoming: { size: number; type: string; filename: string }[],
  tx: DbClient,
) {
  const request = await getFileRequestUploadContext(id, token, tx);

  if (incoming.some((file) => !fileRequestAccepts(file.type, file.filename, request.allowedTypes)))
    throw new ApiError(1075);

  if (request.maxFiles === null && request.maxBytes === null && request.closeAtBytes === null) return;

  const [usage] = await tx
    .select(fileRequestUsage)
    .from(files)
    .where(and(eq(files.fileRequestId, request.id), eq(files.userId, request.userId)));
  const reserved = partialReservations('fileRequestId', request.id);
  const nextFiles = usage.receivedFiles + reserved.files + incoming.length;
  const usedBytes = usage.receivedBytes + reserved.size;
  const byteLimit = Math.min(request.maxBytes ?? Infinity, request.closeAtBytes ?? Infinity);
  const incomingBytes = incoming.reduce((total, file) => total + file.size, 0);

  if (request.maxFiles !== null && nextFiles > request.maxFiles) throw new ApiError(1074);
  if (usedBytes >= byteLimit || usedBytes + incomingBytes > byteLimit) throw new ApiError(1074);
}

export async function tagFileRequestUploads(
  request: Pick<typeof fileRequests.$inferSelect, 'userId' | 'tagIds'>,
  uploaded: { id: string }[],
  tx: DbClient,
) {
  if (!request.tagIds.length) return;
  const valid = await tx
    .select({ id: tags.id })
    .from(tags)
    .where(and(inArray(tags.id, request.tagIds), eq(tags.userId, request.userId)));
  if (!valid.length) return;

  await tx
    .insert(filesToTags)
    .values(uploaded.flatMap((file) => valid.map((tag) => ({ fileId: file.id, tagId: tag.id }))))
    .onConflictDoNothing();
}
