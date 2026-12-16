import { datasource } from '@/lib/datasource';
import { db } from '@/lib/db';
import { lockFiles, type File } from '@/lib/db/models/file';
import { files, urls } from '@/lib/db/schema';
import { isThumbnail } from '@/lib/fs';
import { and, eq, gt, gte, lte, type SQL } from 'drizzle-orm';

export const expired = () => lte(files.deletesAt, new Date());
export const atMaxViews = (table: typeof files | typeof urls) =>
  and(gt(table.maxViews, 0), gte(table.views, table.maxViews))!;

export function deleteStoredFile(file: Pick<File, 'id' | 'name'>, condition?: SQL) {
  return db.transaction(async (tx) => {
    const [deleted] = await tx
      .delete(files)
      .where(and(eq(files.id, file.id), eq(files.name, file.name), condition))
      .returning({ name: files.name, size: files.size });

    if (deleted && !isThumbnail(deleted.name)) await datasource.delete(deleted.name);
    return deleted;
  });
}

export function deleteUnclaimedFile(name: string) {
  return db.transaction(async (tx) => {
    await lockFiles(tx);
    if (!(await tx.$count(files, eq(files.name, name)))) await datasource.delete(name);
  });
}
