import { ApiError } from '@/lib/api/errors';
import { hashPassword } from '@/lib/crypto';
import { db } from '@/lib/db';
import {
  fileRequestIdentifierExists,
  fileRequestSchema,
  listFileRequests,
  normalizeAllowedTypes,
} from '@/lib/db/models/fileRequest';
import { getFolderMetadata } from '@/lib/db/models/folder';
import { fileRequests, tags } from '@/lib/db/schema';
import { validateDiscordFileRequestPreview } from '@/lib/discord';
import { log } from '@/lib/logger';
import { userMiddleware } from '@/server/middleware/user';
import typedPlugin from '@/server/typedPlugin';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { assertValidFileRequestRoute, fileRequestInputSchema } from '.';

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
        preHandler: [userMiddleware],
      },
      async (req, res) => {
        const current = await db.query.fileRequests.findFirst({
          columns: {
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

        if (req.body.route !== undefined) assertValidFileRequestRoute(req.body.route);

        if (
          req.body.vanity &&
          req.body.vanity !== current.vanity &&
          (await fileRequestIdentifierExists(req.body.vanity, req.params.id))
        )
          throw new ApiError(1042);

        if (
          req.body.expiresAt &&
          req.body.expiresAt.getTime() !== current.expiresAt?.getTime() &&
          req.body.expiresAt <= new Date()
        )
          throw new ApiError(1000, 'Expiration must be in the future.');

        const maxBytes = req.body.maxBytes === undefined ? current.maxBytes : req.body.maxBytes;
        const closeAtBytes =
          req.body.closeAtBytes === undefined ? current.closeAtBytes : req.body.closeAtBytes;
        if (maxBytes && closeAtBytes && closeAtBytes > maxBytes)
          throw new ApiError(1000, 'The storage closing size cannot exceed the storage limit.');

        if (req.body.folderId) {
          const folder = await getFolderMetadata(req.body.folderId);
          if (!folder || folder.userId !== req.user.id) throw new ApiError(4001);
        }

        const nextDiscordPreviewMode = req.body.discordPreviewMode ?? current.discordPreviewMode;
        const nextDiscordComponentEmbed =
          req.body.discordComponentEmbed === undefined
            ? current.discordComponentEmbed
            : req.body.discordComponentEmbed;
        validateDiscordFileRequestPreview(nextDiscordPreviewMode, nextDiscordComponentEmbed, req.user);

        const update: Partial<typeof fileRequests.$inferInsert> = {};
        if (req.body.name !== undefined) update.name = req.body.name;
        if (req.body.route !== undefined) update.route = req.body.route;
        if (req.body.vanity !== undefined) update.vanity = req.body.vanity ?? null;
        if (req.body.description !== undefined) update.description = req.body.description || null;
        if (req.body.enabled !== undefined) update.enabled = req.body.enabled;
        if (req.body.showReceivedFiles !== undefined) update.showReceivedFiles = req.body.showReceivedFiles;
        if (req.body.allowUploaderInfo !== undefined) update.allowUploaderInfo = req.body.allowUploaderInfo;
        if (req.body.allowUploadOptions !== undefined)
          update.allowUploadOptions = req.body.allowUploadOptions;
        if (req.body.discordPreviewMode !== undefined)
          update.discordPreviewMode = req.body.discordPreviewMode;
        if (req.body.discordComponentEmbed !== undefined)
          update.discordComponentEmbed = req.body.discordComponentEmbed ?? null;
        if (req.body.tagIds !== undefined) {
          const requestedTagIds = [...new Set(req.body.tagIds)];
          update.tagIds = requestedTagIds.length
            ? (
                await db
                  .select({ id: tags.id })
                  .from(tags)
                  .where(and(inArray(tags.id, requestedTagIds), eq(tags.userId, req.user.id)))
              ).map((tag) => tag.id)
            : [];
        }
        if (req.body.expiresAt !== undefined) update.expiresAt = req.body.expiresAt;
        if (req.body.maxFiles !== undefined) update.maxFiles = req.body.maxFiles;
        if (req.body.maxBytes !== undefined) update.maxBytes = req.body.maxBytes;
        if (req.body.closeAtBytes !== undefined) update.closeAtBytes = req.body.closeAtBytes;
        if (req.body.folderId !== undefined) update.folderId = req.body.folderId;
        if (req.body.allowedTypes !== undefined)
          update.allowedTypes = normalizeAllowedTypes(req.body.allowedTypes);
        if (req.body.password !== undefined)
          update.password = req.body.password ? await hashPassword(req.body.password) : null;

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
        preHandler: [userMiddleware],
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
