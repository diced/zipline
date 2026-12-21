import { config, sharesRootRoute } from '@/lib/config';
import { db, type DbClient } from '@/lib/db';
import { files, incompleteFiles, urls } from '@/lib/db/schema';
import { getFileStem, isThumbnail } from '@/lib/fs';
import { formatRootUrl } from '@/lib/url';
import { and, eq, getColumns, inArray, isNotNull, ne, notInArray, or, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-orm/zod';
import { z } from 'zod';
import { tagColumns, tagSchema } from './tag';

export type FileInsert = typeof files.$inferInsert;
export type FileUpdate = Partial<Omit<FileInsert, 'id' | 'createdAt' | 'updatedAt'>>;

export const fileColumns = { userId: false, password: false, fileRequestId: false } as const;

const {
  password: _password,
  userId: _userId,
  fileRequestId: _fileRequestId,
  ...fileDeleteColumns
} = getColumns(files);

export const filePasswordExtra = {
  password: (file: typeof files) => isNotNull(file.password).mapWith(Boolean).as('password'),
} as const;

export const fileRelations = {
  thumbnail: { columns: { path: true } },
  tags: { columns: tagColumns },
} as const;

const fileOwnerRelations = {
  ...fileRelations,
  user: { columns: { id: true, role: true } },
} as const;

export function isCompleteFile(file: typeof files, userId: string) {
  const incompleteIds = db
    .select({ id: sql<string>`${incompleteFiles.metadata}->'file'->>'id'` })
    .from(incompleteFiles)
    .where(and(eq(incompleteFiles.userId, userId), ne(incompleteFiles.status, 'COMPLETE')));

  return notInArray(file.id, incompleteIds);
}

export async function lockFiles(client: DbClient) {
  await client.execute(sql`lock table ${files} in share row exclusive mode`);
}

export async function filePathsExist(paths: string[], client: DbClient, excludeId?: string) {
  const stems = config.files.extensionlessUrls ? paths.filter((path) => !path.includes('.')) : [];
  const match = or(
    inArray(files.name, paths),
    stems.length ? inArray(sql`split_part(${files.name}, '.', 1)`, stems) : undefined,
  );
  const [file] = await client
    .select({ id: files.id })
    .from(files)
    .where(and(match, excludeId ? ne(files.id, excludeId) : undefined))
    .limit(1);
  return !!file;
}

export async function fileNamesExist(names: string[], client: DbClient, excludeId?: string) {
  const stems = config.files.extensionlessUrls ? names.map(getFileStem) : names;
  if (new Set(stems).size !== names.length || (await filePathsExist(stems, client, excludeId))) return true;
  if (!sharesRootRoute()) return false;

  const paths = config.files.extensionlessUrls ? [...names, ...stems] : names;
  const [url] = await client
    .select({ id: urls.id })
    .from(urls)
    .where(or(inArray(urls.code, paths), inArray(urls.vanity, paths)))
    .limit(1);
  return !!url;
}

export async function importFiles(data: FileInsert[]) {
  const names = data.map((file) => file.name);
  return db.transaction(async (tx) => {
    await lockFiles(tx);
    if (await fileNamesExist(names, tx)) return [];
    return tx.insert(files).values(data).returning({ id: files.id });
  });
}

export async function getFile(identifier: string, client: DbClient = db) {
  const row = await client.query.files.findFirst({
    columns: fileColumns,
    where: { OR: [{ id: identifier }, { name: identifier }] },
    with: fileOwnerRelations,
  });
  if (row && isThumbnail(row.name)) return null;

  return row ?? null;
}

export async function getFilesWithUser(ids: string[], client: DbClient = db) {
  if (!ids.length) return [];

  return client.query.files.findMany({
    columns: { id: true, name: true, userId: true, folderId: true },
    where: { id: { in: ids } },
    with: { user: { columns: { id: true, role: true } } },
  });
}

export async function updateFiles(ids: string[], data: FileUpdate, userId?: string, client: DbClient = db) {
  if (!ids.length) return 0;

  const rows = await client
    .update(files)
    .set(data)
    .where(and(inArray(files.id, ids), userId ? eq(files.userId, userId) : undefined))
    .returning({ id: files.id });
  return rows.length;
}

export async function removeFile(id: string, client: DbClient = db) {
  const rows = await client.delete(files).where(eq(files.id, id)).returning(fileDeleteColumns);

  return rows[0] ?? null;
}

export async function removeFiles(ids: string[], client: DbClient = db) {
  if (!ids.length) return 0;

  const rows = await client.delete(files).where(inArray(files.id, ids)).returning({ id: files.id });
  return rows.length;
}

export function formatFiles<T extends Partial<File>>(rows: T[]): T[] {
  for (const file of rows) {
    if (file.name) file.url = formatRootUrl(config.files.route, file.name);
  }
  return rows;
}

export function formatPublicFiles<T extends Partial<File>>(rows: T[], folderId: string | null = null) {
  return formatFiles(rows).map((file) => ({ ...file, folderId, uploaderName: null, uploaderNote: null }));
}

export const fileSchema = createSelectSchema(files, {
  createdAt: (schema) => z.union([schema, z.string()]),
  updatedAt: (schema) => z.union([schema, z.string()]),
  deletesAt: (schema) => z.union([schema, z.string()]),
  maxViews: (schema) => schema.optional(),
  password: z.boolean().nullable().optional(),
  anonymous: (schema) => schema.optional(),
})
  .omit({ userId: true, fileRequestId: true })
  .extend({
    thumbnail: z.object({ path: z.string() }).nullable(),
    tags: z.array(tagSchema).optional(),
    url: z.string().optional(),
    similarity: z.number().optional(),
  });

export type File = z.infer<typeof fileSchema>;

export type FilePreview = Pick<File, 'id' | 'name' | 'type' | 'size' | 'thumbnail' | 'password'>;
