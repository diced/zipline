import { ApiError } from '@/lib/api/errors';
import { datasource } from '@/lib/datasource';
import { db } from '@/lib/db';
import { files } from '@/lib/db/schema';
import { isThumbnail, sanitizeFilename } from '@/lib/fs';
import { log } from '@/lib/logger';
import { userMiddleware } from '@/server/middleware/user';
import typedPlugin from '@/server/typedPlugin';
import { ZipArchive } from 'archiver';
import { and, desc, eq } from 'drizzle-orm';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { z } from 'zod';

export type ApiUserFileRequestsIdExportResponse = null;

const logger = log('api').c('user').c('file-requests').c('[id]').c('export');

export const PATH = '/api/user/file-requests/:id/export';

export default typedPlugin(
  async (server) => {
    server.get(
      PATH,
      {
        schema: {
          description: 'Download a ZIP archive of all files received through a file request.',
          params: z.object({ id: z.string() }),
          tags: ['auth'],
        },
        preHandler: [userMiddleware],
      },
      async (req, res) => {
        const request = await db.query.fileRequests.findFirst({
          columns: { id: true, name: true, userId: true },
          where: { id: req.params.id, userId: req.user.id },
        });
        if (!request) throw new ApiError(4012);

        const received = await db
          .select({ id: files.id, name: files.name, originalName: files.originalName })
          .from(files)
          .where(and(eq(files.fileRequestId, request.id), eq(files.userId, req.user.id)))
          .orderBy(desc(files.createdAt));

        if (!received.length) throw new ApiError(1025);

        logger.info(`file request export requested: ${request.name}`, {
          user: req.user.id,
          fileRequest: request.id,
        });

        res.hijack();

        const dl = `${request.name}.zip`;
        const sanitized = dl.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');

        res.raw.setHeader('Content-Type', 'application/zip');
        res.raw.setHeader(
          'Content-Disposition',
          `attachment; filename="${sanitized}"; filename*=UTF-8''${encodeURIComponent(dl)}`,
        );

        const zip = new ZipArchive({ zlib: { level: 9 } });
        const streams: Readable[] = [];
        let failed = false;

        function failExport(error: unknown) {
          if (failed) return;
          failed = true;

          logger
            .error('error during file request export zip creation', { fileRequest: request!.id })
            .error(error as Error);
          zip.abort();
          zip.destroy();
          for (const stream of streams) stream.destroy();
          res.raw.destroy();
        }

        const completed = pipeline(zip, res.raw);
        void completed.catch(failExport);

        try {
          const usedNames = new Set<string>();
          let fileCount = 0;

          for (const file of received) {
            if (isThumbnail(file.name)) continue;

            const stream = await datasource.get(file.name);
            if (zip.destroyed) {
              stream?.destroy();
              return;
            }
            if (!stream) {
              logger.warn('failed to get file stream for file request export', {
                file: file.id,
                fileRequest: request.id,
              });
              continue;
            }

            const preferred = (file.originalName && sanitizeFilename(file.originalName)) || file.name;
            let entryName = preferred;
            if (usedNames.has(entryName)) entryName = `${file.id}_${preferred}`;
            usedNames.add(entryName);

            streams.push(stream);
            stream.once('error', (error) => zip.destroy(error));
            zip.append(stream, { name: entryName });
            fileCount++;
          }

          if (failed) return;

          if (fileCount === 0) {
            zip.abort();
            await completed;
            return;
          }

          await zip.finalize();
          await completed;

          logger.info(`file request export completed: ${request.name}`, {
            user: req.user.id,
            fileRequest: request.id,
            files: fileCount,
          });
        } catch (error) {
          failExport(error);
        }
      },
    );
  },
  { name: PATH },
);
