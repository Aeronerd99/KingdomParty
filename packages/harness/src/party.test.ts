import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@kingdom-party/sdk/connection';
import { CHARACTERS } from '@kingdom-party/sdk/protocol';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { kpPack, REPOSITORY, SERVER, TestServer } from './test-server.ts';

let dataDir: string;
let builtInGames: string;
let server: TestServer;
let clients: Client[];

beforeAll(async () => {
  builtInGames = await mkdtemp(path.join(tmpdir(), 'kingdom-party-games-'));
  await kpPack(path.join(REPOSITORY, 'games/reference'), builtInGames);
});
afterAll(() => rm(builtInGames, { recursive: true, force: true }));

const boot = async (port = 0) => {
  server = await TestServer.start({ port, dataDir, builtInGames });
};
function connect(hello: ConstructorParameters<typeof Client>[1]): Client {
  const client = new Client(`ws://127.0.0.1:${server.port}/ws`, hello);
  clients.push(client);
  return client;
}
async function gather(): Promise<{ host: Client; phones: Client[] }> {
  const host = connect({ role: 'host' });
  await host.until(() => true);
  const phones: Client[] = [];
  for (let i = 0; i < 8; i++) {
    const phone = connect({ role: 'player' });
    phones.push(phone);
    await phone.until(() => true);
    const character = CHARACTERS[i]!;
    expect(await phone.send({ type: 'join', name: `Player ${i + 1}`, character })).toBeNull();
  }
  return { host, phones };
}
const pick = (phone: Client, number: number) =>
  phone.send({ type: 'move', step: 'pick', move: 'pick', data: number });

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), 'kingdom-party-'));
  clients = [];
  await boot();
});
afterEach(async () => {
  for (const client of clients) client.close();
  await server.kill();
  await rm(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('eight clients join, play and score a full reference game', async () => {
  const { host, phones } = await gather();
  expect(await host.send({ type: 'startGame', game: 'reference', config: {} })).toBeNull();
  await Promise.all(phones.map((phone) => phone.until((state) => state.game?.playing === true)));
  // Everyone picks at once. 1 and 2 are shared, so player 5's 3 wins.
  const picks = [1, 1, 2, 2, 3, 4, 5, 6];
  const replies = await Promise.all(phones.map((phone, i) => pick(phone, picks[i]!)));
  expect(replies).toEqual(picks.map(() => null));
  await host.until((state) => state.game?.frame.step === 'reveal');
  expect(await phones[0]!.send({ type: 'skipTimer', step: 'reveal', id: 'reveal' })).toBeNull();
  for (const client of [host, ...phones]) {
    const state = await client.until((state) => state.game?.frame.result != null);
    expect(state.party.players.map((player) => player.points)).toEqual([3, 3, 3, 3, 5, 3, 3, 3]);
  }
});

test('killing the server mid-game resumes the same step, paused', async () => {
  const { host, phones } = await gather();
  await host.send({ type: 'startGame', game: 'reference', config: {} });
  for (const [i, phone] of phones.slice(0, 4).entries())
    expect(await pick(phone, i + 1)).toBeNull();

  const { port } = server;
  await server.kill();
  await boot(port);

  // Every client reconnects by itself, to its own seat and its own pick.
  for (const [i, phone] of phones.entries()) {
    const state = await phone.until(
      (state) => state.game?.frame.paused === true && state.you.seat !== null,
    );
    expect(state.game?.frame.step).toBe('pick');
    expect(state.game?.frame.view).toMatchObject({ picked: 4, yourPick: i < 4 ? i + 1 : null });
  }
  expect(await pick(phones[4]!, 9)).toBe('paused');
  await host.until((state) => state.game?.frame.paused === true);
  expect(await host.send({ type: 'resume' })).toBeNull();
  for (const phone of phones.slice(4)) expect(await pick(phone, 9)).toBeNull();
  await host.until((state) => state.game?.frame.step === 'reveal');
});

test('a client that drops gets its seat and full view back within 2 seconds', async () => {
  const { host, phones } = await gather();
  await host.send({ type: 'startGame', game: 'reference', config: {} });
  const phone = phones[3]!;
  await pick(phone, 7);
  const { seat } = phone.state!.you;

  phone.drop();
  expect(phone.state).toBeNull();
  const started = performance.now();
  const state = await phone.until((state) => state.game != null);
  expect(performance.now() - started).toBeLessThan(2000);
  expect(state.you.seat).toBe(seat);
  expect(state.party.players).toHaveLength(8);
  expect(state.game?.frame.view).toMatchObject({ phase: 'pick', yourPick: 7 });
});

test('a player device sending a host command is refused', async () => {
  const { host, phones } = await gather();
  const player = phones[1]!;
  const start = { type: 'startGame', game: 'reference', config: {} } as const;
  expect(await player.send(start)).toBe('not-allowed');
  expect(host.state?.game).toBeNull();
  await host.send(start);
  const { number } = (await host.until((state) => state.game != null)).game!;
  for (const message of [
    { type: 'pause' },
    { type: 'endGame', number },
    { type: 'newParty' },
  ] as const) {
    expect(await player.send(message)).toBe('not-allowed');
  }
  expect(host.state?.game?.frame).toMatchObject({ step: 'pick', paused: false });
});

test('a client that never reads is cut off', async () => {
  const { WebSocket: Raw } = await import('ws');
  const socket = new Raw(`ws://127.0.0.1:${server.port}/ws`);
  await new Promise((resolve) => socket.once('open', resolve));
  const cut = new Promise((resolve) => socket.once('close', resolve));
  // A pause below the WebSocket layer, so nothing drains the server's replies.
  (socket as unknown as { _socket: { pause(): void } })._socket.pause();
  const flood = setInterval(() => {
    for (let i = 0; i < 5000; i++) if (socket.readyState === 1) socket.send('{"type":"ping"}');
  }, 5);
  // A paused socket notices only when it writes or resumes.
  const healthy = await fetch(`http://127.0.0.1:${server.port}/healthz`);
  expect(healthy.ok).toBe(true);
  const giveUp = setTimeout(() => socket.terminate(), 15_000);
  const started = performance.now();
  await cut;
  clearInterval(flood);
  clearTimeout(giveUp);
  expect(performance.now() - started).toBeLessThan(14_000);
}, 20_000);

test('a port already in use is reported plainly', async () => {
  const second = spawn(process.execPath, [SERVER], {
    env: { ...process.env, PORT: String(server.port), DATA_DIR: path.join(dataDir, 'second') },
  });
  let output = '';
  second.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  second.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
  expect(await new Promise((resolve) => second.once('close', resolve))).toBe(1);
  expect(output).toContain('address already in use');
  expect(output).not.toContain('Unhandled');
});

test('a page from another site cannot connect', async () => {
  const status = await new Promise((resolve, reject) => {
    import('node:http').then(({ get }) => {
      const request = get({
        port: server.port,
        host: '127.0.0.1',
        path: '/ws',
        headers: {
          connection: 'Upgrade',
          upgrade: 'websocket',
          'sec-websocket-version': '13',
          'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
          origin: 'http://elsewhere.example',
        },
      });
      request.on('response', (response) => resolve(response.statusCode));
      request.on('upgrade', (_response, socket) => {
        socket.destroy();
        resolve('connected');
      });
      request.on('error', reject);
    }, reject);
  });
  expect(status).toBe(403);
});
