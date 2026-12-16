import { deleteStoredFile } from '../api/fileCleanup';
import { db } from '../db';
import { files } from '../db/schema';
import { log } from '../logger';
import { eq } from 'drizzle-orm';

const logger = log('serverutil').c('clearZeros');

export async function clearZerosFiles(): Promise<{ id: string; name: string }[]> {
  return db.select({ id: files.id, name: files.name }).from(files).where(eq(files.size, 0));
}

export async function clearZeros(zeroFiles: Awaited<ReturnType<typeof clearZerosFiles>>): Promise<string> {
  logger.info('preparing to clear files with a size of 0', { count: zeroFiles.length });

  let count = 0;
  for (const file of zeroFiles) {
    if (await deleteStoredFile(file, eq(files.size, 0))) count++;
  }

  logger.info('cleared files from the database with a size of 0', { count });
  return `Cleared ${count} files with a size of 0.`;
}
