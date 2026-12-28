import { randomUUID } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { loadRules } from '@kingdom-party/server/games';
import { zipSync } from 'fflate';
import { build, type Plugin } from 'vite';

/** Supplied by the platform, so every game shares one copy. */
const SHARED_BY_RULES = ['@kingdom-party/sdk'];
const SHARED_BY_SCREENS = [
  '@kingdom-party/sdk',
  '@kingdom-party/sdk/client',
  '@kingdom-party/ui',
  'react',
  'react/jsx-runtime',
];

export interface PackedGame {
  id: string;
  /** The unzipped game, which a server can load as it is. */
  folder: string;
}

/** Builds a game's source folder into <outDir>/<id>. */
export async function packGame(source: string, outDir: string): Promise<PackedGame> {
  const rules = path.join(source, 'src/index.ts');
  if (!existsSync(rules)) throw new Error(`There is no game here: ${rules} does not exist`);
  const screens = path.join(source, 'src/client.tsx');

  // A new name every time, because Node remembers what it imported from each path.
  const staging = path.join(outDir, `.staging-${randomUUID()}`);
  rmSync(staging, { recursive: true, force: true });
  try {
    await bundle(source, rules, 'server.js', staging, SHARED_BY_RULES);
    if (existsSync(screens)) {
      await bundle(source, screens, 'client.js', staging, SHARED_BY_SCREENS);
    }
    const { manifest } = await loadRules(path.join(staging, 'server.js'));
    writeFileSync(path.join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    const assets = path.join(source, 'assets');
    if (existsSync(assets)) cpSync(assets, path.join(staging, 'assets'), { recursive: true });

    const folder = path.join(outDir, manifest.id);
    // Never delete someone's work, such as the source folder itself.
    if (existsSync(folder) && readdirSync(folder).length > 0) {
      const isPacked =
        existsSync(path.join(folder, 'server.js')) && !existsSync(path.join(folder, 'src'));
      if (!isPacked) throw new Error(`${folder} is not a packed game, so it was left alone`);
    }
    // Copied rather than renamed: Windows may still hold the files just imported.
    rmSync(folder, { recursive: true, force: true });
    cpSync(staging, folder, { recursive: true });
    return { id: manifest.id, folder };
  } finally {
    rmSync(staging, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
}

/** Zips a built game into a .kpgame file beside it. */
export function zipGame({ folder }: PackedGame): string {
  const file = `${folder}.kpgame`;
  writeFileSync(file, zipSync(readTree(folder)));
  return file;
}

async function bundle(
  root: string,
  entry: string,
  fileName: string,
  outDir: string,
  shared: string[],
): Promise<void> {
  mkdirSync(outDir, { recursive: true });
  await build({
    root,
    configFile: false,
    logLevel: 'warn',
    publicDir: false,
    // Whatever NODE_ENV says: the platform supplies only the production JSX runtime.
    oxc: { jsx: { runtime: 'automatic', development: false } },
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [refuse()],
    build: {
      outDir,
      emptyOutDir: false,
      target: 'es2022',
      lib: { entry, formats: ['es'], fileName: () => fileName },
      rolldownOptions: { external: shared, output: { codeSplitting: false } },
    },
  });
}

/** Stops a game that could not work, or would bypass the platform. */
function refuse(): Plugin {
  const forbidden = /^@kingdom-party\/(?!sdk$|sdk\/client$|ui$)/;
  return {
    name: 'kingdom-party-game',
    enforce: 'pre',
    resolveId(id, importer) {
      const from = importer ? ` (imported by ${path.basename(importer)})` : '';
      if (id.startsWith('node:') || builtinModules.includes(id)) {
        throw new Error(`Games cannot use Node modules: ${id}${from}`);
      }
      if (forbidden.test(id)) throw new Error(`Games cannot use ${id}${from}`);
      if (id.endsWith('.css')) {
        throw new Error(`Games cannot ship style sheets; use the shared UI or style={}: ${id}`);
      }
      return null;
    },
  };
}

function readTree(folder: string): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    files[path.relative(folder, file).replaceAll(path.sep, '/')] = readFileSync(file);
  }
  return files;
}
