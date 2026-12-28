import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createApp } from './app.ts';

let webRoot: string;
let app: FastifyInstance;

beforeAll(async () => {
  webRoot = await mkdtemp(join(tmpdir(), 'kingdom-party-'));
  await writeFile(join(webRoot, 'index.html'), '<h1>Test page</h1>');
  app = createApp({ webRoot });
});

afterAll(async () => {
  await app.close();
  await rm(webRoot, { recursive: true });
});

test('reports healthy', async () => {
  const response = await app.inject('/healthz');
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: 'ok' });
});

test('serves the web page at the root', async () => {
  const response = await app.inject('/');
  expect(response.statusCode).toBe(200);
  expect(response.headers['content-type']).toContain('text/html');
  expect(response.body).toContain('Test page');
});

test('does not serve files outside the web root', async () => {
  const response = await app.inject('/%2e%2e/package.json');
  expect(response.statusCode).toBeGreaterThanOrEqual(400);
});
