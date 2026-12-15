import { ApiError } from '@/lib/api/errors';
import { db } from '@/lib/db';
import {
  fileRequests,
  files,
  folders,
  invites,
  metrics,
  thumbnails,
  urls,
  users,
  zipline,
} from '@/lib/db/schema';
import { Export4, export4Schema } from '@/lib/import/version4/validateExport';
import { log } from '@/lib/logger';
import { administratorMiddleware } from '@/server/middleware/administrator';
import { userMiddleware } from '@/server/middleware/user';

import { zQsBoolean } from '@/lib/validation';
import typedPlugin from '@/server/typedPlugin';
import { cpus, hostname, platform, release } from 'os';
import z from 'zod';
import { version } from '@/lib/version';

const exportCountsSchema = z.object({
  users: z.number(),
  files: z.number(),
  urls: z.number(),
  folders: z.number(),
  fileRequests: z.number(),
  invites: z.number(),
  thumbnails: z.number(),
  metrics: z.number(),
});

export type ApiServerExport = Export4;

const logger = log('api').c('server').c('export');

export const PATH = '/api/server/export';
export default typedPlugin(
  async (server) => {
    server.get(
      PATH,
      {
        schema: {
          description:
            'Export Zipline server data as a version 4 export bundle or return aggregate counts of core resources.',
          querystring: z.object({
            nometrics: zQsBoolean.optional(),
            counts: zQsBoolean.optional(),
          }),
          response: {
            200: z.union([
              exportCountsSchema.describe('if ?counts=true'),
              export4Schema.describe('if ?counts is not true or not there'),
            ]),
          },
        },
        preHandler: [userMiddleware, administratorMiddleware],
      },
      async (req, res) => {
        if (req.user.role !== 'SUPERADMIN') throw new ApiError(3015);

        if (req.query.counts) {
          const [
            userCount,
            fileCount,
            urlCount,
            folderCount,
            requestCount,
            inviteCount,
            thumbnailCount,
            metricCount,
          ] = await Promise.all([
            db.$count(users),
            db.$count(files),
            db.$count(urls),
            db.$count(folders),
            db.$count(fileRequests),
            db.$count(invites),
            db.$count(thumbnails),
            db.$count(metrics),
          ]);

          return res.send({
            users: userCount,
            files: fileCount,
            urls: urlCount,
            folders: folderCount,
            fileRequests: requestCount,
            invites: inviteCount,
            thumbnails: thumbnailCount,
            metrics: metricCount,
          });
        }

        logger.debug('exporting server data', { format: '4', requester: req.user.username });

        const [settings] = await db.select().from(zipline).limit(1);
        if (!settings) throw new ApiError(1023);

        const env = Object.fromEntries(
          Object.entries(process.env).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
          ),
        );

        const export4: Export4 = {
          versions: {
            export: '4',
            node: process.version,
            zipline: version,
          },
          request: {
            date: new Date().toISOString(),
            env,
            user: `${req.user.id}:${req.user.username}`,
            os: {
              arch: process.arch,
              cpus: cpus().length,
              hostname: hostname(),
              platform: platform() as Export4['request']['os']['platform'],
              release: release(),
            },
          },
          data: {
            settings,

            users: [],
            userPasskeys: [],
            userQuotas: [],
            userOauthProviders: [],
            userTags: [],

            invites: [],
            folders: [],
            urls: [],
            files: [],
            thumbnails: [],
            metrics: [],
          },
        };

        const userRows = await db.query.users.findMany({
          with: {
            passkeys: true,
            quota: true,
            oauthProviders: true,
            invites: true,
            urls: true,
            tags: { with: { files: { columns: { id: true } } } },
            folders: { with: { files: { columns: { id: true } } } },
          },
        });

        for (const user of userRows) {
          export4.data.users.push({
            createdAt: user.createdAt.toISOString(),
            id: user.id,
            username: user.username,
            password: user.password,
            avatar: user.avatar,
            role: user.role,
            view: user.view,
            totpSecret: user.totpSecret,
          });

          for (const passkey of user.passkeys) {
            export4.data.userPasskeys.push({
              createdAt: passkey.createdAt.toISOString(),
              id: passkey.id,
              lastUsed: passkey.lastUsed ? passkey.lastUsed.toISOString() : null,
              name: passkey.name,
              reg: passkey.reg,
              userId: passkey.userId,
            });
          }

          for (const oauthProvider of user.oauthProviders) {
            export4.data.userOauthProviders.push({
              createdAt: oauthProvider.createdAt.toISOString(),
              id: oauthProvider.id,
              provider: oauthProvider.provider,
              username: oauthProvider.username,
              accessToken: oauthProvider.accessToken,
              refreshToken: oauthProvider.refreshToken,
              oauthId: oauthProvider.oauthId,
              userId: oauthProvider.userId,
            });
          }

          for (const tag of user.tags) {
            export4.data.userTags.push({
              createdAt: tag.createdAt.toISOString(),
              id: tag.id,
              name: tag.name,
              color: tag.color,
              files: tag.files.map((file) => file.id),
              userId: user.id,
            });
          }

          for (const invite of user.invites) {
            export4.data.invites.push({
              createdAt: invite.createdAt.toISOString(),
              id: invite.id,
              code: invite.code,
              uses: invite.uses,
              maxUses: invite.maxUses,
              expiresAt: invite.expiresAt ? invite.expiresAt.toISOString() : null,
              inviterId: invite.inviterId,
            });
          }

          for (const folder of user.folders) {
            export4.data.folders.push({
              createdAt: folder.createdAt.toISOString(),
              id: folder.id,
              name: folder.name,
              public: folder.public,
              userId: folder.userId,
              files: folder.files.map((file) => file.id),
              parentId: folder.parentId,
            });
          }

          for (const url of user.urls) {
            export4.data.urls.push({
              createdAt: url.createdAt.toISOString(),
              id: url.id,
              code: url.code,
              vanity: url.vanity,
              destination: url.destination,
              views: url.views,
              maxViews: url.maxViews,
              password: url.password,
              enabled: url.enabled,
              discordPreviewMode: url.discordPreviewMode,
              discordComponentEmbed: url.discordComponentEmbed,
              userId: url.userId,
            });
          }

          if (user.quota) {
            export4.data.userQuotas.push({
              createdAt: user.quota.createdAt.toISOString(),
              id: user.quota.id,
              filesQuota: user.quota.filesQuota,
              maxBytes: user.quota.maxBytes,
              maxFiles: user.quota.maxFiles,
              maxUrls: user.quota.maxUrls,
              userId: user.quota.userId,
            });
          }
        }

        const fileRows = await db.select().from(files);

        for (const file of fileRows) {
          if (!file.userId)
            logger.warn('file has no user associated with it, still exporting...', {
              fileId: file.id,
              name: file.name,
            });

          export4.data.files.push({
            createdAt: file.createdAt.toISOString(),
            deletesAt: file.deletesAt ? file.deletesAt.toISOString() : null,
            id: file.id,
            name: file.name,
            size: file.size,
            favorite: file.favorite,
            anonymous: file.anonymous,
            originalName: file.originalName,
            type: file.type,
            views: file.views,
            maxViews: file.maxViews,
            password: file.password,
            discordPreviewMode: file.discordPreviewMode,
            discordComponentEmbed: file.discordComponentEmbed,
            uploaderName: file.uploaderName,
            uploaderNote: file.uploaderNote,
            fileRequestId: file.fileRequestId,
            userId: file.userId,
            folderId: file.folderId,
          });
        }

        const fileRequestRows = await db.select().from(fileRequests);
        export4.data.fileRequests = fileRequestRows.map((request) => ({
          createdAt: request.createdAt.toISOString(),
          id: request.id,
          name: request.name,
          vanity: request.vanity,
          description: request.description,
          enabled: request.enabled,
          showReceivedFiles: request.showReceivedFiles,
          allowUploaderInfo: request.allowUploaderInfo,
          allowUploadOptions: request.allowUploadOptions,
          discordPreviewMode: request.discordPreviewMode,
          discordComponentEmbed: request.discordComponentEmbed,
          password: request.password,
          expiresAt: request.expiresAt ? request.expiresAt.toISOString() : null,
          maxFiles: request.maxFiles,
          maxBytes: request.maxBytes,
          closeAtBytes: request.closeAtBytes,
          allowedTypes: request.allowedTypes,
          tagIds: request.tagIds,
          folderId: request.folderId,
          userId: request.userId,
        }));

        const thumbnailRows = await db.select().from(thumbnails);

        for (const thumbnail of thumbnailRows) {
          export4.data.thumbnails.push({
            createdAt: thumbnail.createdAt.toISOString(),
            id: thumbnail.id,

            path: thumbnail.path,

            fileId: thumbnail.fileId,
          });
        }

        if (req.query.nometrics === undefined) {
          const metricRows = await db.select().from(metrics);

          export4.data.metrics = metricRows.map((metric) => ({
            createdAt: metric.createdAt.toISOString(),
            id: metric.id,
            data: metric.data,
          }));
        }

        return res
          .header('Content-Disposition', `attachment; filename=zipline4_export_${Date.now()}.json`)
          .type('application/json')
          .send(export4 satisfies Export4);
      },
    );
  },
  { name: PATH },
);
