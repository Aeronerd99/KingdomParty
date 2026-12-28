import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@kingdom-party/sdk/connection';
import { zipSync } from 'fflate';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { newGame } from './new.ts';
import { kpPack, REPOSITORY, TestServer } from './test-server.ts';

let work: string;
let builtInGames: string;
/** The packed game's folder; its .kpgame file is beside it. */
let packed: string;
let addedGames: string;
let dataDir: string;
let server: TestServer | null = null;
let host: Client | null = null;

beforeAll(async () => {
  // Outside the repository, as someone else's game would be.
  work = mkdtempSync(path.join(tmpdir(), 'kingdom-party-games-'));
  builtInGames = path.join(work, 'built-in');
  await kpPack(path.join(REPOSITORY, 'games/reference'), builtInGames);
  rmSync(path.join(builtInGames, 'reference.kpgame'));
  const source = path.join(work, 'elsewhere', 'pick-a-side');
  await newGame(source, REPOSITORY, false);
  packed = await kpPack(source, path.join(source, 'dist'));
});
afterAll(() => rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
beforeEach(() => {
  addedGames = mkdtempSync(path.join(work, 'added-'));
  dataDir = mkdtempSync(path.join(work, 'data-'));
});
afterEach(async () => {
  host?.close();
  await server?.kill();
  host = server = null;
});

/** Starts or restarts the server, and connects a host. */
async function restart(options: { publicUrl?: string } = {}) {
  await server?.kill();
  server = await TestServer.start({ dataDir, builtInGames, addedGames, ...options });
  host = new Client(`ws://127.0.0.1:${server.port}/ws`, { role: 'host' });
  await host!.until(() => true);
  return host.snapshot.library!;
}
const url = (page: string) => `http://127.0.0.1:${server!.port}${page}`;
const status = async (page: string) => (await fetch(url(page))).status;
/** A game folder with the given files on top of a good one. */
function addBroken(name: string, files: Record<string, string>) {
  const folder = path.join(addedGames, name);
  cpSync(packed, folder, { recursive: true });
  for (const [file, content] of Object.entries(files))
    writeFileSync(path.join(folder, file), content);
}
const manifest = () =>
  JSON.parse(readFileSync(path.join(packed, 'manifest.json'), 'utf8')) as Record<string, unknown>;

test('a .kpgame file made outside the repository loads after a restart, and plays', async () => {
  const before = await restart();
  expect(before.games.map(({ id }) => id)).toEqual(['reference']);
  cpSync(`${packed}.kpgame`, path.join(addedGames, 'pick-a-side.kpgame'));
  host!.close();

  const after = await restart();
  expect(after.problems).toEqual([]);
  expect(after.games.map(({ id }) => id)).toEqual(['reference', 'pick-a-side']);
  const { client } = after.games[1]!;
  expect(await (await fetch(url(client!))).text()).toContain('@kingdom-party/ui');

  const phones = ['knight', 'mage', 'bard'] as const;
  const players = await Promise.all(
    phones.map(async (character) => {
      const phone = new Client(`ws://127.0.0.1:${server!.port}/ws`, { role: 'player' });
      await phone.until(() => true);
      expect(await phone.send({ type: 'join', name: character, character })).toBeNull();
      return phone;
    }),
  );
  expect(await host!.send({ type: 'startGame', game: 'pick-a-side', config: {} })).toBeNull();
  const sides = ['sun', 'sun', 'moon'];
  for (const [i, phone] of players.entries()) {
    await phone.until((state) => state.game !== null);
    const move = { type: 'move', step: 'pick', move: 'pick', data: sides[i] } as const;
    expect(await phone.send(move)).toBeNull();
  }
  const state = await host!.until((state) => state.game?.frame.step === 'reveal');
  expect(state.game?.frame.view).toMatchObject({ winner: 'sun' });
  for (const phone of players) phone.close();
});

test('an unzipped game folder loads too', async () => {
  cpSync(packed, path.join(addedGames, 'any-folder-name'), { recursive: true });
  expect((await restart()).games.map(({ id }) => id)).toContain('pick-a-side');
});

test('broken games are reported with their errors, and the others still work', async () => {
  addBroken('a-throws', { 'server.js': `throw new Error('My rules exploded');` });
  addBroken('b-syntax', { 'server.js': 'export default {' });
  addBroken('c-empty', { 'server.js': 'export const x = 1;' });
  addBroken('d-old-sdk', { 'manifest.json': JSON.stringify({ ...manifest(), sdk: '^9.0.0' }) });
  addBroken('e-manifest', { 'manifest.json': JSON.stringify({ ...manifest(), players: 'many' }) });
  addBroken('f-mismatch', { 'manifest.json': JSON.stringify({ ...manifest(), version: '2.0.0' }) });
  addBroken('g-same-id', {});
  addBroken('h-same-id', {});
  mkdirSync(path.join(addedGames, 'i-nothing'));
  writeFileSync(path.join(addedGames, 'j-garbage.kpgame'), 'not a zip file');
  const escaping = zipSync({ '../../escaped.txt': new TextEncoder().encode('out') });
  writeFileSync(path.join(addedGames, 'k-escape.kpgame'), escaping);
  writeFileSync(path.join(addedGames, 'README.md'), 'Not a game, and not a problem.');

  const { games, problems } = await restart();
  expect(games.map(({ id }) => id)).toEqual(['reference', 'pick-a-side']);
  const found = Object.fromEntries(problems.map(({ source, message }) => [source, message]));
  expect(found).toEqual({
    'a-throws': expect.stringContaining('My rules exploded'),
    'b-syntax': expect.any(String),
    'c-empty': expect.stringContaining('no default export'),
    'd-old-sdk': expect.stringContaining('^9.0.0'),
    'e-manifest': expect.stringContaining('players'),
    'f-mismatch': expect.stringContaining('does not match'),
    'h-same-id': expect.stringContaining('pick-a-side'),
    'i-nothing': expect.stringContaining('manifest.json'),
    'j-garbage.kpgame': expect.any(String),
    'k-escape.kpgame': expect.stringContaining('unsafe path'),
  });
  expect(() => readFileSync(path.join(dataDir, 'escaped.txt'))).toThrow();
});

test('a game whose code fails later does not stop the server', async () => {
  const rules = readFileSync(path.join(packed, 'server.js'), 'utf8');
  addBroken('stray', {
    'server.js': `${rules}
      Promise.reject(new Error('stray promise'));
      setTimeout(() => { throw new Error('late throw'); }, 50);`,
  });
  await restart();
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(await status('/healthz')).toBe(200);
});

test('a games folder that cannot be read is reported', async () => {
  addedGames = path.join(addedGames, 'a-file');
  writeFileSync(addedGames, '');
  const { games, problems } = await restart();
  expect(games).toHaveLength(1);
  expect(problems.map(({ source }) => source)).toEqual(['a-file']);
});

test.each([
  ['http://192.168.1.20:8080', 'http://192.168.1.20:8080/'],
  ['192.168.1.20:8080', 'http://192.168.1.20:8080/'],
  ['nas.local:8080', 'http://nas.local:8080/'],
  [' https://party.example/x ', 'https://party.example/'],
  ['', null],
  ['http://', null],
  ['ftp://nas', null],
  ['not an address', null],
])('PUBLIC_URL "%s" gives the join address %s', async (publicUrl, joinUrl) => {
  expect((await restart({ publicUrl })).joinUrl).toBe(joinUrl);
});

describe('files a browser may fetch', () => {
  test('a game’s screens and assets, but never its rules', async () => {
    const { games } = await restart();
    const folder = games[0]!.client!.replace('client.js', '');
    expect(await status(`${folder}client.js`)).toBe(200);
    for (const hidden of [
      'server.js',
      'manifest.json',
      'assets/../server.js',
      'assets/%2e%2e/server.js',
    ]) {
      // Not through fetch(), which would tidy the path first.
      expect(await rawStatus(folder + hidden)).toBe(404);
    }
    expect(await status('/games/nothing/x/client.js')).toBe(404);
    expect(await status('/dev')).toBe(404);
  });
});

async function rawStatus(page: string): Promise<number | undefined> {
  const { get } = await import('node:http');
  return new Promise((resolve, reject) => {
    get({ port: server!.port, host: '127.0.0.1', path: page }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject);
  });
}

describe('packing refuses', () => {
  const pack = async (code: string) => {
    const source = mkdtempSync(path.join(work, 'source-'));
    mkdirSync(path.join(source, 'src'));
    writeFileSync(path.join(source, 'src/index.ts'), code);
    return kpPack(source, path.join(source, 'dist'));
  };

  test.each([
    ['Node modules', `import 'node:fs';`, /cannot use Node modules/],
    ['the server', `import '@kingdom-party/server';`, /cannot use @kingdom-party\/server/],
    ['style sheets', `import './looks.css';`, /style sheets/],
    ['a missing game', 'export const x = 1;', /no default export/],
  ])('%s', async (_name, code, message) => {
    await expect(pack(code)).rejects.toThrow(message);
  });
});

test('packing never replaces a folder that is not a packed game', async () => {
  const source = path.join(work, 'precious', 'pick-a-side');
  await newGame(source, REPOSITORY, false);
  await expect(kpPack(source, path.dirname(source))).rejects.toThrow(/not a packed game/);
  expect(readFileSync(path.join(source, 'src/index.ts'), 'utf8')).toContain('defineGame');
  // Packing twice to a proper place is fine.
  const out = path.join(source, 'dist');
  await kpPack(source, out);
  await kpPack(source, out);
});

test.each(['My Game', 'UPPER', '-x', 'a--b'])('"%s" is not a game name', async (name) => {
  await expect(newGame(path.join(work, name), REPOSITORY, false)).rejects.toThrow(/game name/);
});
