/// <reference lib="dom" />
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { devices, expect, test, type Browser, type Page } from '@playwright/test';
import { TestServer } from '../src/test-server.ts';

let work: string;
let server: TestServer;
const address = (page = '/') => `http://127.0.0.1:${server.port}${page}`;

test.beforeEach(async () => {
  work = mkdtempSync(path.join(tmpdir(), 'kingdom-party-potion-panic-'));
  server = await TestServer.start({ dataDir: path.join(work, 'data') });
});
test.afterEach(async () => {
  await server.kill();
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const NAMES = ['Ann', 'Bo', 'Cy', 'Dee'];

async function gather(browser: Browser, count: number): Promise<Page[]> {
  const phones: Page[] = [];
  for (const name of NAMES.slice(0, count)) {
    const context = await browser.newContext(devices['Pixel 7']);
    const phone = await context.newPage();
    await phone.goto(address());
    await phone.getByRole('group', { name: 'Characters' }).getByRole('button').first().click();
    await phone.getByLabel('Your name').fill(name);
    await phone.getByRole('button', { name: 'Join' }).click();
    await expect(phone.getByRole('banner')).toContainText(name);
    phones.push(phone);
  }
  return phones;
}

async function begin(on: Page, settings: { pace: string; potions: number }): Promise<void> {
  await on.getByRole('button', { name: /^Potion Panic/ }).click();
  await on.getByLabel('Pace').selectOption(settings.pace);
  await on.getByLabel('Potions to brew').fill(String(settings.potions));
  await on.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(on.getByRole('heading', { name: /^Potion 1 of/ })).toBeVisible();
}

const shelf = (phone: Page) => phone.getByRole('region', { name: 'Your shelf' });
const order = (phone: Page) =>
  phone.getByRole('region', { name: 'Your order' }).getByRole('heading');

const news = (page: Page) => page.getByRole('region', { name: 'The cauldron' }).getByRole('status');

/** The button that does what an order says, if it is on this phone. */
function buttonFor(phone: Page, text: string) {
  const dial = /^Set the (.+) to (\d)$/.exec(text);
  const press = shelf(phone).getByRole('button', { name: text, exact: true });
  if (dial) {
    const group = shelf(phone).getByRole('group', { name: dial[1]!, exact: true });
    return group.getByRole('button', { name: dial[2]!, exact: true });
  }
  const turn = /^(.+) the (.+)$/.exec(text);
  if (!turn) return press;
  const group = shelf(phone).getByRole('group', { name: turn[2]!, exact: true });
  return press.or(group.getByRole('button', { name: turn[1]!, exact: true }));
}

/** Somebody does what this phone's order says. Returns the order. */
async function obey(phones: Page[], holder: Page): Promise<string> {
  const { text, button } = await find(phones, holder);
  await button.click();
  return text;
}
async function find(phones: Page[], holder: Page) {
  const text = (await order(holder).textContent())!;
  for (const phone of phones) {
    const button = buttonFor(phone, text);
    if ((await button.count()) > 0) return { text, button };
  }
  throw new Error(`Nobody has “${text}”`);
}

test('phones alone: shouting brews a potion, through a refresh, to the end', async ({
  browser,
}) => {
  const phones = await gather(browser, 3);
  const [ann, bo] = phones as [Page, Page, Page];
  await begin(ann, { pace: 'Relaxed', potions: 1 });
  await expect(shelf(bo).getByRole('button').first()).toBeDisabled();
  await ann.getByRole('button', { name: 'Skip the wait' }).click();
  await expect(shelf(bo).getByRole('button').first()).toBeEnabled();

  const first = await obey(phones, bo);
  for (const phone of phones) {
    await expect(news(phone)).toContainText(`✓ ${first}`);
    await expect(phone.getByLabel('Brewed')).toHaveAttribute('value', '1');
  }
  const waiting = (await order(bo).textContent())!;
  await bo.reload();
  await expect(order(bo)).toHaveText(waiting);

  for (let done = 2; done <= 18; done++) {
    await obey(phones, phones[done % 3]!);
    if (done === 18) break;
    for (const phone of phones) {
      await expect(phone.getByLabel('Brewed')).toHaveAttribute('value', String(done));
    }
  }
  for (const phone of phones) {
    await expect(phone.getByRole('heading', { name: 'Master brewers!' })).toBeVisible();
    await expect(phone.getByRole('banner')).toContainText('5 points');
  }
});

test('with a display: it shows no orders, and nobody acting boils the cauldron over', async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const phones = await gather(browser, 4);
  const host = await browser.newPage();
  await host.goto(address('/host'));
  await begin(host, { pace: 'Frantic', potions: 8 });
  await host.getByRole('button', { name: 'Skip the wait' }).click();
  for (const phone of phones) {
    const text = (await order(phone).textContent())!;
    await expect(host.getByText(text)).toHaveCount(0);
  }
  await expect(news(host)).toContainText('Too late', { timeout: 15_000 });
  await expect(host.getByText('It boiled over!')).toBeVisible({ timeout: 20_000 });
  await expect(phones[3]!.getByText('2 cauldrons left')).toBeVisible();
});

test('fast input: a tap shows on the display in under 150 ms, and the same everywhere', async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const phones = await gather(browser, 4);
  const host = await browser.newPage();
  await host.goto(address('/host'));
  await begin(host, { pace: 'Relaxed', potions: 1 });
  await host.getByRole('button', { name: 'Skip the wait' }).click();
  await expect(order(phones[0]!)).toBeVisible();

  // One computer runs every page, so their clocks agree.
  for (const phone of phones) {
    await phone.evaluate(() => {
      document.addEventListener('pointerup', () => {
        Object.assign(globalThis, { tappedAt: performance.timeOrigin + performance.now() });
      });
    });
  }
  await host.evaluate(() => {
    const seen: Record<string, number> = {};
    Object.assign(globalThis, { seen });
    new MutationObserver(() => {
      const value = document.querySelector('progress')?.getAttribute('value');
      // Once it has been painted.
      requestAnimationFrame(() => {
        if (value != null) seen[value] ??= performance.timeOrigin + performance.now();
      });
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });

  const times: number[] = [];
  for (let done = 1; done < 20; done++) {
    await obey(phones, phones[done % 4]!);
    await expect(host.getByLabel('Brewed')).toHaveAttribute('value', String(done));
    const shown = await news(host).textContent();
    for (const phone of phones) await expect(news(phone)).toHaveText(shown!);
    const seen = await host.evaluate(
      (value) => (globalThis as unknown as { seen: Record<string, number> }).seen[value]!,
      String(done),
    );
    const taps = await Promise.all(
      phones.map((phone) =>
        phone.evaluate(() => (globalThis as unknown as { tappedAt?: number }).tappedAt ?? 0),
      ),
    );
    times.push(seen - Math.max(...taps));
  }
  // All at the same moment: the server puts them in order, and everyone sees the same one last.
  const wanted = await Promise.all(phones.map((phone) => find(phones, phone)));
  // Not click(): a page has one mouse, and two of these buttons may be on the same phone.
  await Promise.all(
    wanted.map(({ button }) => button.evaluate((element) => (element as HTMLElement).click())),
  );
  await expect(host.getByLabel('Brewed')).toHaveAttribute('value', '23');
  const latest = await news(host).textContent();
  for (const phone of phones) {
    await expect(phone.getByLabel('Brewed')).toHaveAttribute('value', '23');
    await expect(news(phone)).toHaveText(latest!);
  }

  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)]!;
  console.log(
    `Tap to display: median ${median.toFixed(0)} ms, slowest ${times.at(-1)!.toFixed(0)} ms`,
  );
  expect(median).toBeLessThan(150);
});
