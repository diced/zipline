import { ApiError } from '@/lib/api/errors';
import { db } from '@/lib/db';
import { fileRequestSchema, listFileRequests } from '@/lib/db/models/fileRequest';
import { fileRequests } from '@/lib/db/schema';
import { log } from '@/lib/logger';
import { fileRequestsMiddleware } from '@/server/middleware/fileRequests';
import { userMiddleware } from '@/server/middleware/user';
import typedPlugin from '@/server/typedPlugin';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { fileRequestInputSchema, prepareFileRequest } from '.';

const logger = log('api').c('user').c('file-requests').c('[id]');
const paramsSchema = z.object({ id: z.string() });
export const PATH = '/api/user/file-requests/:id';

export default typedPlugin(
  async (server) => {
    server.patch(
      PATH,
      {
        schema: {
          description: 'Update a file request link owned by the authenticated user.',
          params: paramsSchema,
          body: fileRequestInputSchema.partial(),
          response: { 200: fileRequestSchema },
          tags: ['auth'],
        },
        preHandler: [userMiddleware, fileRequestsMiddleware],
      },
      async (req, res) => {
        const current = await db.query.fileRequests.findFirst({
          columns: {
            id: true,
            maxBytes: true,
            closeAtBytes: true,
            expiresAt: true,
            vanity: true,
            discordPreviewMode: true,
            discordComponentEmbed: true,
          },
          where: { id: req.params.id, userId: req.user.id },
        });
        if (!current) throw new ApiError(4012);

        const update = await prepareFileRequest(req.body, req.user, current);
        if (Object.keys(update).length > 0) {
          const [updated] = await db
            .update(fileRequests)
            .set(update)
            .where(and(eq(fileRequests.id, req.params.id), eq(fileRequests.userId, req.user.id)))
            .returning({ id: fileRequests.id });
          if (!updated) throw new ApiError(4012);
        }

        const [request] = await listFileRequests(req.user.id, req.params.id);
        if (!request) throw new ApiError(4012);

        logger.info('file request updated', { user: req.user.id, fileRequest: request.id });
        return res.send(request);
      },
    );

    server.delete(
      PATH,
      {
        schema: {
          description: 'Delete a file request link without deleting received files.',
          params: paramsSchema,
          response: { 200: z.object({ success: z.literal(true) }) },
          tags: ['auth'],
        },
        preHandler: [userMiddleware, fileRequestsMiddleware],
      },
      async (req, res) => {
        const [deleted] = await db
          .delete(fileRequests)
          .where(and(eq(fileRequests.id, req.params.id), eq(fileRequests.userId, req.user.id)))
          .returning({ id: fileRequests.id });
        if (!deleted) throw new ApiError(4012);

        logger.info('file request deleted', { user: req.user.id, fileRequest: deleted.id });
        return res.send({ success: true as const });
      },
    );
  },
  { name: PATH },
);
