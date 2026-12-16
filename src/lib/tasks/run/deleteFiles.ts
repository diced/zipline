import { deleteStoredFile, expired } from '@/lib/api/fileCleanup';
import { bytes } from '@/lib/bytes';
import { db } from '@/lib/db';
import { files } from '@/lib/db/schema';
import type Logger from '@/lib/logger';
import type { SQL } from 'drizzle-orm';
import { IntervalTask } from '..';

export async function deleteMatchingFiles(logger: Logger, condition: SQL, reason: string) {
  const candidates = await db.select({ id: files.id, name: files.name }).from(files).where(condition);
  logger.debug(`found ${candidates.length} ${reason}`, { files: candidates.map((file) => file.name) });

  const deleted = [];
  for (const file of candidates) {
    try {
      const removed = await deleteStoredFile(file, condition);
      if (removed) deleted.push(removed);
    } catch (error) {
      logger.error('failed to delete file from datasource', { file: file.name, error });
    }
  }

  if (deleted.length)
    logger.info(`deleted ${deleted.length} ${reason}`, {
      size: bytes(deleted.reduce((total, file) => total + file.size, 0)),
      files: deleted.map((file) => file.name),
    });
}

export default function deleteFiles() {
  return async function (this: IntervalTask) {
    await deleteMatchingFiles(this.logger, expired(), 'expired files');
  };
}
