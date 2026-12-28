import path from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { LogController, type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { InstalledGame } from './games.ts';

export interface AppOptions {
  /** Absolute path of the built web pages. */
  webRoot: string;
  games?: ReadonlyMap<string, InstalledGame>;
  /** Also serves /dev, which shows many devices on one page. */
  dev?: boolean;
  logger?: FastifyServerOptions['logger'];
}

export function createApp(options: AppOptions): FastifyInstance {
  const { webRoot, games = new Map<string, InstalledGame>(), dev = false } = options;
  const app = Fastify({
    logger: options.logger ?? false,
    // A log line per request would bury the errors that matter.
    logController: new LogController({ disableRequestLogging: true }),
  });
  app.get('/healthz', () => ({ status: 'ok' }));
  app.register(fastifyStatic, { root: webRoot });

  for (const page of ['/host', '/display', ...(dev ? ['/dev'] : [])]) {
    app.get(page, (_request, reply) => reply.sendFile('index.html'));
  }

  // Never server.js: a game's rules may contain the answers.
  app.get<{ Params: { id: string; '*': string } }>('/games/:id/:stamp/*', (request, reply) => {
    const game = games.get(request.params.id);
    const file = path.posix.normalize(request.params['*']);
    if (!game || (file !== 'client.js' && !file.startsWith('assets/'))) return reply.callNotFound();
    return reply.sendFile(file, game.dir);
  });
  return app;
}
