import type { Response } from '@/lib/api/response';
import { getDomain } from '@/lib/client/webDomain';
import { formatRootUrl } from '@/lib/url';

export type FileRequestList = Extract<Response['/api/user/file-requests'], any[]>;
export type FileRequest = FileRequestList[number];
export type FileRequestStatus = 'open' | 'closed' | 'expired' | 'full';

export function getFileRequestStatus(request: FileRequest, now: Date = new Date()): FileRequestStatus {
  const expired = !!request.expiresAt && new Date(request.expiresAt) <= now;
  const full =
    (request.maxFiles !== null && request.receivedFiles >= request.maxFiles) ||
    (request.closeAtBytes !== null && request.receivedBytes >= request.closeAtBytes);

  if (request.enabled && !expired && !full) return 'open';
  if (expired) return 'expired';
  if (full) return 'full';
  return 'closed';
}

export function getFileRequestPath(request: FileRequest, route: string): string {
  return formatRootUrl(route, request.vanity ?? request.id);
}

export function getFileRequestUrl(request: FileRequest, route: string): string {
  return getDomain(getFileRequestPath(request, route));
}
