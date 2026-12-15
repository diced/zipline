import { config } from '@/lib/config';
import { findFileRequestBySlug } from '@/lib/db/models/fileRequest';
import { getUserSummary } from '@/lib/db/models/user';
import {
  createComponentPreviewHtml,
  createNoPreviewHtml,
  isDiscordCrawler,
  serializeDiscordComponentEmbed,
} from '@/lib/discord';
import type { FastifyReply, FastifyRequest } from 'fastify';

export async function fileRequestsRoute(req: FastifyRequest<{ Params: { id: string } }>, res: FastifyReply) {
  if (!config.features.fileRequests) return res.callNotFound();
  if (!isDiscordCrawler(req.headers['user-agent'])) return res.serveIndex();

  const fileRequest = await findFileRequestBySlug(req.params.id);
  if (!fileRequest) return res.serveIndex();

  if (fileRequest.discordPreviewMode === 'none') {
    return res.header('Cache-Control', 'no-store').type('text/html').send(createNoPreviewHtml());
  }

  const host = req.headers.host ?? req.hostname;
  const requestUrl = new URL(req.raw.url ?? req.url, `${req.protocol}://${host}`).toString();
  const description = fileRequest.description || `Upload files to ${fileRequest.name}`;

  let componentEmbed: string | null = null;
  if (fileRequest.discordPreviewMode === 'components') {
    const user = await getUserSummary(fileRequest.userId);
    componentEmbed = serializeDiscordComponentEmbed(fileRequest.discordComponentEmbed, {
      user: user ?? undefined,
      link: { returned: requestUrl, raw: requestUrl },
      fileRequest: {
        id: fileRequest.id,
        name: fileRequest.name,
        route: config.fileRequests.route,
        vanity: fileRequest.vanity,
      },
    });
  }

  return res
    .header('Cache-Control', 'no-store')
    .type('text/html')
    .send(createComponentPreviewHtml(requestUrl, fileRequest.name, description, componentEmbed));
}
