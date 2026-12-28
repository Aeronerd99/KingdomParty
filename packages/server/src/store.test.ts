import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { openStore } from './store.ts';

test('keeps only the latest snapshot, across reopening', async () => {
  const parent = await mkdtemp(path.join(tmpdir(), 'kingdom-party-'));
  const dir = path.join(parent, 'not', 'there', 'yet');
  const first = openStore(dir);
  expect(first.load()).toBeNull();
  first.save('one');
  first.save('two');
  first.close();
  const second = openStore(dir);
  expect(second.load()).toBe('two');
  second.setAside('broken');
  expect(second.load()).toBe('two');
  second.close();
  await rm(parent, { recursive: true });
});
