// The "pnpm kp" command: makes, runs and packs games.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, watch } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { newGame } from './new.ts';
import { packGame, zipGame } from './pack.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const gamesDir = path.join(root, 'games');

const HELP = `Usage:
  pnpm kp new <name or path>    Create a game, in games/ or in any other folder
  pnpm kp dev [name or path]    Run games with one display and eight phones on one page
  pnpm kp pack <name or path> [folder]
                                Build a .kpgame file, in the game's dist folder unless told otherwise
  pnpm kp build                 Build every game in games/ for this server`;

/** "my-game" means games/my-game; anything that looks like a path is used as one. */
function locate(name: string): string {
  const isPath = /[\\/.]/.test(name);
  // pnpm runs scripts from the repository, so go back to where the person was.
  return isPath ? path.resolve(process.env['INIT_CWD'] ?? '.', name) : path.join(gamesDir, name);
}

/** Every game in games/ that has been started. */
function builtInGames(): string[] {
  return readdirSync(gamesDir)
    .map((name) => path.join(gamesDir, name))
    .filter((dir) => existsSync(path.join(dir, 'src/client.tsx')));
}

async function dev(sources: string[]): Promise<void> {
  const work = mkdtempSync(path.join(tmpdir(), 'kingdom-party-dev-'));
  const port = process.env['PORT'] || '8090';
  const built = path.join(work, 'games');
  let server: ChildProcess | null = null;

  async function rebuild(): Promise<void> {
    try {
      for (const source of sources) await packGame(source, built);
    } catch (error) {
      console.error(`\n${error instanceof Error ? error.message : String(error)}`);
      console.error('Still running the last version that worked. Waiting for changes...');
      return;
    }
    if (server && server.exitCode === null) {
      const stopped = new Promise((resolve) => server!.once('exit', resolve));
      server.kill();
      await stopped;
    }
    server = spawn(process.execPath, [path.join(root, 'packages/server/src/main.ts')], {
      env: {
        ...process.env,
        PORT: port,
        DATA_DIR: path.join(work, 'data'),
        BUILT_IN_GAMES_DIR: built,
        GAMES_DIR: path.join(work, 'none'),
        KP_DEV: '1',
      },
      // The last one lets the server notice if this command is killed.
      stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
    });
    server.stdout!.setEncoding('utf8').on('data', (text: string) => {
      // Errors only; the rest is noise while developing.
      for (const line of text.split('\n')) if (line.includes('"level":50')) console.error(line);
    });
  }

  await rebuild();
  console.log(`\nOpen http://localhost:${port}/dev  (Ctrl+C to stop)`);
  console.log('Saving a file rebuilds the game and restarts the server, with the game paused.');

  let waiting: NodeJS.Timeout | undefined;
  let working = Promise.resolve();
  for (const source of sources) {
    for (const part of ['src', 'assets']) {
      const folder = path.join(source, part);
      if (!existsSync(folder)) continue;
      watch(folder, { recursive: true }, () => {
        clearTimeout(waiting);
        waiting = setTimeout(() => {
          console.log('Rebuilding...');
          working = working.then(rebuild).then(() => console.log('Ready.'));
        }, 150);
      });
    }
  }
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      server?.kill();
      rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      process.exit(0);
    });
  }
}

const [command, name, output] = process.argv.slice(2);
try {
  if (command === 'new' && name) {
    await newGame(locate(name), root);
  } else if (command === 'dev') {
    if (!existsSync(path.join(root, 'packages/web/dist/index.html'))) {
      throw new Error('Run "pnpm build" once first, to build the pages');
    }
    await dev(name ? [locate(name)] : builtInGames());
  } else if (command === 'pack' && name) {
    const source = locate(name);
    const outDir = output
      ? path.resolve(process.env['INIT_CWD'] ?? '.', output)
      : path.join(source, 'dist');
    console.log(`Packed ${zipGame(await packGame(source, outDir))}`);
  } else if (command === 'build') {
    const outDir = path.join(root, 'dist/games');
    rmSync(outDir, { recursive: true, force: true });
    for (const source of builtInGames())
      console.log(`Built ${(await packGame(source, outDir)).id}`);
  } else {
    console.log(HELP);
    process.exitCode = command ? 1 : 0;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
