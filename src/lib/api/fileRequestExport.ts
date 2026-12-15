import { ApiError } from '@/lib/api/errors';
import { datasource } from '@/lib/datasource';
import { db } from '@/lib/db';
import { isCompleteFile } from '@/lib/db/models/file';
import { publicExportFilter } from '@/lib/db/models/fileRequest';
import { type fileRequests, files } from '@/lib/db/schema';
import { isThumbnail, sanitizeFilename } from '@/lib/fs';
import { log } from '@/lib/logger';
import { ZipArchive } from 'archiver';
import { and, desc, eq, gt, isNull, or } from 'drizzle-orm';
import { once } from 'events';
import type { FastifyReply } from 'fastify';

const logger = log('api').c('file-request').c('export');

export async function sendFileRequestExport(
  res: FastifyReply,
  request: Pick<typeof fileRequests.$inferSelect, 'id' | 'userId' | 'name'>,
  isOwner: boolean,
) {
  const received = await db
    .select({ id: files.id, name: files.name, originalName: files.originalName })
    .from(files)
    .where(
      and(
        eq(files.fileRequestId, request.id),
        eq(files.userId, request.userId),
        isCompleteFile(files, request.userId),
        isOwner ? undefined : publicExportFilter,
        isOwner ? undefined : or(isNull(files.deletesAt), gt(files.deletesAt, new Date())),
      ),
    )
    .orderBy(desc(files.createdAt), desc(files.id));

  if (!received.length) throw new ApiError(1025);

  const filename = `${request.name}.zip`;
  const fallback = filename.replace(/[^\x20-\x7e]|["\\]/g, '_');
  const zip = new ZipArchive({ zlib: { level: isOwner ? 9 : 1 } });
  const usedNames = new Set<string>();
  const controller = new AbortController();
  zip.once('close', () => controller.abort());

  try {
    for (const file of received) {
      if (isThumbnail(file.name)) continue;

      const stream = await datasource.get(file.name);
      if (!stream) {
        logger.warn('file unavailable for export', { file: file.id, fileRequest: request.id });
        continue;
      }

      if (!usedNames.size) {
        void res
          .type('application/zip')
          .header(
            'Content-Disposition',
            `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
          )
          .send(zip);
      }

      let name = (file.originalName && sanitizeFilename(file.originalName)) || file.name;
      while (usedNames.has(name)) name = `${file.id}_${name}`;
      usedNames.add(name);

      // Archiver queues streams immediately. Open the next file only once this entry has drained.
      try {
        controller.signal.throwIfAborted();
        stream.once('error', (error) => zip.destroy(error));
        zip.append(stream, { name });
        await once(zip, 'entry', { signal: controller.signal });
      } finally {
        stream.destroy();
      }
    }

    if (!usedNames.size) throw new ApiError(1025);
    await zip.finalize();
    logger.info('file request export completed', { fileRequest: request.id, files: usedNames.size });
  } catch (error) {
    if (!usedNames.size) throw error;
    zip.abort();
    zip.destroy(error as Error);
    if (!controller.signal.aborted)
      logger.error('file request export failed', { fileRequest: request.id, error });
  }
}
