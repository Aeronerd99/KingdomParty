import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, test } from 'vitest';

// Uses the real config, so this fails if the rules are ever switched off.
const root = path.resolve(import.meta.dirname, '../..');
const eslint = new ESLint({ cwd: root });

async function rulesBroken(file, code) {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, file) });
  return result.messages.map((message) => message.ruleId ?? message.message);
}

const IMPORT = 'kingdom/import-boundaries';
const NAME = 'kingdom/no-game-names';
const GAME = 'games/werewolf/src/rules.ts';

describe('imports', () => {
  test.each([
    ['server', `import '@kingdom-party/server';`],
    ['engine', `import '@kingdom-party/engine';`],
    ['a deep path', `import '@kingdom-party/engine/src/index.ts';`],
    ['a relative path', `import '../../../packages/engine/src/index.ts';`],
    ['a re-export', `export * from '@kingdom-party/server';`],
    ['a named re-export', `export { x } from '@kingdom-party/server';`],
    ['a dynamic import', `await import('@kingdom-party/server');`],
    ['a template import', 'await import(`@kingdom-party/server`);'],
    ['a type import', `export type X = import('@kingdom-party/engine').X;`],
    ['a path through another package', `import '@kingdom-party/sdk/../server/src/app.ts';`],
    ['node_modules', `import '../node_modules/@kingdom-party/engine/src/index.ts';`],
    ['a file URL', `import '${pathToFileURL(path.join(root, 'packages/server/src/app.ts'))}';`],
    ['another game', `import '@kingdom-party/game-reference';`],
  ])('a game may not import %s', async (_name, code) => {
    expect(await rulesBroken(GAME, code)).toEqual([IMPORT]);
  });

  test.each(['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts'])(
    'the rule covers .%s files',
    async (extension) => {
      const file = `games/werewolf/src/x.${extension}`;
      expect(await rulesBroken(file, `import '@kingdom-party/server';`)).toContain(IMPORT);
    },
  );

  test('a game cannot switch the rule off with a comment', async () => {
    const code = `/* eslint-disable */\nimport '@kingdom-party/server';`;
    expect(await rulesBroken(GAME, code)).toContain(IMPORT);
  });

  test.each([
    `import '@kingdom-party/sdk';`,
    `import '@kingdom-party/ui';`,
    `import 'react';`,
    `import './roles.ts';`,
  ])('a game may use %s', async (code) => {
    expect(await rulesBroken(GAME, code)).toEqual([]);
  });

  test('dependencies between platform packages point one way', async () => {
    const file = 'packages/engine/src/x.ts';
    expect(await rulesBroken(file, `import '@kingdom-party/server';`)).toEqual([IMPORT]);
    expect(
      await rulesBroken('packages/server/src/x.ts', `import '@kingdom-party/engine';`),
    ).toEqual([]);
  });
});

describe('game names in platform code', () => {
  const PLATFORM = 'packages/server/src/x.ts';

  test.each([
    `export const id = 'werewolf';`,
    `export function startWerewolfRound() {}`,
    'export const url = `/games/werewolf/client.js`;',
    `export const id = 'reference';`,
    `export const url = '/games/reference/client.js';`,
  ])('rejects %s', async (code) => {
    expect(await rulesBroken(PLATFORM, code)).toEqual([NAME]);
  });

  test('allows "reference" as an ordinary word', async () => {
    const code = `export const reference = 'see the theme reference';`;
    expect(await rulesBroken(PLATFORM, code)).toEqual([]);
  });

  test('games may name themselves', async () => {
    expect(await rulesBroken(GAME, `export const id = 'werewolf';`)).toEqual([]);
  });
});

test('the engine cannot read the clock, roll its own dice or use Node', async () => {
  const file = 'packages/engine/src/x.ts';
  expect(await rulesBroken(file, 'export const t = Date.now();')).toEqual([
    'no-restricted-globals',
  ]);
  expect(await rulesBroken(file, 'export const t = globalThis.Date.now();')).toEqual([
    'no-restricted-globals',
  ]);
  expect(await rulesBroken(file, 'export const r = Math.random();')).toEqual([
    'no-restricted-properties',
  ]);
  expect(await rulesBroken(file, `import 'node:fs';`)).toEqual(['no-restricted-imports']);
  expect(await rulesBroken(file, `import 'fs';`)).toEqual(['no-restricted-imports']);
});

// pnpm silently skips a package without the script.
test('every package is type-checked', () => {
  for (const area of ['packages', 'games']) {
    for (const name of readdirSync(path.join(root, area))) {
      const manifest = JSON.parse(
        readFileSync(path.join(root, area, name, 'package.json'), 'utf8'),
      );
      expect(manifest.scripts?.typecheck, `${area}/${name}`).toMatch(/^tsc -p \.( |$)/);
    }
  }
});
