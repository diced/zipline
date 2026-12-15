import { ApiError } from '@/lib/api/errors';
import { sendFileRequestExport } from '@/lib/api/fileRequestExport';
import { db } from '@/lib/db';
import { fileRequestsMiddleware } from '@/server/middleware/fileRequests';
import { userMiddleware } from '@/server/middleware/user';
import typedPlugin from '@/server/typedPlugin';
import { z } from 'zod';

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
        preHandler: [userMiddleware, fileRequestsMiddleware],
      },
      async (req, res) => {
        const request = await db.query.fileRequests.findFirst({
          columns: { id: true, name: true, userId: true },
          where: { id: req.params.id, userId: req.user.id },
        });
        if (!request) throw new ApiError(4012);

        return sendFileRequestExport(res, request, true);
      },
    );
  },
  { name: PATH },
);
