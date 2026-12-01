import { ApiError } from '@/lib/api/errors';
import { config } from '@/lib/config';
import { hashPassword } from '@/lib/crypto';
import { db } from '@/lib/db';
import {
  fileRequestIdentifierExists,
  fileRequestSchema,
  listFileRequests,
  normalizeAllowedTypes,
  type FileRequest,
} from '@/lib/db/models/fileRequest';
import { getFolderMetadata } from '@/lib/db/models/folder';
import { fileRequests, tags } from '@/lib/db/schema';
import { and, eq, inArray } from 'drizzle-orm';
import {
  discordComponentEmbedSchema,
  discordFileRequestPreviewModeSchema,
  validateDiscordFileRequestPreview,
} from '@/lib/discord';
import {
  DEFAULT_FILE_REQUEST_ROUTE,
  isValidFileRequestRoute,
  isValidFileRequestVanity,
  normalizeFileRequestRoute,
} from '@/lib/fileRequestTypes';
import { log } from '@/lib/logger';
import { RESERVED_ROUTES } from '@/lib/reservedRoutes';
import { zStringTrimmed } from '@/lib/validation';
import { userMiddleware } from '@/server/middleware/user';
import typedPlugin from '@/server/typedPlugin';
import { z } from 'zod';

export type ApiUserFileRequestsResponse = FileRequest[] | FileRequest;

export function assertValidFileRequestRoute(route: string) {
  const lower = route.toLowerCase();
  const blocked = [
    ...RESERVED_ROUTES.filter((r) => r !== DEFAULT_FILE_REQUEST_ROUTE),
    '/folder',
    config.files.route,
    config.urls.route,
  ]
    .map((r) => r.trim().toLowerCase())
    .filter((r) => r !== '' && r !== '/');

  if (blocked.includes(lower))
    throw new ApiError(1000, 'Route prefix conflicts with an existing Zipline route.');
}

export const fileRequestInputSchema = z.object({
  name: zStringTrimmed.min(1).max(120),
  route: z
    .string()
    .trim()
    .max(62)
    .refine(
      (str) => isValidFileRequestRoute(str),
      'Route prefix can only contain letters, numbers, hyphens, and underscores.',
    )
    .transform((str) => normalizeFileRequestRoute(str))
    .optional(),
  vanity: z
    .string()
    .trim()
    .max(100)
    .refine(
      (str) => str === '' || isValidFileRequestVanity(str),
      'Vanity can only contain letters, numbers, hyphens, and underscores.',
    )
    .transform((str) => (str === '' ? null : str))
    .nullish(),
  description: z.string().trim().max(2000).nullish(),
  enabled: z.boolean().optional(),
  showReceivedFiles: z.boolean().optional(),
  allowUploaderInfo: z.boolean().optional(),
  allowUploadOptions: z.boolean().optional(),
  discordPreviewMode: discordFileRequestPreviewModeSchema.optional(),
  discordComponentEmbed: discordComponentEmbedSchema.nullish(),
  tagIds: z.array(z.string()).max(50).optional(),
  password: z.string().max(256).nullish(),
  expiresAt: z.coerce.date().nullish(),
  maxFiles: z.number().int().min(1).max(1000).nullish(),
  maxBytes: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).nullish(),
  closeAtBytes: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).nullish(),
  allowedTypes: z
    .array(z.string().max(120))
    .max(50)
    .refine((types) => {
      const normalized = normalizeAllowedTypes(types);
      return (
        normalized.length <= 50 &&
        normalized.every(
          (type) =>
            /^[a-z0-9][a-z0-9+_-]*$/.test(type) ||
            /^[a-z0-9][a-z0-9.+-]*\/(?:\*|[a-z0-9][a-z0-9.+-]*)$/.test(type),
        )
      );
    }, 'Allowed types must be file extensions or MIME types.')
    .optional(),
  folderId: z.string().nullish(),
});

const logger = log('api').c('user').c('file-requests');
export const PATH = '/api/user/file-requests';

export default typedPlugin(
  async (server) => {
    server.get(
      PATH,
      {
        schema: {
          description: 'List file request links owned by the authenticated user.',
          response: { 200: z.array(fileRequestSchema) },
          tags: ['auth'],
        },
        preHandler: [userMiddleware],
      },
      async (req, res) => res.send(await listFileRequests(req.user.id)),
    );

    server.post(
      PATH,
      {
        schema: {
          description: 'Create an upload-only file request link.',
          body: fileRequestInputSchema,
          response: { 200: fileRequestSchema },
          tags: ['auth'],
        },
        preHandler: [userMiddleware],
      },
      async (req, res) => {
        if (req.body.expiresAt && req.body.expiresAt <= new Date())
          throw new ApiError(1000, 'Expiration must be in the future.');
        if (req.body.maxBytes && req.body.closeAtBytes && req.body.closeAtBytes > req.body.maxBytes)
          throw new ApiError(1000, 'The storage closing size cannot exceed the storage limit.');

        if (req.body.folderId) {
          const folder = await getFolderMetadata(req.body.folderId);
          if (!folder || folder.userId !== req.user.id) throw new ApiError(4001);
        }

        const route = req.body.route ?? DEFAULT_FILE_REQUEST_ROUTE;
        assertValidFileRequestRoute(route);

        if (req.body.vanity && (await fileRequestIdentifierExists(req.body.vanity))) throw new ApiError(1042);

        validateDiscordFileRequestPreview(
          req.body.discordPreviewMode,
          req.body.discordComponentEmbed,
          req.user,
        );

        const requestedTagIds = [...new Set(req.body.tagIds ?? [])];
        const validTagIds = requestedTagIds.length
          ? (
              await db
                .select({ id: tags.id })
                .from(tags)
                .where(and(inArray(tags.id, requestedTagIds), eq(tags.userId, req.user.id)))
            ).map((tag) => tag.id)
          : [];

        const [created] = await db
          .insert(fileRequests)
          .values({
            userId: req.user.id,
            name: req.body.name,
            route,
            vanity: req.body.vanity ?? null,
            description: req.body.description || null,
            enabled: req.body.enabled ?? true,
            showReceivedFiles: req.body.showReceivedFiles ?? false,
            allowUploaderInfo: req.body.allowUploaderInfo ?? false,
            allowUploadOptions: req.body.allowUploadOptions ?? true,
            discordPreviewMode: req.body.discordPreviewMode ?? 'default',
            discordComponentEmbed:
              req.body.discordPreviewMode === 'components' ? (req.body.discordComponentEmbed ?? null) : null,
            password: req.body.password ? await hashPassword(req.body.password) : null,
            expiresAt: req.body.expiresAt,
            maxFiles: req.body.maxFiles,
            maxBytes: req.body.maxBytes,
            closeAtBytes: req.body.closeAtBytes,
            allowedTypes: normalizeAllowedTypes(req.body.allowedTypes ?? []),
            tagIds: validTagIds,
            folderId: req.body.folderId,
          })
          .returning({ id: fileRequests.id });
        if (!created) throw new ApiError(9005);

        const [request] = await listFileRequests(req.user.id, created.id);
        if (!request) throw new ApiError(9005);

        logger.info('file request created', { user: req.user.id, fileRequest: request.id });
        return res.send(request);
      },
    );
  },
  { name: PATH },
);
