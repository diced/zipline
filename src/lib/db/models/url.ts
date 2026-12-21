import { sharesRootRoute } from '@/lib/config';
import { db, type DbClient } from '@/lib/db';
import { urls } from '@/lib/db/schema';
import { discordComponentEmbedSchema, discordUrlPreviewModeSchema } from '@/lib/discord';
import { createId } from '@paralleldrive/cuid2';
import { and, inArray, ne, or, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-orm/zod';
import { z } from 'zod';
import { filePathsExist, lockFiles } from './file';

export const urlSchema = createSelectSchema(urls, {
  password: z.boolean(),
  discordPreviewMode: discordUrlPreviewModeSchema,
  discordComponentEmbed: discordComponentEmbedSchema.nullable(),
}).extend({
  similarity: z.number().optional(),
});

export type Url = z.infer<typeof urlSchema>;

function matchingIdentifiers(identifiers: string[]) {
  return or(
    inArray(urls.id, identifiers),
    inArray(urls.code, identifiers),
    inArray(urls.vanity, identifiers),
  );
}

export async function lockUrls(client: DbClient) {
  if (sharesRootRoute()) await lockFiles(client);
  await client.execute(sql`lock table ${urls} in share row exclusive mode`);
}

async function urlExists(identifiers: string[], client: DbClient, excludeId?: string) {
  const matches = await client
    .select({ id: urls.id })
    .from(urls)
    .where(and(matchingIdentifiers(identifiers), excludeId ? ne(urls.id, excludeId) : undefined))
    .limit(1);
  return matches.length > 0;
}

export async function urlIdentifiersExist(identifiers: string[], client: DbClient, excludeId?: string) {
  if (await urlExists(identifiers, client, excludeId)) return true;
  return sharesRootRoute() && filePathsExist(identifiers, client);
}

export async function getUrl(identifier: string, client: DbClient = db) {
  const matches = await client
    .select()
    .from(urls)
    .where(matchingIdentifiers([identifier]))
    .limit(2);
  return matches.length === 1 ? matches[0] : null;
}

export async function createUrlId(client: DbClient) {
  let id: string;
  do {
    id = createId();
  } while (await urlExists([id], client));
  return id;
}
