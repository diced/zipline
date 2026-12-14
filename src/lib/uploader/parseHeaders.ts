import ms, { type StringValue } from 'ms';
import { ApiError } from '../api/errors';
import { checkOutput, COMPRESS_TYPES, CompressType } from '../compress';
import { Config } from '../config/validate';
import { MAX_INT32 } from '../primitive';
import {
  discordComponentEmbedSchema,
  type DiscordComponentEmbed,
  discordFilePreviewModeSchema,
  type DiscordFilePreviewMode,
} from '../discord';
import { sanitizeExtension, sanitizeFilename } from '../fs';

type StringBoolean = 'true' | 'false';

export type UploadHeaders = {
  'x-zipline-deletes-at'?: string;
  'x-zipline-format'?: Config['files']['defaultFormat'];

  'x-zipline-image-compression-type'?: CompressType;
  'x-zipline-image-compression-percent'?: string;
  'x-zipline-password'?: string;
  'x-zipline-max-views'?: string;
  'x-zipline-no-json'?: StringBoolean;
  'x-zipline-original-name'?: StringBoolean;
  'x-zipline-extensionless'?: StringBoolean;
  'x-zipline-discord-preview-mode'?: DiscordFilePreviewMode;
  'x-zipline-discord-component-embed'?: string;

  'x-zipline-folder'?: string;
  'x-zipline-file-request'?: string;
  'x-zipline-file-request-token'?: string;
  'x-zipline-uploader-name'?: string;
  'x-zipline-uploader-note'?: string;

  'x-zipline-filename'?: string;
  'x-zipline-domain'?: string;
  'x-zipline-file-extension'?: string;

  'content-range'?: string;
  'x-zipline-p-filename'?: string;
  'x-zipline-p-content-type'?: string;
  'x-zipline-p-token'?: string;
  'x-zipline-p-lastchunk'?: StringBoolean;
  'x-zipline-p-content-length'?: string;

  authorization?: string;
};

export type UploadOptions = {
  deletesAt?: Date | 'never';
  format?: Config['files']['defaultFormat'];
  password?: string;
  maxViews?: number;
  noJson?: boolean;
  addOriginalName?: boolean;
  extensionless?: boolean;
  discordPreviewMode?: DiscordFilePreviewMode;
  discordComponentEmbed?: DiscordComponentEmbed;

  imageCompression?: {
    type?: CompressType;
    percent: number;
  };

  overrides?: {
    filename?: string;
    returnDomain?: string;
    extension?: string;
  };

  folder?: string;
  fileRequest?: { id: string; token?: string; uploaderName?: string; uploaderNote?: string };

  // partials
  partial?: {
    filename: string;
    contentType: string;
    identifier?: string;
    lastchunk: boolean;
    range: [number, number, number]; // start, end, total
    contentLength: number;
  };
};

export function humanTime(string: StringValue | string): Date | null {
  try {
    const mil = ms(string as StringValue);
    if (typeof mil !== 'number') return null;
    if (isNaN(mil)) return null;
    if (!mil) return null;

    return new Date(Date.now() + mil);
  } catch {
    return null;
  }
}

export function parseExpiry(header: string): Date | null {
  if (!header) return null;
  header = header.trim().toLowerCase();

  if (header === 'never') return null;

  if (header.startsWith('date=')) {
    const date = new Date(header.substring(5));

    if (!date.getTime()) return null;
    if (date.getTime() < Date.now()) return null;
    return date;
  }

  const human = humanTime(header);

  if (!human) return null;
  if (human.getTime() < Date.now()) return null;

  return human;
}

function throwHeaderError(header: keyof UploadHeaders, message: string): never {
  throw new ApiError(1001, `bad options[${header}]: ${message}`);
}

function parseFilenameHeader(header: keyof UploadHeaders, value: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    throwHeaderError(header, 'Invalid URL-encoded filename');
  }

  const filename = sanitizeFilename(decoded);
  if (!filename) throwHeaderError(header, 'Invalid filename');
  return filename;
}

function parsePercent(header: keyof UploadHeaders, percent: string) {
  const num = Number(percent);
  if (isNaN(num)) throwHeaderError(header, 'Invalid percent (NaN)');

  if (num < 0 || num > 100) throwHeaderError(header, 'Invalid percent (must be between 0 and 100)');

  return num;
}

const FORMATS = ['random', 'uuid', 'date', 'name', 'gfycat', 'random-words'];

export function parseHeaders(headers: UploadHeaders, fileConfig: Config['files']): UploadOptions {
  const response: UploadOptions = {};

  if (headers['x-zipline-deletes-at']) {
    if (headers['x-zipline-deletes-at'].toLowerCase() === 'never') {
      if (fileConfig.maxExpiration) {
        throwHeaderError(
          'x-zipline-deletes-at',
          `Expiry exceeds maximum allowed expiration of ${fileConfig.maxExpiration}`,
        );
      }

      response.deletesAt = 'never';
    } else {
      const expiresAt = parseExpiry(headers['x-zipline-deletes-at']);
      if (!expiresAt) throwHeaderError('x-zipline-deletes-at', 'Invalid expiry date');

      if (fileConfig.maxExpiration) {
        const maxExpiryTime = ms(fileConfig.maxExpiration as StringValue);
        const requestedExpiryTime = expiresAt.getTime() - Date.now();

        if (requestedExpiryTime > maxExpiryTime) {
          throwHeaderError(
            'x-zipline-deletes-at',
            `Expiry exceeds maximum allowed expiration of ${fileConfig.maxExpiration}`,
          );
        }
      }

      response.deletesAt = expiresAt;
    }
  } else {
    if (fileConfig.defaultExpiration) {
      const expiresAt = new Date(Date.now() + ms(fileConfig.defaultExpiration as StringValue));
      response.deletesAt = expiresAt;
    }
  }

  const format = headers['x-zipline-format'];
  if (format) {
    if (!FORMATS.includes(format)) throwHeaderError('x-zipline-format', 'Invalid format');

    response.format = format;
  } else {
    response.format = fileConfig.defaultFormat;
  }

  const imageCompressionPercent = headers['x-zipline-image-compression-percent'];
  const imageCompressionType = headers['x-zipline-image-compression-type'];

  if (imageCompressionType) {
    if (!COMPRESS_TYPES.includes(imageCompressionType))
      throwHeaderError(
        'x-zipline-image-compression-type',
        `Invalid compression type (must be one of: ${COMPRESS_TYPES.join(', ')})`,
      );

    if (!checkOutput(imageCompressionType))
      throwHeaderError(
        'x-zipline-image-compression-type',
        `Compression type "${imageCompressionType}" is not supported on the system.`,
      );

    if (imageCompressionPercent) {
      const percent = parsePercent('x-zipline-image-compression-percent', imageCompressionPercent);

      response.imageCompression = {
        type: imageCompressionType,
        percent,
      };
    }
  } else if (imageCompressionPercent) {
    const percent = parsePercent('x-zipline-image-compression-percent', imageCompressionPercent);

    response.imageCompression = {
      type: fileConfig.defaultCompressionFormat,
      percent,
    };
  }

  const password = headers['x-zipline-password'];
  if (password) response.password = password;

  const maxViews = headers['x-zipline-max-views'];
  if (maxViews) {
    const num = Number(maxViews);
    if (!Number.isInteger(num) || num < 0 || num > MAX_INT32)
      throwHeaderError(
        'x-zipline-max-views',
        `Invalid max views (must be an integer between 0 and ${MAX_INT32})`,
      );

    response.maxViews = num;
  }

  const noJson = headers['x-zipline-no-json'];
  if (noJson) response.noJson = noJson === 'true';

  const addOriginalName = headers['x-zipline-original-name'];
  if (addOriginalName) response.addOriginalName = addOriginalName === 'true';

  const extensionless = headers['x-zipline-extensionless'];
  if (extensionless) response.extensionless = extensionless === 'true';

  const discordPreviewMode = headers['x-zipline-discord-preview-mode'];
  if (discordPreviewMode) {
    const parsedMode = discordFilePreviewModeSchema.safeParse(discordPreviewMode);
    if (!parsedMode.success)
      throwHeaderError('x-zipline-discord-preview-mode', 'Invalid Discord preview mode');
    response.discordPreviewMode = parsedMode.data;
  }

  const discordComponentEmbed = headers['x-zipline-discord-component-embed'];
  if (discordComponentEmbed) {
    let decoded: unknown;
    try {
      decoded = JSON.parse(decodeURIComponent(discordComponentEmbed));
    } catch {
      throwHeaderError('x-zipline-discord-component-embed', 'Invalid encoded JSON');
    }

    const parsedEmbed = discordComponentEmbedSchema.safeParse(decoded);
    if (!parsedEmbed.success || !parsedEmbed.data.enabled)
      throwHeaderError('x-zipline-discord-component-embed', 'Invalid Components V2 layout');
    response.discordComponentEmbed = parsedEmbed.data;
  }

  if (response.discordPreviewMode === 'components' && !response.discordComponentEmbed) {
    throwHeaderError(
      'x-zipline-discord-component-embed',
      'A Components V2 layout is required when Components V2 is selected',
    );
  }

  const folder = headers['x-zipline-folder'];
  if (folder) response.folder = folder;

  const fileRequest = headers['x-zipline-file-request'];
  if (fileRequest) {
    let uploaderName: string | undefined;
    if (headers['x-zipline-uploader-name']) {
      try {
        const trimmed = decodeURIComponent(headers['x-zipline-uploader-name']).trim();
        if (trimmed) uploaderName = trimmed.slice(0, 120);
      } catch {
        throwHeaderError('x-zipline-uploader-name', 'Invalid URL-encoded uploader name');
      }
    }

    let uploaderNote: string | undefined;
    if (headers['x-zipline-uploader-note']) {
      try {
        const trimmed = decodeURIComponent(headers['x-zipline-uploader-note']).trim();
        if (trimmed) uploaderNote = trimmed.slice(0, 500);
      } catch {
        throwHeaderError('x-zipline-uploader-note', 'Invalid URL-encoded uploader note');
      }
    }

    response.fileRequest = {
      id: fileRequest,
      token: headers['x-zipline-file-request-token'],
      ...(uploaderName ? { uploaderName } : {}),
      ...(uploaderNote ? { uploaderNote } : {}),
    };
    response.folder = undefined;
  }

  response.overrides = {};

  const filename = headers['x-zipline-filename'];
  if (filename) {
    response.overrides.filename = parseFilenameHeader('x-zipline-filename', filename);
  }

  const extension = headers['x-zipline-file-extension'];
  if (extension) {
    const ext = sanitizeExtension(extension);
    if (!ext) throwHeaderError('x-zipline-file-extension', 'Invalid file extension');

    response.overrides.extension = ext;
  }

  const returnDomain = headers['x-zipline-domain'];
  if (returnDomain) {
    const domainArray = returnDomain.split(',');
    response.overrides.returnDomain = domainArray[Math.floor(Math.random() * domainArray.length)].trim();
  }

  if (headers['content-range']) {
    const [start, end, total] = headers['content-range']
      .replace('bytes ', '')
      .replace('-', '/')
      .split('/')
      .map((x) => Number(x));

    if (!Number.isInteger(start) || !Number.isInteger(end) || !Number.isInteger(total))
      throwHeaderError('content-range', 'Invalid content-range');

    response.partial = {
      filename: parseFilenameHeader('x-zipline-p-filename', headers['x-zipline-p-filename'] ?? ''),
      contentType: headers['x-zipline-p-content-type']!,
      lastchunk: headers['x-zipline-p-lastchunk'] === 'true',
      range: [start, end, total],
      contentLength: Number(headers['x-zipline-p-content-length']!),
    };
  }

  return response;
}
