import { createAccessToken, verifyAccessToken } from '@/lib/accessToken';
import { ApiError } from '@/lib/api/errors';
import { config } from '@/lib/config';
import { verifyPassword } from '@/lib/crypto';
import { db } from '@/lib/db';
import { fileColumns, filePasswordExtra, formatFiles } from '@/lib/db/models/file';
import {
  fileRequestIsOpen,
  findFileRequestBySlug,
  listFileRequests,
  publicFileRequestSchema,
  type PublicFileRequest,
} from '@/lib/db/models/fileRequest';
import { files, incompleteFiles } from '@/lib/db/schema';
import { secondlyRatelimit } from '@/lib/ratelimits';
import typedPlugin from '@/server/typedPlugin';
import { and, eq, gt, isNull, lt, ne, notInArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';

export type ApiFileRequestResponse = (PublicFileRequest & { open: boolean }) | { token: string };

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
        schema: {
          description: 'Get the public details and limits for a file request link.',
          params: paramsSchema,
          querystring: querySchema,
          response: { 200: publicFileRequestSchema },
        },
      },
      async (req, res) => {
        const row = await findFileRequestBySlug(req.params.id);
        if (!row) throw new ApiError(4012);

        const [request] = await listFileRequests(row.userId, row.id);
        if (!request) throw new ApiError(4012);

        const open = fileRequestIsOpen(request);
        const tokenHeader = req.headers['x-zipline-file-request-token'];
        const accessToken = typeof tokenHeader === 'string' ? tokenHeader : undefined;
        const canListFiles =
          request.showReceivedFiles &&
          (!request.passwordProtected || verifyAccessToken(accessToken, 'fileRequest', request.id));

        let filesPayload:
          | { files: PublicFileRequest['files']; filesTotal: number; filesPages: number }
          | undefined;

        if (canListFiles) {
          const { page, perpage } = req.query;
          const now = new Date();
          const incompleteIds = db
            .select({ id: sql<string>`${incompleteFiles.metadata}->'file'->>'id'` })
            .from(incompleteFiles)
            .where(and(eq(incompleteFiles.userId, row.userId), ne(incompleteFiles.status, 'COMPLETE')));
          const fileFilter = (file: typeof files) =>
            and(
              eq(file.fileRequestId, request.id),
              eq(file.userId, row.userId),
              notInArray(file.id, incompleteIds),
              or(isNull(file.deletesAt), gt(file.deletesAt, now)),
              or(isNull(file.maxViews), lt(file.views, file.maxViews)),
            )!;

          const [fileRows, filesTotal] = await Promise.all([
            db.query.files.findMany({
              columns: fileColumns,
              extras: filePasswordExtra,
              where: { RAW: fileFilter },
              orderBy: (file, { desc }) => desc(file.createdAt),
              offset: (page - 1) * perpage,
              limit: perpage,
              with: { thumbnail: { columns: { path: true } } },
            }),
            db.$count(files, fileFilter(files)),
          ]);

          filesPayload = {
            files: formatFiles(fileRows).map((file) => ({
              ...file,
              folderId: null,
              uploaderName: null,
              uploaderNote: null,
            })),
            filesTotal,
            filesPages: Math.max(1, Math.ceil(filesTotal / perpage)),
          };
        }

        const { enabled: _enabled, folderId: _folderId, folderName: _folderName, ...publicRequest } = request;
        return res.send({
          ...publicRequest,
          open,
          ...filesPayload,
        });
      },
    );

    server.post(
      PATH,
      {
        schema: {
          description: 'Verify a file request password and return a short-lived upload token.',
          params: paramsSchema,
          body: z.object({ password: z.string().max(256) }),
          response: { 200: z.object({ token: z.string() }) },
        },
        ...secondlyRatelimit(10),
      },
      async (req, res) => {
        const request = await findFileRequestBySlug(req.params.id);
        if (!request) throw new ApiError(4012);
        const [summary] = await listFileRequests(request.userId, request.id);
        if (!summary || (!fileRequestIsOpen(summary) && !summary.showReceivedFiles)) throw new ApiError(1073);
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
