import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { newGame } from '../src/new.ts';
import { REPOSITORY } from '../src/test-server.ts';

/** Runs the real "kp dev" command, and stops it afterwards. */
async function withDev(game: string, port: string, body: (address: string) => Promise<void>) {
  const dev = spawn(process.execPath, ['packages/harness/src/kp.ts', 'dev', game], {
    cwd: REPOSITORY,
    env: { ...process.env, PORT: port },
  });
  let output = '';
  await new Promise<void>((resolve, reject) => {
    const read = (chunk: Buffer) => {
      output += chunk.toString();
      if (output.includes('/dev')) resolve();
    };
    dev.stdout.on('data', read);
    dev.stderr.on('data', read);
    dev.once('exit', () => reject(new Error(output)));
  });
  const address = `http://localhost:${port}/dev`;
  try {
    await expect(async () => expect((await fetch(address)).ok).toBe(true)).toPass();
    await body(address);
  } finally {
    dev.kill();
  }
  // Its server must not be left behind.
  await expect(async () => {
    await expect(fetch(address)).rejects.toThrow();
  }).toPass();
}

test('one display and eight phones play a whole game on one page', async ({ page }) => {
  await withDev('reference', '18090', (address) => playReference(page, address));
});

async function playReference(page: Page, address: string) {
  await page.goto(address);
  const host = page.frameLocator('iframe[title="Host display"]');
  const phone = (n: number) => page.frameLocator(`iframe[title="Phone ${n}"]`);
  await expect(page.locator('iframe')).toHaveCount(9);
  await expect(host.getByRole('list', { name: 'Party' }).getByRole('listitem')).toHaveCount(8);

  // The form comes from the game's config, limits included.
  await host.getByRole('button', { name: /^Reference/ }).click();
  const highest = host.getByLabel('Highest');
  await expect(highest).toHaveValue('10');
  await expect(highest).toHaveAttribute('max', '100');
  await expect(host.getByText('Seconds to pick')).toBeVisible();
  await highest.fill('12');
  await host.getByRole('button', { name: 'Start' }).click();
  await expect(host.getByText('Pick a number from 1 to 12')).toBeVisible();

  // 1, 2 and 3 are shared, so phone 7's 11 beats phone 8's 12.
  const picks = [1, 1, 2, 2, 3, 3, 11, 12];
  for (const [i, number] of picks.entries()) {
    await phone(i + 1)
      .getByRole('button', { name: String(number), exact: true })
      .click();
  }
  for (const frame of [host, phone(1), phone(8)]) {
    await expect(frame.getByRole('heading', { name: 'Phone 7 wins!' })).toBeVisible();
  }
  await host.getByRole('button', { name: 'Skip the wait' }).click();
  const awards = host.getByRole('list', { name: 'Party points won' });
  await expect(awards.getByRole('listitem').first()).toContainText('Phone 7');
  await expect(awards.getByRole('listitem').first()).toContainText('+5');
  await host.getByRole('button', { name: 'Back to the lobby' }).click();
  await expect(phone(7).getByText('5 points').first()).toBeVisible();
}

test('a new game outside the repository runs, and saving a file updates it', async ({ page }) => {
  const work = mkdtempSync(path.join(tmpdir(), 'kingdom-party-new-'));
  try {
    const folder = path.join(work, 'fresh-game');
    await newGame(folder, REPOSITORY, false);
    await withDev(folder, '18091', async (address) => {
      await page.goto(address);
      const host = page.frameLocator('iframe[title="Host display"]');
      await host.getByRole('button', { name: /^Fresh Game/ }).click();
      await host.getByRole('button', { name: 'Start' }).click();
      const phone = page.frameLocator('iframe[title="Phone 3"]');
      await expect(phone.getByRole('heading', { name: 'Pick a side' })).toBeVisible();

      const file = path.join(folder, 'src/client.tsx');
      const code = readFileSync(file, 'utf8');
      writeFileSync(file, code.replace('title="Pick a side"', 'title="Choose wisely"'));
      // The page reconnects by itself, to the same game, with the new screens.
      await expect(phone.getByRole('heading', { name: 'Choose wisely' })).toBeVisible();
      await expect(phone.getByText('(paused)')).toBeVisible();
    });
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
