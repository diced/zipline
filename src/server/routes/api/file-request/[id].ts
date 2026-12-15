import { createAccessToken, verifyAccessToken } from '@/lib/accessToken';
import { ApiError } from '@/lib/api/errors';
import { config } from '@/lib/config';
import { verifyPassword } from '@/lib/crypto';
import { db } from '@/lib/db';
import { fileColumns, filePasswordExtra, formatPublicFiles, isCompleteFile } from '@/lib/db/models/file';
import {
  getPublicFileRequest,
  publicExportFilter,
  publicFileRequestSchema,
  type PublicFileRequest,
} from '@/lib/db/models/fileRequest';
import { files } from '@/lib/db/schema';
import { getFileRequestStatus } from '@/lib/fileRequestTypes';
import { secondlyRatelimit } from '@/lib/ratelimits';
import { fileRequestsMiddleware } from '@/server/middleware/fileRequests';
import typedPlugin from '@/server/typedPlugin';
import { and, count, eq, gt, isNull, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';

export type ApiFileRequestResponse = PublicFileRequest | { token: string };

const paramsSchema = z.object({ id: z.string() });
const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perpage: z.coerce.number().int().min(1).max(50).default(9),
});
export const PATH = '/api/file-request/:id';

export default typedPlugin(
  async (server) => {
    server.get(
      PATH,
      {
        preHandler: [fileRequestsMiddleware],
        schema: {
          description: 'Get the public details and limits for a file request link.',
          params: paramsSchema,
          querystring: querySchema,
          response: { 200: publicFileRequestSchema },
        },
      },
      async (req, res) => {
        const request = await getPublicFileRequest(req.params.id);
        if (!request) throw new ApiError(4012);

        const { password, userId, enabled: _enabled, ...details } = request;
        const response: PublicFileRequest = {
          ...details,
          passwordProtected: !!password,
          open: getFileRequestStatus(request) === 'open',
        };
        const tokenHeader = req.headers['x-zipline-file-request-token'];
        const accessToken = typeof tokenHeader === 'string' ? tokenHeader : undefined;
        if (
          request.showReceivedFiles &&
          (!password || verifyAccessToken(accessToken, 'fileRequest', request.id))
        ) {
          const { page, perpage } = req.query;
          const now = new Date();
          const fileFilter = (file: typeof files) =>
            and(
              eq(file.fileRequestId, request.id),
              eq(file.userId, userId),
              isCompleteFile(file, userId),
              or(isNull(file.deletesAt), gt(file.deletesAt, now)),
              or(isNull(file.maxViews), lt(file.views, file.maxViews)),
            )!;

          const [fileRows, [stats]] = await Promise.all([
            db.query.files.findMany({
              columns: fileColumns,
              extras: filePasswordExtra,
              where: { RAW: fileFilter },
              orderBy: { createdAt: 'desc', id: 'desc' },
              offset: (page - 1) * perpage,
              limit: perpage,
              with: { thumbnail: { columns: { path: true } } },
            }),
            db
              .select({
                total: count(),
                canExport: sql<boolean>`count(*) filter (where ${publicExportFilter}) > 0`,
              })
              .from(files)
              .where(fileFilter(files)),
          ]);

          response.files = formatPublicFiles(fileRows);
          response.filesTotal = stats.total;
          response.filesPages = Math.max(1, Math.ceil(stats.total / perpage));
          response.canExport = stats.canExport;
        }

        return res.send(response);
      },
    );

    server.post(
      PATH,
      {
        preHandler: [fileRequestsMiddleware],
        schema: {
          description: 'Verify a file request password and return a short-lived upload token.',
          params: paramsSchema,
          body: z.object({ password: z.string().max(256) }),
          response: { 200: z.object({ token: z.string() }) },
        },
        ...secondlyRatelimit(10),
      },
      async (req, res) => {
        const request = await getPublicFileRequest(req.params.id);
        if (!request) throw new ApiError(4012);
        if (!request.showReceivedFiles && getFileRequestStatus(request) !== 'open') throw new ApiError(1073);
        if (!request.password || !(await verifyPassword(req.body.password, request.password)))
          throw new ApiError(3005);

        const token = createAccessToken({ type: 'fileRequest', id: request.id, expiresIn: 2 * 60 * 60_000 });
        res.setCookie(`zipline_file_request_${request.id}`, token, {
          httpOnly: true,
          sameSite: 'strict',
          secure: config.core.returnHttpsUrls,
          path: '/api/file-request',
          maxAge: 2 * 60 * 60,
        });

        return res.send({ token });
      },
    );
  },
  { name: PATH },
);
