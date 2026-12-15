import { ApiError } from '@/lib/api/errors';
import { hashPassword } from '@/lib/crypto';
import { db } from '@/lib/db';
import {
  fileRequestIdentifierExists,
  fileRequestSchema,
  listFileRequests,
  type FileRequest,
} from '@/lib/db/models/fileRequest';
import { getOwnedFolder } from '@/lib/db/models/folder';
import type { User } from '@/lib/db/models/user';
import { fileRequests, tags } from '@/lib/db/schema';
import {
  discordComponentEmbedSchema,
  discordFileRequestPreviewModeSchema,
  validateDiscordFileRequestPreview,
} from '@/lib/discord';
import { isValidFileRequestVanity, normalizeAllowedTypes } from '@/lib/fileRequestTypes';
import { log } from '@/lib/logger';
import { zStringTrimmed } from '@/lib/validation';
import { fileRequestsMiddleware } from '@/server/middleware/fileRequests';
import { userMiddleware } from '@/server/middleware/user';
import typedPlugin from '@/server/typedPlugin';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

export type ApiUserFileRequestsResponse = FileRequest[] | FileRequest;

export const fileRequestInputSchema = z.object({
  name: zStringTrimmed.max(120),
  vanity: z
    .string()
    .trim()
    .max(100)
    .refine(
      (str) => str === '' || isValidFileRequestVanity(str),
      'Vanity can only contain letters, numbers, hyphens, and underscores.',
    )
    .transform((str) => str || null)
    .nullish(),
  description: z
    .string()
    .trim()
    .max(2000)
    .transform((str) => str || null)
    .nullish(),
  enabled: z.boolean().optional(),
  showReceivedFiles: z.boolean().optional(),
  allowUploaderInfo: z.boolean().optional(),
  allowUploadOptions: z.boolean().optional(),
  discordPreviewMode: discordFileRequestPreviewModeSchema.optional(),
  discordComponentEmbed: discordComponentEmbedSchema.nullish(),
  tagIds: z.array(z.string()).max(50).optional(),
  password: z.string().max(256).nullish(),
  expiresAt: z.coerce.date().nullish(),
  maxFiles: z.number().int().min(1).max(1000).nullish(),
  maxBytes: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).nullish(),
  closeAtBytes: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).nullish(),
  allowedTypes: z
    .array(z.string().max(120))
    .max(50)
    .transform(normalizeAllowedTypes)
    .refine(
      (types) =>
        types.length <= 50 &&
        types.every(
          (type) =>
            /^[a-z0-9][a-z0-9+_-]*$/.test(type) ||
            /^[a-z0-9][a-z0-9.+-]*\/(?:\*|[a-z0-9][a-z0-9.+-]*)$/.test(type),
        ),
      'Allowed types must be file extensions or MIME types.',
    )
    .optional(),
  folderId: zStringTrimmed.nullish(),
});

export async function prepareFileRequest(
  input: Partial<z.infer<typeof fileRequestInputSchema>>,
  user: User,
  current?: Pick<
    FileRequest,
    | 'id'
    | 'vanity'
    | 'expiresAt'
    | 'maxBytes'
    | 'closeAtBytes'
    | 'discordPreviewMode'
    | 'discordComponentEmbed'
  >,
) {
  const { maxBytes, closeAtBytes, discordPreviewMode, discordComponentEmbed } = { ...current, ...input };
  if (maxBytes && closeAtBytes && closeAtBytes > maxBytes)
    throw new ApiError(1000, 'The storage closing size cannot exceed the storage limit.');
  if (
    input.expiresAt &&
    input.expiresAt.getTime() !== current?.expiresAt?.getTime() &&
    input.expiresAt <= new Date()
  )
    throw new ApiError(1000, 'Expiration must be in the future.');

  validateDiscordFileRequestPreview(discordPreviewMode, discordComponentEmbed, user);

  if (input.folderId && !(await getOwnedFolder(input.folderId, user.id))) throw new ApiError(4001);
  if (
    input.vanity &&
    input.vanity !== current?.vanity &&
    (await fileRequestIdentifierExists(input.vanity, current?.id))
  )
    throw new ApiError(1042);

  const data = { ...input };
  if (discordPreviewMode !== 'components' && discordComponentEmbed) data.discordComponentEmbed = null;
  if (input.tagIds?.length) {
    const owned = await db
      .select({ id: tags.id })
      .from(tags)
      .where(and(eq(tags.userId, user.id), inArray(tags.id, input.tagIds)));
    data.tagIds = owned.map((tag) => tag.id);
  }
  if (input.password !== undefined)
    data.password = input.password ? await hashPassword(input.password) : null;

  return data;
}

const logger = log('api').c('user').c('file-requests');
export const PATH = '/api/user/file-requests';

export default typedPlugin(
  async (server) => {
    server.get(
      PATH,
      {
        schema: {
          description: 'List file request links owned by the authenticated user.',
          response: { 200: z.array(fileRequestSchema) },
          tags: ['auth'],
        },
        preHandler: [userMiddleware, fileRequestsMiddleware],
      },
      async (req, res) => res.send(await listFileRequests(req.user.id)),
    );

    server.post(
      PATH,
      {
        schema: {
          description: 'Create an upload-only file request link.',
          body: fileRequestInputSchema,
          response: { 200: fileRequestSchema },
          tags: ['auth'],
        },
        preHandler: [userMiddleware, fileRequestsMiddleware],
      },
      async (req, res) => {
        const data = await prepareFileRequest(req.body, req.user);
        const [created] = await db
          .insert(fileRequests)
          .values({ ...data, userId: req.user.id, name: req.body.name })
          .returning({ id: fileRequests.id });
        if (!created) throw new ApiError(9005);

        const [request] = await listFileRequests(req.user.id, created.id);
        if (!request) throw new ApiError(9005);

        logger.info('file request created', { user: req.user.id, fileRequest: request.id });
        return res.send(request);
      },
    );
  },
  { name: PATH },
);
