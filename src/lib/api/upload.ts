import { datasource } from '@/lib/datasource';
import { LocalDatasource } from '@/lib/datasource/Local';
import { db, type DbClient } from '@/lib/db';
import { files, users } from '@/lib/db/schema';
import { fileNamesExist } from '@/lib/db/models/file';
import { getFileRequestUploadContext } from '@/lib/db/models/fileRequest';
import { getFolderMetadata } from '@/lib/db/models/folder';
import { getUser, type User } from '@/lib/db/models/user';
import { bytes } from '@/lib/bytes';
import { count, eq, sum } from 'drizzle-orm';
import { config } from '../config';
import { Config } from '../config/validate';
import { sanitizeFilename } from '../fs';
import { formatFileName } from '../uploader/formatFileName';
import { parseHeaders, type UploadOptions } from '../uploader/parseHeaders';
import { guess, normalizeMimetype } from '../mimes';
import { log } from '../logger';
import { ApiError } from './errors';
import { partialReservations } from './partial';

export { getExtension } from '../fs';

const logger = log('upload');

export function hasUploadWebhooks(fileRequest: boolean) {
  return Boolean(
    config.discord?.onUpload ||
    config.httpWebhook.onUpload ||
    (fileRequest && (config.discord?.onFileRequest || config.httpWebhook.onFileRequest)),
  );
}

export async function getUploadContext(options: UploadOptions, user: User) {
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
      options.deletesAt = parseHeaders({}, config.files).deletesAt;
    }
  } else if (options.folder) {
    const folder = await getFolderMetadata(options.folder);
    if (!folder) throw new ApiError(4001);
    if (folder.userId !== user.id) throw new ApiError(3011);
  }

  const userId = fileRequest?.userId ?? user.id;
  const final = !options.partial || options.partial.lastchunk;
  const notify = final && hasUploadWebhooks(!!fileRequest);
  let owner = user?.id === userId ? user : null;
  if (notify && !owner) owner = await getUser(userId);

  let quotaUser: Pick<User, 'id' | 'quota'> = owner ?? { id: userId };
  if (!owner && (final || options.partial?.range[0] === 0)) {
    const quota = await db.query.userQuotas.findFirst({ where: { userId } });
    quotaUser = { id: userId, quota: quota ?? null };
  }

  const fileData = {
    userId,
    folderId: fileRequest?.folderId ?? options.folder,
    fileRequestId: fileRequest?.id,
    anonymous: !!fileRequest,
    uploaderName: fileRequest?.allowUploaderInfo ? options.fileRequest?.uploaderName : undefined,
    uploaderNote: fileRequest?.allowUploaderInfo ? options.fileRequest?.uploaderNote : undefined,
    maxViews: options.maxViews || undefined,
    discordPreviewMode: options.discordPreviewMode,
    discordComponentEmbed: options.discordComponentEmbed,
  };

  const webhook = notify &&
    owner && {
      user: owner,
      fileRequest: fileRequest
        ? {
            id: fileRequest.id,
            name: fileRequest.name,
            route: config.fileRequests.route,
            vanity: fileRequest.vanity,
          }
        : undefined,
    };

  return { fileRequest, fileData, quotaUser, webhook };
}

export function isExtensionDisabled(extension: string) {
  const normalize = (ext: string) => ext.trim().replace(/^\./, '').toLowerCase();
  const normalizedExtension = normalize(extension);

  return config.files.disabledExtensions.some((ext) => normalize(ext) === normalizedExtension);
}

export async function checkQuota(
  user: Pick<User, 'id' | 'quota'>,
  newSize: number,
  fileCount: number,
  tx?: DbClient,
) {
  if (!user.quota) return;
  if (tx) await tx.select({ id: users.id }).from(users).where(eq(users.id, user.id)).for('update');

  const [usage] = await (tx ?? db)
    .select({ count: count(), size: sum(files.size) })
    .from(files)
    .where(eq(files.userId, user.id));

  const reserved = partialReservations('quotaUserId', user.id);
  if (user.quota.filesQuota === 'BY_BYTES') {
    if (Number(usage.size) + reserved.size + newSize > bytes(user.quota.maxBytes!))
      throw new ApiError(5002, `uploading will exceed your storage quota of ${user.quota.maxBytes}`);
  } else if (usage.count + reserved.files + fileCount > user.quota.maxFiles!) {
    throw new ApiError(5002, `uploading will exceed your file count quota of ${user.quota.maxFiles} files`);
  }
}

export function getDomain(
  overrideDomain?: string | null,
  defaultDomain?: string | null,
  hostDomain?: string,
) {
  const base = `${config.core.returnHttpsUrls ? 'https' : 'http'}://`;

  if (overrideDomain) return base + overrideDomain;
  if (defaultDomain) return base + defaultDomain;

  // using localhost as a fallback in the 1% chance theres no host header
  return base + (hostDomain ?? 'localhost');
}

async function fileNameInUse(name: string, client: DbClient) {
  if (await fileNamesExist([name], client)) return true;
  return datasource instanceof LocalDatasource && datasource.exists(name);
}

export async function getFilename(
  format: Config['files']['defaultFormat'],
  originalName: string,
  extension: string,
  override?: string,
  client: DbClient = db,
): Promise<string> {
  try {
    let fileName = override ? sanitizeFilename(override) : formatFileName(format, originalName);

    if (!fileName) throw 'invalid file name';

    let dateIncrement = 1;

    while (await fileNameInUse(`${fileName}${extension}`, client)) {
      if (override || format === 'name') throw 'file with the same name already exists';

      fileName = formatFileName(format, originalName, dateIncrement++);
      if (!fileName) throw 'invalid file name';
    }

    if (`${fileName}${extension}`.toLowerCase().startsWith('.thumbnail'))
      throw 'file name uses a reserved prefix';

    return fileName;
  } catch (e) {
    logger.warn(`error generating file name: ${e}`);

    if (typeof e === 'string') throw e;
    throw e instanceof URIError ? 'invalid file name: make sure it is URL encoded' : 'invalid file name';
  }
}

export function enforceMimetypePolicy(
  mimetype: string,
  context?: string,
): { mimetype: string; remapped: boolean } {
  const normalized = normalizeMimetype(mimetype) ?? 'application/octet-stream';
  const disabledTypes = new Set(
    config.files.disabledTypes
      .map((type) => normalizeMimetype(type))
      .filter((type): type is string => type !== null),
  );

  if (!disabledTypes.has(normalized)) return { mimetype: normalized, remapped: false };

  const defaultType = normalizeMimetype(config.files.disabledTypesDefault);
  if (defaultType && !disabledTypes.has(defaultType)) return { mimetype: defaultType, remapped: true };

  throw new ApiError(1065, `${context ? `${context}: ` : ''}File type ${normalized} is not allowed`);
}

export async function resolveUploadMimetype(
  originalMimetype: string | null | undefined,
  extension: string,
  context?: string,
): Promise<{ mimetype: string; assumed: boolean; remapped: boolean }> {
  const declaredMimetype = normalizeMimetype(originalMimetype) ?? 'application/octet-stream';
  const assumedMimetype = config.files.assumeMimetypes ? normalizeMimetype(await guess(extension, '')) : null;
  const assumed = assumedMimetype !== null;
  const resolvedMimetype = assumedMimetype ?? declaredMimetype;
  const enforced = enforceMimetypePolicy(resolvedMimetype, context);

  return { ...enforced, assumed };
}
