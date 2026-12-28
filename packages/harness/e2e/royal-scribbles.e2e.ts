/// <reference lib="dom" />
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { devices, expect, test, type Browser, type Page } from '@playwright/test';
import { TestServer } from '../src/test-server.ts';

let work: string;
let server: TestServer;
const address = (page = '/') => `http://127.0.0.1:${server.port}${page}`;
const dataDir = () => path.join(work, 'data');

test.beforeEach(async () => {
  work = mkdtempSync(path.join(tmpdir(), 'kingdom-party-royal-scribbles-'));
  server = await TestServer.start({ dataDir: dataDir() });
});
test.afterEach(async () => {
  await server.kill();
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

/** Three phones and a host page, with the first word chosen. */
async function begin(browser: Browser) {
  const phones: Page[] = [];
  for (const name of ['Ann', 'Bo', 'Cy']) {
    const context = await browser.newContext(devices['Pixel 7']);
    const phone = await context.newPage();
    await phone.goto(address());
    await phone.getByRole('group', { name: 'Characters' }).getByRole('button').first().click();
    await phone.getByLabel('Your name').fill(name);
    await phone.getByRole('button', { name: 'Join' }).click();
    await expect(phone.getByRole('banner')).toContainText(name);
    phones.push(phone);
  }
  const host = await browser.newPage();
  await host.goto(address('/host'));
  await host.getByRole('button', { name: /^Royal Scribbles/ }).click();
  await host.getByLabel('Drawings by each player').fill('1');
  await host.getByRole('button', { name: 'Start', exact: true }).click();
  const title = host.getByRole('heading', { name: 'is choosing what to draw' });
  const artistName = (await title.textContent())!.split(' ')[0]!;
  const artist = phones[['Ann', 'Bo', 'Cy'].indexOf(artistName)]!;
  const guessers = phones.filter((phone) => phone !== artist);
  const choice = artist.getByRole('group', { name: 'Words' }).getByRole('button').first();
  const word = (await choice.textContent())!;
  await choice.click();
  await expect(artist.getByRole('heading', { name: `Draw: ${word}` })).toBeVisible();
  return { phones, host, artist, guessers, word };
}

const PAPER = /^(The drawing|Your paper|The finished drawing)$/;
/** How many dots of the canvas have something on them. */
const inked = (page: Page) =>
  page.getByRole('img', { name: PAPER }).evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) count++;
    return count;
  });
const expectInk = (page: Page) => expect.poll(() => inked(page)).toBeGreaterThan(500);
const expectBlank = (page: Page) => expect.poll(() => inked(page)).toBe(0);

/** Puts the pen down and moves it, given in parts of the paper's width. */
async function pen(artist: Page, points: [number, number][]) {
  const box = (await artist.getByRole('img', { name: 'Your paper' }).boundingBox())!;
  for (const [i, [x, y]] of points.entries()) {
    await artist.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: 5 });
    if (i === 0) await artist.mouse.down();
  }
}

test('a turn: live strokes, a refresh, guesses, and a drawing that outlasts a restart', async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const { phones, host, artist, guessers, word } = await begin(browser);
  const [bo, cy] = guessers as [Page, Page];
  // As a whole word, because “What is Ann drawing?” contains “hat”.
  const whole = new RegExp(`\\b${word}\\b`, 'i');
  // Only in the game: the help beside it has words of its own, such as “computer”.
  for (const page of [host, bo, cy]) {
    await expect(page.getByRole('main').getByText(whole)).toHaveCount(0);
  }

  // Everyone sees the line while the pen is still down.
  await pen(artist, [
    [0.2, 0.2],
    [0.8, 0.5],
  ]);
  for (const page of [host, artist, bo, cy]) await expectInk(page);
  await artist.mouse.up();

  // A page opened again gets what was drawn before.
  await bo.reload();
  await expectInk(bo);
  await artist.reload();
  await expectInk(artist);

  await artist.getByRole('button', { name: 'Undo' }).click();
  for (const page of [host, artist, bo]) await expectBlank(page);
  await artist.getByRole('button', { name: 'Red' }).click();
  await artist.getByRole('button', { name: 'Thick' }).click();
  await pen(artist, [
    [0.3, 0.7],
    [0.7, 0.7],
  ]);
  await artist.mouse.up();
  await expectInk(host);
  const drawn = await inked(host);

  await bo.getByLabel('Your guess').fill('zog');
  await bo.getByRole('button', { name: 'Guess' }).click();
  await expect(bo.getByLabel('Your guess')).toHaveValue('');
  for (const page of [host, artist, cy]) await expect(page.getByText('“zog”')).toBeVisible();
  await bo.getByLabel('Your guess').fill(word);
  await bo.getByRole('button', { name: 'Guess' }).click();
  await expect(bo.getByText(`You got it: ${word}!`)).toBeVisible();
  await expect(host.getByText('1 of 2 have guessed it')).toBeVisible();
  await expect(host.getByRole('main').getByText(whole)).toHaveCount(0);
  await cy.getByLabel('Your guess').fill(word);
  await cy.getByRole('button', { name: 'Guess' }).click();

  for (const page of [host, ...phones]) {
    await expect(page.getByRole('heading', { name: `It was: ${word}` })).toBeVisible();
    await expectInk(page);
  }
  // Drawn again from what the server saved, it is the same picture.
  await host.getByRole('button', { name: 'Pause' }).click();
  const { port } = server;
  await server.kill();
  server = await TestServer.start({ dataDir: dataDir(), port });
  await host.goto(address('/host'));
  await expect(host.getByRole('heading', { name: `It was: ${word}` })).toBeVisible();
  await expect.poll(() => inked(host)).toBeGreaterThan(drawn * 0.98);
  expect(await inked(host)).toBeLessThan(drawn * 1.02);
});

test('a stroke reaches the display quickly, however long the drawing', async ({ browser }) => {
  test.setTimeout(60_000);
  const { host, artist } = await begin(browser);
  // Fills the paper first, as a busy artist would.
  for (let row = 0; row < 12; row++) {
    await pen(artist, [
      [0.05, 0.05 + row * 0.03],
      [0.95, 0.05 + row * 0.03],
    ]);
    await artist.mouse.up();
  }
  await expectInk(host);

  // Watches the place of one dot. One computer runs both, so their clocks agree.
  const watch = (page: Page, y: number) =>
    page.getByRole('img', { name: PAPER }).evaluate((element, y) => {
      const context = (element as HTMLCanvasElement).getContext('2d')!;
      return new Promise<number>((resolve) => {
        const look = () => {
          const { data } = context.getImageData(490, y - 10, 20, 20);
          if (data.some((value) => value > 0)) resolve(performance.timeOrigin + performance.now());
          else setTimeout(look, 2);
        };
        look();
      });
    }, y);
  await artist.evaluate(() => {
    document.addEventListener('pointerdown', () => {
      Object.assign(globalThis, { downAt: performance.timeOrigin + performance.now() });
    });
  });
  const times: number[] = [];
  for (let i = 0; i < 11; i++) {
    const y = 500 + i * 40;
    const seen = watch(host, y);
    await pen(artist, [[0.5, y / 1000]]);
    const at = await seen;
    await artist.mouse.up();
    const down = await artist.evaluate(() => (globalThis as unknown as { downAt: number }).downAt);
    times.push(at - down);
  }
  times.sort((a, b) => a - b);
  console.log(
    `Pen to display: median ${times[5]!.toFixed(0)} ms, slowest ${times[10]!.toFixed(0)} ms`,
  );
  expect(times[5]).toBeLessThan(150);
});
