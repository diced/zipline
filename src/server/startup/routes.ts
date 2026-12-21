import { sharesRootRoute } from '@/lib/config';
import { db } from '@/lib/db';
import { urls } from '@/lib/db/schema';
import { log } from '@/lib/logger';
import { formatRootUrl } from '@/lib/url';
import { eq, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import loadRoutes from '../routes';
import { fileRequestsRoute } from '../routes/fileRequests.dy';
import { filesRoute } from '../routes/files.dy';
import { urlsRoute } from '../routes/urls.dy';

const logger = log('server');

export async function registerRoutes(server: FastifyInstance, mode: string) {
  const config = global.__config__;

  server.get<{ Params: { id: string } }>('/r/:id', async (req, res) => {
    return res.redirect(formatRootUrl('/raw', req.params.id), 301);
  });

  server.get<{ Params: { id: string } }>('/view/:id', async (_req, res) => {
    return res.ssr('view');
  });

  server.get<{ Params: { id: string } }>('/view/url/:id', async (_req, res) => {
    return res.ssr('view-url');
  });

  if (sharesRootRoute()) {
    logger.debug('files & urls route = /, using catch-all route');

    server.get<{ Params: { id: string }; Querystring: { token?: string; download?: string } }>(
      '/:id',
      async (req, res) => {
        const { id } = req.params;

        if (id === '') return res.callNotFound();
        else if (id === 'dashboard') return res.callNotFound(); // todo render dashboard

        const urlCount = await db.$count(urls, or(eq(urls.code, id), eq(urls.vanity, id)));
        if (urlCount > 0) return urlsRoute(req, res);
        else return filesRoute(req, res);
      },
    );
  } else {
    server.get(config.files.route === '/' ? '/:id' : `${config.files.route}/:id`, filesRoute);
    server.get(config.urls.route === '/' ? '/:id' : `${config.urls.route}/:id`, urlsRoute);
  }

  const routes = await loadRoutes();
  const routePlugins = Object.values(routes);
  await Promise.all(routePlugins.map((route) => server.register(route)));

  if (mode === 'production') {
    server.get(`${config.fileRequests.route}/:id`, fileRequestsRoute);
    server.serveIndex('/dashboard*');
    server.serveIndex('/auth*');
    server.serveIndex('/folder*');
    server.serveIndex(`${config.fileRequests.route}*`);
  }

  server.get('/', (_, res) => res.redirect('/dashboard', 301));
}
