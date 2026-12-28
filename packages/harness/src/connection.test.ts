import { createServer, type Server, type Socket } from 'node:net';
import type { AddressInfo } from 'node:net';
import { Client } from '@kingdom-party/sdk/connection';
import { afterEach, expect, test } from 'vitest';

// A network that accepts connections and then says nothing, as bad Wi-Fi can.
let server: Server;
let client: Client;
const sockets: Socket[] = [];
/** Requests rather than sockets: Node opens a spare socket when one is closed. */
let attempts = 0;

afterEach(async () => {
  client.close();
  for (const socket of sockets.splice(0)) socket.destroy();
  await new Promise((resolve) => server.close(resolve));
});

async function openSilently(): Promise<void> {
  attempts = 0;
  server = createServer((socket) => {
    socket.on('error', () => {});
    sockets.push(socket);
    socket.once('data', () => attempts++);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  client = new Client(`ws://127.0.0.1:${port}/ws`, { role: 'host' });
}

test('a connection attempt that hangs is given up and tried again', async () => {
  await openSilently();
  await expect.poll(() => attempts, { timeout: 5000 }).toBeGreaterThan(1);
});

test('waking up does not wait for an attempt that hangs', async () => {
  await openSilently();
  await expect.poll(() => attempts).toBe(1);
  await new Promise((resolve) => setTimeout(resolve, 1100));
  client.wake();
  await expect.poll(() => attempts, { timeout: 500 }).toBe(2);
});
