import { ApiError } from '@/lib/api/errors';
import {
  checkQuota,
  enforceMimetypePolicy,
  getDomain,
  getExtension,
  getFilename,
  isExtensionDisabled,
  resolveUploadMimetype,
} from '@/lib/api/upload';
import { bytes } from '@/lib/bytes';
import { COMPRESS_TYPES, compressFile, CompressResult } from '@/lib/compress';
import { config } from '@/lib/config';
import { hashPassword } from '@/lib/crypto';
import { datasource } from '@/lib/datasource';
import { db } from '@/lib/db';
import { lockFiles, removeFiles, type FileInsert } from '@/lib/db/models/file';
import { getFolderMetadata } from '@/lib/db/models/folder';
import { getFileRequestUploadContext, validateFileRequestUpload } from '@/lib/db/models/fileRequest';
import { getUser, type User } from '@/lib/db/models/user';
import { files, filesToTags, tags, users } from '@/lib/db/schema';
import { sanitizeFilename } from '@/lib/fs';
import { removeGps } from '@/lib/gps';
import { log } from '@/lib/logger';
import { mapConcurrent } from '@/lib/mapConcurrent';
import { runThumbnailWorkers } from '@/lib/tasks/run/thumbnails';
import { parseHeaders, UploadHeaders } from '@/lib/uploader/parseHeaders';
import { formatRootUrl } from '@/lib/url';
import { onUpload } from '@/lib/webhooks';
import { userMiddleware } from '@/server/middleware/user';
import typedPlugin from '@/server/typedPlugin';
import { SavedMultipartFile } from '@fastify/multipart';
import { and, eq, getColumns, inArray } from 'drizzle-orm';
import { z } from 'zod';

export type ApiUploadResponse = {
  files: {
    id: string;
    name: string;
    type: string;
    url: string;
    pending?: boolean;
    removedGps?: boolean;
    compressed?: Omit<CompressResult, 'buffer'>;
  }[];

  deletesAt?: string;
  assumedMimetypes?: boolean[];
};

const logger = log('api').c('upload');
const { password: _password, userId: _userId, ...uploadFileColumns } = getColumns(files);

export const PATH = '/api/upload';
export default typedPlugin(
  async (server) => {
    const rateLimit = server.rateLimit
      ? server.rateLimit()
      : (_req: any, _res: any, next: () => any) => next();

    server.post<{
      Headers: UploadHeaders;
    }>(
      PATH,
      {
        preHandler: [userMiddleware, rateLimit],
        schema: {
          description:
            'Upload one or more files for the authenticated user, applying quota, folder, and upload option restrictions.',
          consumes: ['multipart/form-data'],
          response: {
            200: z.union([
              z.string().describe('if the noJson option is true, returns a comma-separated list of URLs'),
              z.object({
                files: z.array(
                  z.object({
                    id: z.string(),
                    name: z.string(),
                    type: z.string(),
                    url: z.string(),
                    pending: z.boolean().optional(),
                    removedGps: z.boolean().optional(),
                    compressed: z
                      .object({
                        mimetype: z.string(),
                        ext: z.enum(COMPRESS_TYPES),
                        failed: z.boolean().optional(),
                      })
                      .optional(),
                  }),
                ),
                deletesAt: z.string().optional(),
                assumedMimetypes: z.array(z.boolean()).optional(),
              }),
            ]),
          },
          tags: ['auth'],
        },
      },
      async (req, res) => {
        const options = parseHeaders(req.headers, config.files);

        if (options.partial) throw new ApiError(1001, 'bad options, receieved: partial upload');

        const fileRequest = options.fileRequest
          ? await getFileRequestUploadContext(options.fileRequest.id, options.fileRequest.token)
          : null;

        if (fileRequest) {
          options.discordPreviewMode = undefined;
          options.discordComponentEmbed = undefined;
          options.overrides = {};

          if (!fileRequest.allowUploadOptions) {
            options.format = config.files.defaultFormat;
            options.imageCompression = undefined;
            options.password = undefined;
            options.maxViews = undefined;
            options.extensionless = false;
            options.deletesAt = config.files.defaultExpiration
              ? parseHeaders({}, config.files).deletesAt
              : undefined;
          }
        }

        let folder = null;
        if (fileRequest?.folderId) {
          folder = await getFolderMetadata(fileRequest.folderId);
        } else if (options.folder) {
          folder = await getFolderMetadata(options.folder);
          if (!folder) throw new ApiError(4001);

          const ownsFolder = req.user ? folder.userId === req.user.id : false;
          if (!ownsFolder) throw new ApiError(req.user ? 3011 : 3002);
        }

        let multipartFiles: SavedMultipartFile[] = [];
        try {
          const reqFiles = await req.saveRequestFiles({ tmpdir: config.core.tempDirectory });

          multipartFiles = reqFiles.files;
        } catch (e) {
          logger.warn('error parsing multipart/form-data request', {
            error: e instanceof Error ? e.message : e,
          });

          if (e instanceof Error && e.message.startsWith('Multipart:')) throw new ApiError(1061);
        }

        if (!multipartFiles.length) throw new ApiError(1062);

        const totalFileSize = multipartFiles.reduce((acc, x) => acc + x.file.bytesRead, 0);

        // use quota of user if anonymous
        let quotaUser: Pick<User, 'id' | 'quota'> | null = req.user ? req.user : null;
        if (fileRequest) {
          const quota = await db.query.userQuotas.findFirst({ where: { userId: fileRequest.userId } });
          quotaUser = { id: fileRequest.userId, quota: quota ?? null };
        }
        if (!quotaUser && folder?.userId) {
          const quota = await db.query.userQuotas.findFirst({ where: { userId: folder.userId } });
          quotaUser = { id: folder.userId, quota: quota ?? null };
        }

        const quotaCheck = await checkQuota(quotaUser, totalFileSize, multipartFiles.length);
        if (quotaCheck !== true)
          throw new ApiError(5002, typeof quotaCheck === 'string' ? quotaCheck : undefined);

        const response: ApiUploadResponse = {
          files: [],
          ...(options.deletesAt && {
            deletesAt: options.deletesAt === 'never' ? 'never' : options.deletesAt.toISOString(),
          }),
          ...(config.files.assumeMimetypes && { assumedMimetypes: Array(multipartFiles.length) }),
        };

        const domain = getDomain(
          options.overrides?.returnDomain,
          config.core.defaultDomain,
          req.headers.host,
        );

        logger.debug('uploading files', { files: multipartFiles.map((x) => x.filename) });

        const format = options.format || config.files.defaultFormat;
        const filesBefore: {
          file: SavedMultipartFile;
          extension: string;
          mimetype: string;
          originalName?: string;
        }[] = [];

        for (let i = 0; i < multipartFiles.length; i++) {
          const file = multipartFiles[i];
          const extension = getExtension(file.filename, options.overrides?.extension);

          if (isExtensionDisabled(extension))
            throw new ApiError(1006, `file[${i}]: File extension ${extension} is not allowed`);

          if (file.file.bytesRead > bytes(config.files.maxFileSize))
            throw new ApiError(
              5001,
              `file[${i}]: File size is too large. Maximum file size is ${bytes(config.files.maxFileSize)} bytes`,
            );

          // determine mimetype
          const { assumed, mimetype } = await resolveUploadMimetype(file.mimetype, extension, `file[${i}]`);

          if (config.files.assumeMimetypes) response.assumedMimetypes![i] = assumed;

          let originalName: string | undefined;
          if (options.addOriginalName) {
            try {
              originalName = sanitizeFilename(file.filename) ?? undefined;
            } catch {
              originalName = undefined;
            }

            if (!originalName)
              throw new ApiError(1008, `file[${i}]: Invalid characters in original filename`);
          }

          filesBefore.push({
            file,
            extension,
            mimetype,
            originalName,
          });
        }

        // todo: maybe make configurable?
        const prepared = await mapConcurrent(filesBefore, 4, async (item, i) => {
          const { file, extension, mimetype, originalName } = item;

          // compress the image if requested
          let compressed;
          if (mimetype.startsWith('image/') && options.imageCompression) {
            compressed = await compressFile(file.filepath, {
              quality: options.imageCompression.percent,
              type: options.imageCompression.type,
            });

            if (compressed.failed) {
              compressed = undefined;
              logger.warn('failed to compress file, using original.');
            } else {
              logger.c('compress').debug(`compressed file ${file.filename}`);
            }
          }

          // remove gps metadata if requested
          let removedGps = false;
          if (mimetype.startsWith('image/') && config.files.removeGpsMetadata) {
            const removed = removeGps(compressed?.buffer ?? file.filepath);
            if (removed) logger.c('gps').debug(`removed gps metadata from ${file.filename}`);

            removedGps = removed;
          }

          const storedMimetype = enforceMimetypePolicy(
            compressed?.mimetype ?? mimetype,
            `file[${i}]`,
          ).mimetype;

          return {
            file,
            extension: compressed ? `.${compressed.ext}` : extension,
            mimetype: storedMimetype,
            size: compressed?.buffer.length ?? file.file.bytesRead,
            compressed,
            removedGps,
            originalName,
          };
        });

        let password: string | undefined;
        if (options.password) password = await hashPassword(options.password);
        const uploads = prepared.map((item) => {
          const { file, extension, mimetype, size, compressed, removedGps, originalName } = item;

          const data: Omit<FileInsert, 'name'> = {
            size,
            type: mimetype,
            userId:
              fileRequest?.userId ?? (req.user ? req.user.id : options.folder ? folder?.userId : undefined),
          };

          if (fileRequest || (!req.user && folder)) data.anonymous = true;

          if (options.maxViews) data.maxViews = options.maxViews;
          if (options.discordPreviewMode) data.discordPreviewMode = options.discordPreviewMode;
          if (options.discordComponentEmbed) data.discordComponentEmbed = options.discordComponentEmbed;
          if (password) data.password = password;
          if (folder) data.folderId = folder.id;
          if (fileRequest) {
            data.fileRequestId = fileRequest.id;
            if (fileRequest.allowUploaderInfo) {
              if (options.fileRequest?.uploaderName) data.uploaderName = options.fileRequest.uploaderName;
              if (options.fileRequest?.uploaderNote) data.uploaderNote = options.fileRequest.uploaderNote;
            }
          }
          if (originalName) data.originalName = originalName;

          data.deletesAt = options.deletesAt && options.deletesAt !== 'never' ? options.deletesAt : null;

          return { compressed, data, extension, file, removedGps, size };
        });

        const fileUploads = await db.transaction(async (tx) => {
          await lockFiles(tx);

          if (fileRequest) {
            await validateFileRequestUpload(
              fileRequest.id,
              prepared.map((item) => ({
                size: item.size,
                type: item.mimetype,
                filename: item.file.filename,
              })),
              tx,
            );
          }

          if (quotaUser?.quota) {
            await tx.select({ id: users.id }).from(users).where(eq(users.id, quotaUser.id)).for('update');

            const quotaCheck = await checkQuota(
              quotaUser,
              uploads.reduce((total, upload) => total + upload.size, 0),
              uploads.length,
              tx,
            );
            if (quotaCheck !== true)
              throw new ApiError(5002, typeof quotaCheck === 'string' ? quotaCheck : undefined);
          }

          const created = [];
          for (const [i, upload] of uploads.entries()) {
            let fileName: string;
            try {
              fileName = await getFilename(
                format,
                upload.file.filename,
                upload.extension,
                options.overrides?.filename,
                tx,
              );
            } catch (error) {
              throw new ApiError(1009, `file[${i}]: ${String(error)}`);
            }

            const [file] = await tx
              .insert(files)
              .values({ ...upload.data, name: `${fileName}${upload.extension}` })
              .returning(uploadFileColumns);
            if (!file) throw new ApiError(9005);
            created.push(file);
          }

          if (fileRequest?.tagIds.length && created.length) {
            const validTags = await tx
              .select({ id: tags.id })
              .from(tags)
              .where(and(inArray(tags.id, fileRequest.tagIds), eq(tags.userId, fileRequest.userId)));
            if (validTags.length) {
              await tx
                .insert(filesToTags)
                .values(
                  created.flatMap((file) => validTags.map((tag) => ({ fileId: file.id, tagId: tag.id }))),
                )
                .onConflictDoNothing();
            }
          }

          return created;
        });

        const storedFiles = new Set<string>();
        const hasWebhooks = Boolean(
          config.discord?.onUpload ||
          config.discord?.onFileRequest ||
          config.httpWebhook.onUpload ||
          config.httpWebhook.onFileRequest,
        );
        let webhookUserPromise: Promise<User | null> | null = null;

        response.files = await mapConcurrent(uploads, 4, async (upload, uploadIndex) => {
          const { compressed, extension, file, removedGps } = upload;
          const fileUpload = fileUploads[uploadIndex];

          const storageData = compressed?.buffer ?? file.filepath;
          await datasource.put(fileUpload.name, storageData, {
            mimetype: fileUpload.type,
          });
          storedFiles.add(fileUpload.id);
          if (typeof storageData === 'string' && datasource.name === 'local' && req.tmpUploads) {
            req.tmpUploads = req.tmpUploads.filter((path) => path !== storageData);
          }

          const urlPath =
            options.extensionless && config.files.extensionlessUrls && extension
              ? fileUpload.name.slice(0, -extension.length)
              : fileUpload.name;

          const responseUrl = `${domain}${formatRootUrl(config.files.route, urlPath)}`;

          const compressedResponse = compressed
            ? { mimetype: compressed.mimetype, ext: compressed.ext, failed: compressed.failed }
            : undefined;

          const responseFile = {
            id: fileUpload.id,
            name: fileUpload.name,
            type: fileUpload.type,
            url: responseUrl,
            removedGps: removedGps || undefined,
            compressed: compressedResponse,
          };

          logger.info(
            `${
              fileRequest
                ? '[file request upload]'
                : req.user
                  ? req.user.username
                  : '[anonymous folder upload]'
            } uploaded ${fileUpload.name}`,
            { size: bytes(fileUpload.size), ip: req.ip },
          );

          if (hasWebhooks) {
            if (fileRequest && !webhookUserPromise) {
              webhookUserPromise =
                req.user?.id === fileRequest.userId ? Promise.resolve(req.user) : getUser(fileRequest.userId);
            }
            const webhookUser = webhookUserPromise ? await webhookUserPromise : null;

            onUpload(config, {
              user: webhookUser ??
                req.user ?? {
                  id: 'anonymous',
                  username: 'anonymous',
                  createdAt: new Date(),
                  updatedAt: new Date(),
                  role: 'USER',
                },
              file: { ...fileUpload, thumbnail: null, tags: [] },
              link: {
                raw: `${domain}${formatRootUrl('/raw', fileUpload.name)}`,
                returned: responseUrl,
              },
              ...(fileRequest
                ? {
                    fileRequest: {
                      id: fileRequest.id,
                      name: fileRequest.name,
                      route: config.fileRequests.route,
                      vanity: fileRequest.vanity,
                    },
                  }
                : {}),
            });
          }

          return responseFile;
        }).catch(async (error) => {
          const failedIds = fileUploads.filter((file) => !storedFiles.has(file.id)).map((file) => file.id);

          try {
            await removeFiles(failedIds);
          } catch (cleanupError) {
            logger.error('failed to remove unsuccessful upload records', {
              files: failedIds,
              error: cleanupError,
            });
          }
          throw error;
        });

        if (options.noJson)
          return res
            .status(200)
            .type('text/plain')
            .send(response.files.map((x) => x.url).join(','));

        if (config.features.thumbnails.instantaneous) {
          logger.debug('running thumbnail workers immediately due to configuration', {
            files: response.files.length,
          });

          const thumbnailWorkers = server.tasks.workersBy('thumbnail');
          try {
            runThumbnailWorkers(thumbnailWorkers, fileUploads);
          } catch (error) {
            logger.error('failed to schedule thumbnails', { error });
          }
        }

        return res.send(response);
      },
    );
  },
  { name: PATH },
);
