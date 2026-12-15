import type { FileRequest } from './db/models/fileRequest';

export const FILE_REQUEST_VANITY_REGEX = /^[a-zA-Z0-9_-]+$/;

export function getFileRequestStatus(
  request: Pick<
    FileRequest,
    'enabled' | 'expiresAt' | 'maxFiles' | 'closeAtBytes' | 'receivedFiles' | 'receivedBytes'
  >,
  now = new Date(),
) {
  if (request.expiresAt && new Date(request.expiresAt) <= now) return 'expired';
  if (request.maxFiles !== null && request.receivedFiles >= request.maxFiles) return 'full';
  if (request.closeAtBytes !== null && request.receivedBytes >= request.closeAtBytes) return 'full';
  return request.enabled ? 'open' : 'closed';
}

export function isValidFileRequestVanity(value: string) {
  return FILE_REQUEST_VANITY_REGEX.test(value);
}

export function normalizeAllowedTypes(types: string[]) {
  return [
    ...new Set(
      types
        .flatMap((type) => type.split(','))
        .map((type) => type.trim().toLowerCase().replace(/^\./, ''))
        .filter(Boolean),
    ),
  ];
}

export function fileRequestAccepts(type: string, filename: string, allowedTypes: string[]) {
  if (!allowedTypes.length) return true;

  const mimetype = (type || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  const extension = filename.includes('.') ? filename.split('.').pop()!.toLowerCase() : '';

  return allowedTypes.some((allowed) => {
    if (!allowed.includes('/')) return allowed === extension;
    if (allowed.endsWith('/*')) return mimetype.startsWith(allowed.slice(0, -1));
    return allowed === mimetype;
  });
}
