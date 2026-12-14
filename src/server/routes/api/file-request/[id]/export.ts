import { verifyAccessToken } from '@/lib/accessToken';
import { ApiError } from '@/lib/api/errors';
import { datasource } from '@/lib/datasource';
import { db } from '@/lib/db';
import { findFileRequestBySlug } from '@/lib/db/models/fileRequest';
import { files, incompleteFiles } from '@/lib/db/schema';
import { isThumbnail, sanitizeFilename } from '@/lib/fs';
import { log } from '@/lib/logger';
import { secondlyRatelimit } from '@/lib/ratelimits';
import { parseUserToken } from '@/server/middleware/user';
import { getSession } from '@/server/session';
import typedPlugin from '@/server/typedPlugin';
import { ZipArchive } from 'archiver';
import { and, desc, eq, gt, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { z } from 'zod';

const logger = log('api').c('file-request').c('[id]').c('export');

export const PATH = '/api/file-request/:id/export';

async function getOptionalUserId(req: FastifyRequest, res: FastifyReply): Promise<string | null> {
  const authorization = req.headers.authorization;
  if (authorization) {
    const token = parseUserToken(authorization, true);
    if (!token) return null;

    const user = await db.query.users.findFirst({
      columns: { id: true },
      where: { token },
    });
    return user?.id ?? null;
  }

  if (!req.cookies['zipline_session']) return null;

  const session = await getSession(req, res);
  if (session.tokenAuth || !session.id || !session.sessionId) return null;

  const user = await db.query.users.findFirst({
    columns: { id: true },
    where: { sessions: { id: session.sessionId } },
  });
  return user?.id ?? null;
}

export default typedPlugin(
  async (server) => {
    server.get(
      PATH,
      {
        schema: {
          description:
            'Download a ZIP archive of received files for a file request. Owners can always export; public visitors require showReceivedFiles and a valid access token when password-protected.',
          params: z.object({ id: z.string() }),
          querystring: z.object({
            token: z.string().optional(),
          }),
        },
        ...secondlyRatelimit(10),
      },
      async (req, res) => {
        const row = await findFileRequestBySlug(req.params.id);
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

        const userId = await getOptionalUserId(req, res);
        const isOwner = userId === request.userId;

        if (!isOwner) {
          if (!request.showReceivedFiles) throw new ApiError(9001);

          const tokenHeader = req.headers['x-zipline-file-request-token'];
          const cookieToken = req.cookies[`zipline_file_request_${request.id}`];
          const accessToken =
            cookieToken || (typeof tokenHeader === 'string' ? tokenHeader : undefined) || req.query.token;
          if (request.password && !verifyAccessToken(accessToken, 'fileRequest', request.id))
            throw new ApiError(3004);
        }

        const now = new Date();
        const incompleteIds = db
          .select({ id: sql<string>`${incompleteFiles.metadata}->'file'->>'id'` })
          .from(incompleteFiles)
          .where(and(eq(incompleteFiles.userId, request.userId), ne(incompleteFiles.status, 'COMPLETE')));
        const received = await db
          .select({ id: files.id, name: files.name, originalName: files.originalName })
          .from(files)
          .where(
            and(
              eq(files.fileRequestId, request.id),
              eq(files.userId, request.userId),
              notInArray(files.id, incompleteIds),
              ...(isOwner
                ? []
                : [
                    isNull(files.password),
                    isNull(files.maxViews),
                    or(isNull(files.deletesAt), gt(files.deletesAt, now)),
                  ]),
            ),
          )
          .orderBy(desc(files.createdAt));

        if (!received.length) throw new ApiError(1025);

        logger.info(`file request export requested: ${request.name}`, {
          fileRequest: request.id,
          ...(isOwner ? { user: userId } : {}),
        });

        res.hijack();

        const dl = `${request.name}.zip`;
        const sanitized = dl.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');

        res.raw.setHeader('Content-Type', 'application/zip');
        res.raw.setHeader(
          'Content-Disposition',
          `attachment; filename="${sanitized}"; filename*=UTF-8''${encodeURIComponent(dl)}`,
        );

        const zip = new ZipArchive({ zlib: { level: isOwner ? 9 : 1 } });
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
        } catch (error) {
          failExport(error);
        }
      },
    );
  },
  { name: PATH },
);
