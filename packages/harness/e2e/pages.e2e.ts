import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { devices, expect, test, type Browser, type Page } from '@playwright/test';
import { REPOSITORY, TestServer } from '../src/test-server.ts';

let work: string;
let server: TestServer;
const address = (page = '/') => `http://127.0.0.1:${server.port}${page}`;

test.beforeEach(() => {
  work = mkdtempSync(path.join(tmpdir(), 'kingdom-party-e2e-'));
});
test.afterEach(async () => {
  await server.kill();
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
const start = async (options: { port?: number; publicUrl?: string; webRoot?: string } = {}) => {
  const addedGames = path.join(work, 'added');
  mkdirSync(addedGames, { recursive: true });
  server = await TestServer.start({ dataDir: path.join(work, 'data'), addedGames, ...options });
};

/** A phone with its own storage, joined through the form. */
async function join(browser: Browser, name: string): Promise<Page> {
  const context = await browser.newContext(devices['Pixel 7']);
  const phone = await context.newPage();
  await phone.goto(address());
  await phone.getByRole('group', { name: 'Characters' }).getByRole('button').first().click();
  await phone.getByLabel('Your name').fill(name);
  await phone.getByRole('button', { name: 'Join' }).click();
  await expect(phone.getByRole('banner')).toContainText(name);
  return phone;
}

test('phones alone can play: the lead starts and controls the game', async ({ browser }) => {
  await start();
  const ann = await join(browser, 'Ann');
  const bo = await join(browser, 'Bo');
  await expect(bo.getByText('Waiting for the next game')).toBeVisible();
  await expect(bo.getByRole('heading', { name: 'Choose a game' })).toBeHidden();

  await ann.getByRole('button', { name: /^Reference/ }).click();
  await ann.getByRole('button', { name: 'Start' }).click();
  await bo.getByRole('button', { name: '4', exact: true }).click();
  await expect(bo.getByRole('button', { name: /^4/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(ann.getByText('1 of 2 have picked')).toBeVisible();
  await expect(bo.getByRole('button', { name: 'Pause' })).toBeHidden();

  // A refresh, a lost network and a server restart all come back to the same place.
  await bo.reload();
  await expect(bo.getByRole('button', { name: /^4/ })).toHaveAttribute('aria-pressed', 'true');
  const { port } = server;
  await server.kill();
  await expect(bo.getByText('Reconnecting…')).toBeVisible();
  await start({ port });
  await expect(bo.getByText('Reconnecting…')).toBeHidden();
  await expect(bo.getByText('(paused)')).toBeVisible();
  await expect(bo.getByRole('button', { name: /^4/ })).toHaveAttribute('aria-pressed', 'true');
  await ann.getByRole('button', { name: 'Resume' }).click();

  await ann.getByRole('button', { name: '9', exact: true }).click();
  await expect(ann.getByRole('heading', { name: 'Bo wins!' })).toBeVisible();
  await ann.getByRole('button', { name: 'Skip the wait' }).click();
  await ann.getByRole('button', { name: 'Back to the lobby' }).click();
  await expect(bo.getByRole('banner')).toContainText('5 points');
});

test('a new device can become the host or the display without typing an address', async ({
  page,
}) => {
  await start();
  await page.goto(address());
  await page.getByRole('button', { name: 'Host controls' }).click();
  await expect(page).toHaveURL(address('/host'));
  await expect(page.getByRole('heading', { name: 'Choose a game' })).toBeVisible();
  await page.goBack();
  await page.getByRole('button', { name: 'Shared display' }).click();
  await expect(page).toHaveURL(address('/display'));
  await expect(page.getByText('Nobody has joined yet.')).toBeVisible();
});

test('the host sees how to join, what is wrong, and who is here', async ({ page, browser }) => {
  await start({ publicUrl: 'http://192.168.1.20:8080' });
  await page.goto(address('/host'));
  await expect(
    page.getByRole('img', { name: 'QR code for http://192.168.1.20:8080/' }),
  ).toBeVisible();
  await expect(page.getByText('No phone is connected yet')).toBeVisible();
  const ann = await join(browser, 'Ann');
  await expect(page.getByText('1 phone connected')).toBeVisible();

  // Moving to another phone with the code.
  const code = /Code ([A-Z]{4})/.exec(
    await page.getByRole('list', { name: 'Party' }).innerText(),
  )![1]!;
  const other = await (await browser.newContext(devices['Pixel 7'])).newPage();
  await other.goto(address());
  await other.getByRole('button', { name: 'I was playing on another phone' }).click();
  await other.getByLabel(/Four-letter code/).fill(code);
  await other.getByRole('button', { name: 'Move' }).click();
  await expect(other.getByRole('banner')).toContainText('Ann');
  await expect(ann.getByLabel('Your name')).toBeVisible();

  await page.getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('button', { name: 'Yes' }).click();
  await expect(page.getByText('Nobody has joined yet.')).toBeVisible();
});

test('party commands are tucked away, and settings outlast a new party', async ({
  page,
  browser,
}) => {
  await start();
  await page.goto(address('/host'));
  const ann = await join(browser, 'Ann');
  const bo = await join(browser, 'Bo');
  const crown = page.getByRole('list', { name: 'Party' }).locator('.kp-crowned');
  await expect(crown).toHaveCount(0);
  await page.getByRole('button', { name: /^Reference/ }).click();
  await page.getByLabel('Highest').fill('7');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await ann.getByRole('button', { name: '1', exact: true }).click();
  await bo.getByRole('button', { name: '2', exact: true }).click();
  await page.getByRole('button', { name: 'Skip the wait' }).click();
  await page.getByRole('button', { name: 'Back to the lobby' }).click();
  await expect(ann.getByRole('banner')).toContainText('5 points');
  // The crown is for whoever has the most party points.
  await expect(crown).toHaveCount(1);
  const wearer = page.getByRole('listitem').filter({ has: page.locator('.kp-crowned') });
  await expect(wearer).toContainText('Ann');
  await expect(ann.getByRole('banner').locator('.kp-crowned')).toBeVisible();
  await expect(bo.getByRole('banner').locator('.kp-crowned')).toHaveCount(0);

  const menu = page.getByText('Party commands');
  const reset = page.getByRole('button', { name: 'Reset scores' });
  const newParty = page.getByRole('button', { name: 'New party' });
  await expect(reset).toBeHidden();
  await expect(newParty).toBeHidden();
  await menu.click();
  await reset.click();
  await page.getByRole('button', { name: 'Yes' }).click();
  await expect(ann.getByRole('banner')).toContainText('0 points');
  await expect(crown).toHaveCount(0);
  // The menu closes again by itself.
  await expect(newParty).toBeHidden();

  await menu.click();
  await newParty.click();
  await page.getByRole('button', { name: 'Yes' }).click();
  await expect(page.getByText('Nobody has joined yet.')).toBeVisible();
  await expect(ann.getByLabel('Your name')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: /^Reference/ }).click();
  await expect(page.getByLabel('Highest')).toHaveValue('7');
  await page.getByRole('button', { name: 'Use the defaults' }).click();
  await expect(page.getByLabel('Highest')).toHaveValue('10');
});

test('without PUBLIC_URL the host is told, and broken games are listed', async ({ page }) => {
  const broken = path.join(work, 'added', 'broken-game');
  mkdirSync(broken, { recursive: true });
  writeFileSync(path.join(broken, 'manifest.json'), '{}');
  await start();
  await page.goto(address('/host'));
  await expect(page.getByText('PUBLIC_URL is not set to a web address')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Games with problems' })).toContainText(
    'broken-game',
  );
  await expect(page.getByRole('button', { name: /^Reference/ })).toBeVisible();
  // The clean display has nothing to press but the sound, which a browser allows only after a tap, and no
  // error list.
  await page.goto(address('/display'));
  await expect(page.getByRole('heading', { name: 'Kingdom Party' })).toBeVisible();
  await expect(page.getByRole('button')).toHaveText(['Play sound on this device']);
  await expect(page.getByText('broken-game')).toBeHidden();
});

/** Adds a game written straight into its packed form. */
function addGame(id: string, rules: string, screens: string) {
  const folder = path.join(work, 'added', id);
  mkdirSync(folder, { recursive: true });
  const manifest = JSON.stringify({
    id,
    version: '1.0.0',
    sdk: '^0.1.0',
    players: { min: 1, max: 8 },
    display: 'none',
    theme: 'tavern',
    summary: 'For a test.',
    minutes: 1,
  });
  writeFileSync(path.join(folder, 'manifest.json'), manifest);
  writeFileSync(
    path.join(folder, 'server.js'),
    `import { defineGame, z } from '@kingdom-party/sdk';
     export default defineGame({ manifest: ${manifest}, config: z.object({}), moves: { next: z.string() },
       setup: () => ({ step: 'round-1' }), reduce: (state) => state, timers: () => [],
       result: () => null, ${rules} });`,
  );
  writeFileSync(
    path.join(folder, 'client.js'),
    `import { jsx } from 'react/jsx-runtime';
     import { useGame } from '@kingdom-party/sdk/client';
     import { PrivateCard, TextEntry } from '@kingdom-party/ui';
     const Screen = () => { ${screens} };
     export default { Player: Screen, Display: Screen };`,
  );
}
async function play(phone: Page, name: RegExp) {
  await phone.getByRole('button', { name }).click();
  await phone.getByRole('button', { name: 'Start' }).click();
}
async function endGame(page: Page) {
  await page.getByRole('button', { name: 'End game' }).click();
  await page.getByRole('button', { name: 'Yes' }).click();
  await expect(page.getByRole('button', { name: /^Reference/ })).toBeVisible();
}

test('a screen that crashes says so and leaves the page working', async ({ browser }) => {
  addGame('bad-screens', 'view: () => ({})', `throw new Error('My screen exploded');`);
  await start();
  const ann = await join(browser, 'Ann');
  await play(ann, /^Bad Screens/);
  await expect(ann.getByRole('alert')).toContainText('My screen exploded');
  await endGame(ann);
});

for (const [name, view] of [
  ['no view', 'null'],
  ['cues that are not a list', `{ cues: { id: 'x', kind: 'effect', name: 'phase' } }`],
  ['a cue that is empty', '{ cues: [null] }'],
]) {
  test(`a game with ${name} can still be ended`, async ({ browser, page }) => {
    addGame('odd-view', `view: () => (${view})`, `return jsx('p', { children: 'Hello' });`);
    await start();
    await page.goto(address('/host'));
    const ann = await join(browser, 'Ann');
    await play(ann, /^Odd View/);
    await expect(ann.getByText('Hello')).toBeVisible();
    await expect(page.getByText('Hello')).toBeVisible();
    await endGame(page);
  });
}

test('secrets hide again and typed text clears when the step changes', async ({ browser }) => {
  addGame(
    'two-rounds',
    `reduce: (state, event) => event.type === 'move' ? { step: 'round-2' } : state,
     view: (state) => ({ secret: 'secret of ' + state.step })`,
    `const { view, send } = useGame();
     return [
       jsx(PrivateCard, { title: 'Your role', children: view.secret }, 'card'),
       jsx(TextEntry, { label: 'Answer', onSubmit: (text) => send('next', text) }, 'entry'),
     ];`,
  );
  await start();
  const ann = await join(browser, 'Ann');
  await play(ann, /^Two Rounds/);
  await ann.getByRole('button', { name: 'Tap to look' }).click();
  await expect(ann.getByText('secret of round-1')).toBeVisible();
  await ann.getByLabel('Answer').fill('forty-two');
  await ann.getByRole('button', { name: 'Send' }).click();
  await expect(ann.getByRole('button', { name: 'Tap to look' })).toBeVisible();
  await expect(ann.getByText('secret of')).toBeHidden();
  await expect(ann.getByLabel('Answer')).toHaveValue('');
});

test('screens that fail to download are fetched again', async ({ browser }) => {
  await start();
  const ann = await join(browser, 'Ann');
  await join(browser, 'Bo');
  let failures = 0;
  await ann.route(/client\.js/, (route) => {
    if (failures > 0) return route.continue();
    failures++;
    return route.abort();
  });
  await play(ann, /^Reference/);
  await expect(ann.getByRole('heading', { name: 'Pick a number' })).toBeVisible();
  expect(failures).toBe(1);
});

test('pages left open reload when the server has newer ones', async ({ browser }) => {
  const webRoot = path.join(work, 'web');
  cpSync(path.join(REPOSITORY, 'packages/web/dist'), webRoot, { recursive: true });
  await start({ webRoot });
  const ann = await join(browser, 'Ann');
  await ann.evaluate(() => Object.assign(globalThis, { old: true }));
  const isOld = () => ann.evaluate(() => 'old' in globalThis);

  const { port } = server;
  await server.kill();
  await start({ port, webRoot });
  await expect(ann.getByText('Reconnecting…')).toBeHidden();
  expect(await isOld()).toBe(true);

  await server.kill();
  appendFileSync(path.join(webRoot, 'platform/ui.js'), '\n// newer');
  await start({ port, webRoot });
  // Asking fails at the moment the page reloads, so ask again.
  await expect.poll(() => isOld().catch(() => null)).toBe(false);
  await expect(ann.getByRole('banner')).toContainText('Ann');
});
