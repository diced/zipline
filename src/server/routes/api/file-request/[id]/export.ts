import { verifyAccessToken } from '@/lib/accessToken';
import { ApiError } from '@/lib/api/errors';
import { datasource } from '@/lib/datasource';
import { db } from '@/lib/db';
import { findFileRequestBySlug } from '@/lib/db/models/fileRequest';
import { files } from '@/lib/db/schema';
import { normalizeFileRequestRoute } from '@/lib/fileRequestTypes';
import { isThumbnail, sanitizeFilename } from '@/lib/fs';
import { log } from '@/lib/logger';
import { secondlyRatelimit } from '@/lib/ratelimits';
import typedPlugin from '@/server/typedPlugin';
import { ZipArchive } from 'archiver';
import { and, desc, eq, gt, isNull, lt, or } from 'drizzle-orm';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { z } from 'zod';

const logger = log('api').c('file-request').c('[id]').c('export');

export const PATH = '/api/file-request/:id/export';

export default typedPlugin(
  async (server) => {
    server.get(
      PATH,
      {
        schema: {
          description: 'Download a ZIP archive of received files for a public file request when enabled.',
          params: z.object({ id: z.string() }),
          querystring: z.object({
            route: z.string().optional(),
          }),
        },
        ...secondlyRatelimit(10),
      },
      async (req, res) => {
        const route = req.query.route ? normalizeFileRequestRoute(req.query.route) : undefined;
        const row = await findFileRequestBySlug(req.params.id, route);
        if (!row) throw new ApiError(4012);

        const request = await db.query.fileRequests.findFirst({
          columns: {
            id: true,
            name: true,
            userId: true,
            showReceivedFiles: true,
            password: true,
          },
          where: { id: row.id },
        });
        if (!request) throw new ApiError(4012);
        if (!request.showReceivedFiles) throw new ApiError(9001);

        const tokenHeader = req.headers['x-zipline-file-request-token'];
        const accessToken = typeof tokenHeader === 'string' ? tokenHeader : undefined;
        if (request.password && !verifyAccessToken(accessToken, 'fileRequest', request.id))
          throw new ApiError(3004);

        const now = new Date();
        const received = await db
          .select({ id: files.id, name: files.name, originalName: files.originalName })
          .from(files)
          .where(
            and(
              eq(files.fileRequestId, request.id),
              eq(files.userId, request.userId),
              isNull(files.password),
              or(isNull(files.deletesAt), gt(files.deletesAt, now)),
              or(isNull(files.maxViews), lt(files.views, files.maxViews)),
            ),
          )
          .orderBy(desc(files.createdAt));

        if (!received.length) throw new ApiError(1025);

        logger.info(`public file request export requested: ${request.name}`, {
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

        const zip = new ZipArchive({ zlib: { level: 1 } });
        const streams: Readable[] = [];
        let failed = false;

        function failExport(error: unknown) {
          if (failed) return;
          failed = true;

          logger
            .error('error during public file request export zip creation', { fileRequest: request!.id })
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
              logger.warn('failed to get file stream for public file request export', {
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
        } catch (error) {
          failExport(error);
        }
      },
    );
  },
  { name: PATH },
);
