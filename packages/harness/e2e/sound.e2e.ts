import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { devices, expect, test, type Browser, type Page } from '@playwright/test';
import { TestServer } from '../src/test-server.ts';

let work: string;
let server: TestServer;
const address = (page = '/') => `http://127.0.0.1:${server.port}${page}`;

test.beforeEach(async () => {
  work = mkdtempSync(path.join(tmpdir(), 'kingdom-party-sound-'));
  server = await TestServer.start({ dataDir: path.join(work, 'data') });
});
test.afterEach(async () => {
  await server.kill();
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

interface Played {
  loop: boolean;
  end: number;
  duration: number;
}
declare global {
  interface Window {
    played: Played[];
  }
}
/** Notes everything the page starts to play. */
const listen = (page: Page) =>
  page.addInitScript(() => {
    window.played = [];
    const { start } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (...when) {
      const { loop, loopEnd, buffer } = this;
      window.played.push({ loop, end: loopEnd, duration: buffer?.duration ?? 0 });
      start.apply(this, when);
    };
  });
const music = (page: Page) => page.evaluate(() => window.played.filter(({ loop }) => loop));
const sounds = (page: Page) => page.evaluate(() => window.played.filter(({ loop }) => !loop));
const recordings = (page: Page) => {
  const names: string[] = [];
  page.on('request', (request) => {
    const name = /assets\/([a-z-]+?)-[\w-]{8}\.mp3$/.exec(request.url())?.[1];
    if (name) names.push(name);
  });
  return names;
};

async function join(browser: Browser, character: string, name: string): Promise<Page> {
  const phone = await (await browser.newContext(devices['Pixel 7'])).newPage();
  await phone.goto(address());
  await phone.getByRole('button', { name: character }).click();
  await phone.getByLabel('Your name').fill(name);
  await phone.getByRole('button', { name: 'Join' }).click();
  await expect(phone.getByRole('banner')).toBeVisible();
  return phone;
}

test('only the chosen device plays: music for each scene, arrivals and effects', async ({
  browser,
  page: display,
}) => {
  const [names, ownNames] = [recordings(display), [] as string[]];
  await listen(display);
  await display.clock.setFixedTime(new Date(2026, 9, 3, 12));
  await display.goto(address('/display'));
  const lead = await join(browser, 'Knight', 'Ann');
  ownNames.push(...recordings(lead));
  await expect(display.getByRole('list', { name: 'Party' })).toContainText('Ann');
  expect(names).toEqual([]);

  await display.getByRole('button', { name: 'Play sound on this device' }).click();
  await expect.poll(() => names).toEqual(['market-day']);
  await expect.poll(async () => (await music(display)).length).toBe(1);
  // The part that repeats has to be inside what this browser made of the file.
  for (const { end, duration } of await music(display)) expect(duration).toBeGreaterThan(end);

  const other = await join(browser, 'Mage', 'Bo');
  await expect.poll(async () => (await sounds(display)).length).toBe(1);
  await expect(lead.getByRole('button', { name: 'Play sound on this device' })).toBeVisible();
  await expect(other.getByRole('region', { name: 'Sound' })).toHaveCount(0);

  await lead.getByRole('button', { name: /^Reference/ }).click();
  await lead.getByRole('button', { name: 'Start', exact: true }).click();
  await expect.poll(() => names).toContain('kings-feast');
  await expect.poll(async () => (await music(display)).length).toBe(2);
  expect(names).toContain('travel');
  expect(ownNames).toEqual([]);

  await display.getByText('Sound', { exact: true }).click();
  await display.getByRole('button', { name: 'Turn the sound off' }).click();
  const before = (await sounds(display)).length;
  await join(browser, 'Bard', 'Cy');
  await expect(display.getByRole('button', { name: 'Play sound on this device' })).toBeVisible();
  expect((await sounds(display)).length).toBe(before);
});

test('the choice and the volume outlast a reload', async ({ page }) => {
  await listen(page);
  await page.goto(address('/host'));
  await page.getByRole('button', { name: 'Play sound on this device' }).click();
  await page.getByText('Sound', { exact: true }).click();
  await page.getByLabel('Music').fill('80');
  await page.reload();
  const lost = page.getByRole('button', { name: 'Turn the sound back on' });
  const summary = page.getByText('Sound', { exact: true });
  await expect(lost.or(summary)).toBeVisible();
  // Any tap will do, not only one on the button.
  await page.getByRole('heading', { name: 'Kingdom Party' }).click();
  await expect(lost).toHaveCount(0);
  await expect.poll(async () => (await music(page)).length).toBeGreaterThan(0);
  await summary.click();
  await expect(page.getByLabel('Music')).toHaveValue('80');
});
