import type { Response } from '@/lib/api/response';
import { getDomain } from '@/lib/client/webDomain';
import { formatRootUrl } from '@/lib/url';

export type FileRequestList = Extract<Response['/api/user/file-requests'], any[]>;
export type FileRequest = FileRequestList[number];

export function getFileRequestPath(request: FileRequest, route: string): string {
  return formatRootUrl(route, request.vanity ?? request.id);
}

export function getFileRequestUrl(request: FileRequest, route: string): string {
  return getDomain(getFileRequestPath(request, route));
}
