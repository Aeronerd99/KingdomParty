import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ManifestSchema, type GameDefinition, type Manifest } from '@kingdom-party/engine';
import type { LibraryGame, LibraryMessage } from '@kingdom-party/sdk/protocol';
import sdk from '@kingdom-party/sdk/package.json' with { type: 'json' };
import { unzipSync } from 'fflate';
import semver from 'semver';
import { z } from 'zod';

export const SDK_VERSION = sdk.version;
const START_WITHIN_MS = 10_000;

// Games leave the SDK out of their bundle, so that all of them use this server's copy.
const sdkUrl = import.meta.resolve('@kingdom-party/sdk');
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === '@kingdom-party/sdk'
      ? { url: sdkUrl, shortCircuit: true }
      : next(specifier, context),
});

export interface InstalledGame {
  definition: GameDefinition;
  dir: string;
  /** Changes whenever the screens do, so browsers never use old ones. */
  stamp: string;
  library: LibraryGame;
}
export interface InstalledGames {
  games: Map<string, InstalledGame>;
  problems: LibraryMessage['problems'];
}

export interface LoadOptions {
  /** Searched in order for game folders and .kpgame files. Missing ones are skipped. */
  dirs: string[];
  /** Emptied, then used to unpack .kpgame files. */
  unpackDir: string;
}

/** Loads every game it can. One that fails is reported and does not affect the rest. */
export async function loadGames({ dirs, unpackDir }: LoadOptions): Promise<InstalledGames> {
  rmSync(unpackDir, { recursive: true, force: true });
  const games: InstalledGames['games'] = new Map();
  const problems: InstalledGames['problems'] = [];

  for (const dir of dirs.filter((each) => existsSync(each))) {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      problems.push({ source: path.basename(dir), message: describe(error) });
      continue;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const isPackage = entry.isFile() && entry.name.endsWith('.kpgame');
      // Other files, such as a README, are nobody's mistake.
      if ((!isPackage && !entry.isDirectory()) || entry.name.startsWith('.')) continue;
      try {
        const found = path.join(dir, entry.name);
        const folder = isPackage
          ? unpack(found, path.join(unpackDir, `${games.size + problems.length}`))
          : found;
        const game = await loadGame(folder);
        const { id } = game.definition.manifest;
        if (games.has(id)) throw new Error(`Another game already has the id "${id}"`);
        games.set(id, game);
      } catch (error) {
        problems.push({ source: entry.name, message: describe(error) });
      }
    }
  }
  return { games, problems };
}

export function readManifest(folder: string): Manifest {
  const file = path.join(folder, 'manifest.json');
  if (!existsSync(file)) throw new Error('There is no manifest.json');
  return ManifestSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

async function loadGame(folder: string): Promise<InstalledGame> {
  const manifest = readManifest(folder);
  if (!semver.satisfies(SDK_VERSION, manifest.sdk)) {
    throw new Error(`It needs SDK ${manifest.sdk}, but this server has ${SDK_VERSION}`);
  }
  const definition = await loadRules(path.join(folder, 'server.js'));
  if (definition.manifest.id !== manifest.id || definition.manifest.version !== manifest.version) {
    throw new Error('manifest.json does not match server.js; pack the game again');
  }
  const clientFile = path.join(folder, 'client.js');
  const hasClient = existsSync(clientFile);
  const stamp = createHash('sha256')
    .update(hasClient ? readFileSync(clientFile) : manifest.version)
    .digest('hex')
    .slice(0, 12);
  const { id, name, summary, minutes, players, display, theme } = manifest;
  return {
    definition,
    dir: folder,
    stamp,
    library: {
      ...{ id, name, summary, minutes, players, display, theme },
      icon: existsSync(path.join(folder, 'assets/icon.svg'))
        ? `/games/${id}/${stamp}/assets/icon.svg`
        : null,
      client: hasClient ? `/games/${id}/${stamp}/client.js` : null,
      config: z.toJSONSchema(definition.config as z.ZodType, { io: 'input' }),
    },
  };
}

/** Imports a game's rules and checks they are usable. */
export async function loadRules(file: string): Promise<GameDefinition> {
  if (!existsSync(file)) throw new Error('There is no server.js');
  let timeout: NodeJS.Timeout | undefined;
  const module = await Promise.race([
    import(pathToFileURL(file).href) as Promise<{ default?: Partial<GameDefinition> }>,
    new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(
        () => reject(new Error('Its rules took too long to load')),
        START_WITHIN_MS,
      );
    }),
  ]).finally(() => clearTimeout(timeout));

  const game = module.default;
  if (!game)
    throw new Error('Its rules have no default export; use "export default defineGame(...)"');
  for (const part of ['setup', 'reduce', 'timers', 'view', 'result'] as const) {
    if (typeof game[part] !== 'function') throw new Error(`Its rules have no ${part}()`);
  }
  if (!game.moves || typeof game.config?.safeParse !== 'function') {
    throw new Error('Its rules need "moves" and a Zod "config"');
  }
  ManifestSchema.parse(game.manifest);
  if (!game.config.safeParse({}).success) {
    throw new Error('Every config field needs a default, so that {} is a valid config');
  }
  return game as GameDefinition;
}

function unpack(file: string, folder: string): string {
  const files = Object.entries(unzipSync(readFileSync(file)));
  for (const [name, content] of files) {
    const target = path.resolve(folder, name);
    if (!target.startsWith(folder + path.sep)) throw new Error(`It has an unsafe path: ${name}`);
    if (name.endsWith('/')) continue;
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return folder;
}

function describe(error: unknown): string {
  if (error instanceof z.ZodError) return z.prettifyError(error);
  return error instanceof Error ? error.message : String(error);
}
