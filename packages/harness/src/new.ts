import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const TEMPLATE_ID = 'my-game';
const DEV_TOOLS = ['@types/react', 'react', 'typescript', 'vitest'];

/** Copies the template to a new folder and installs what it needs. */
export async function newGame(folder: string, root: string, install = true): Promise<void> {
  const id = path.basename(folder);
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(id)) {
    throw new Error(`"${id}" cannot be a game name: use lower-case words joined by hyphens`);
  }
  if (existsSync(folder) && readdirSync(folder).length > 0) {
    throw new Error(`${folder} already exists and is not empty`);
  }

  const template = path.join(import.meta.dirname, '../template');
  for (const part of ['src', 'assets']) {
    cpSync(path.join(template, part), path.join(folder, part), { recursive: true });
  }
  for (const file of readdirSync(path.join(folder, 'src'))) {
    const target = path.join(folder, 'src', file);
    writeFileSync(target, readFileSync(target, 'utf8').replaceAll(TEMPLATE_ID, id));
  }

  const inside = path.dirname(folder) === path.join(root, 'games');
  writeJson(
    path.join(folder, 'package.json'),
    inside ? insidePackage(id) : outsidePackage(id, folder, root),
  );
  const base = JSON.parse(readFileSync(path.join(root, 'tsconfig.base.json'), 'utf8')) as {
    compilerOptions: object;
  };
  const screens = { lib: ['ES2024', 'DOM', 'DOM.Iterable'], jsx: 'react-jsx' };
  writeJson(
    path.join(folder, 'tsconfig.json'),
    inside
      ? { extends: '../../tsconfig.base.json', compilerOptions: screens, include: ['src'] }
      : { compilerOptions: { ...base.compilerOptions, ...screens }, include: ['src'] },
  );
  if (!inside) writeFileSync(path.join(folder, '.gitignore'), 'node_modules/\ndist/\n');

  if (install) {
    const { packageManager } = JSON.parse(
      readFileSync(path.join(root, 'package.json'), 'utf8'),
    ) as { packageManager: string };
    // A fixed command, so using a shell is safe. Windows needs one to run npx.
    const { status } = spawnSync(`npx --yes ${packageManager} install`, {
      cwd: folder,
      shell: true,
      stdio: 'inherit',
    });
    if (status !== 0) throw new Error(`The game is in ${folder}, but installing failed`);
  }
  const next = inside ? `pnpm kp dev ${id}` : `pnpm dev, in ${folder}`;
  console.log(`
Created ${folder}
Next: ${next}
Guide: docs/GAME_SDK.md`);
}

function insidePackage(id: string): object {
  return {
    name: `@kingdom-party/game-${id}`,
    version: '1.0.0',
    private: true,
    type: 'module',
    scripts: { typecheck: 'tsc -p .' },
    dependencies: { '@kingdom-party/sdk': 'workspace:*', '@kingdom-party/ui': 'workspace:*' },
    devDependencies: { '@types/react': 'catalog:', react: 'catalog:' },
  };
}

/** Outside the repository, the SDK is linked and tools use the same versions as here. */
function outsidePackage(id: string, folder: string, root: string): object {
  const link = (name: string) =>
    `link:${path.relative(folder, path.join(root, 'packages', name)).replaceAll(path.sep, '/')}`;
  const kp = path
    .relative(folder, path.join(root, 'packages/harness/src/kp.ts'))
    .replaceAll(path.sep, '/');
  const versions = readFileSync(path.join(root, 'pnpm-workspace.yaml'), 'utf8');
  const version = (name: string) => {
    const found = new RegExp(`^ +'?${name}'?: ([\\d.]+)$`, 'm').exec(versions)?.[1];
    if (!found) throw new Error(`No version is set for ${name}`);
    return found;
  };
  return {
    name: id,
    version: '1.0.0',
    private: true,
    type: 'module',
    scripts: {
      dev: `node "${kp}" dev .`,
      // Not "pack", which is a command of pnpm's own.
      'pack-game': `node "${kp}" pack .`,
      test: 'vitest run',
      typecheck: 'tsc -p .',
    },
    dependencies: { '@kingdom-party/sdk': link('sdk'), '@kingdom-party/ui': link('ui') },
    devDependencies: Object.fromEntries(DEV_TOOLS.map((name) => [name, version(name)])),
  };
}

function writeJson(file: string, value: object): void {
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}
