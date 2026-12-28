import path from 'node:path';
import { hashPages } from './build-id.ts';
import { createApp } from './app.ts';
import { loadGames } from './games.ts';
import { attachGateway } from './gateway.ts';
import { parseJoinUrl } from './join-url.ts';
import { Room } from './room.ts';
import { openStore } from './store.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const { env } = process;
const port = Number(env['PORT'] || 8080);
const dataDir = path.resolve(env['DATA_DIR'] || path.join(root, 'data'));
const webRoot = path.resolve(env['WEB_ROOT'] || path.join(root, 'packages/web/dist'));
const builtInGames = path.resolve(env['BUILT_IN_GAMES_DIR'] || path.join(root, 'dist/games'));
const addedGames = path.resolve(env['GAMES_DIR'] || path.join(root, 'installed-games'));

// Games run in this process, and a mistake in one must not end everyone's evening.
for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
  process.on(event, (error: unknown) =>
    console.error('Something failed outside a game step:', error),
  );
}

try {
  await run();
} catch (error) {
  // Without this, the handlers above would leave a server that never started.
  console.error(error);
  process.exit(1);
}

async function run(): Promise<void> {
  const { games, problems } = await loadGames({
    dirs: [builtInGames, addedGames],
    unpackDir: path.join(dataDir, 'unpacked'),
  });
  const publicUrl = env['PUBLIC_URL'];
  const joinUrl = parseJoinUrl(publicUrl);

  const app = createApp({ webRoot, games, dev: env['KP_DEV'] === '1', logger: true });
  if (publicUrl && !joinUrl) app.log.error(`PUBLIC_URL is not a web address: ${publicUrl}`);
  for (const { source, message } of problems) app.log.error(`Game ${source}: ${message}`);
  app.log.info(`Games: ${[...games.keys()].join(', ') || 'none'}`);

  const store = openStore(dataDir);
  const room = new Room({
    games: new Map([...games].map(([id, { definition }]) => [id, definition])),
    library: {
      games: [...games.values()].map(({ library }) => library),
      problems,
      joinUrl,
      build: hashPages(webRoot),
    },
    store,
    now: Date.now,
    logError: (error, message) => app.log.error({ err: error }, message),
  });
  attachGateway(app, room);
  app.addHook('onClose', () => store.close());

  const stop = () => void app.close().finally(() => process.exit());
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  // Happens only under "kp dev", when that command is gone.
  process.once('disconnect', stop);

  // All interfaces, so phones on the local network can connect.
  await app.listen({ port, host: '0.0.0.0' });
}
