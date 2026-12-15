import { verifyAccessToken } from '@/lib/accessToken';
import { ApiError } from '@/lib/api/errors';
import { sendFileRequestExport } from '@/lib/api/fileRequestExport';
import { db } from '@/lib/db';
import { findFileRequestBySlug } from '@/lib/db/models/fileRequest';
import { secondlyRatelimit } from '@/lib/ratelimits';
import { fileRequestsMiddleware } from '@/server/middleware/fileRequests';
import { parseUserToken } from '@/server/middleware/user';
import { getSession } from '@/server/session';
import typedPlugin from '@/server/typedPlugin';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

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
        preHandler: [fileRequestsMiddleware],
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
        const request = await findFileRequestBySlug(req.params.id);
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

        return sendFileRequestExport(res, request, isOwner);
      },
    );
  },
  { name: PATH },
);
