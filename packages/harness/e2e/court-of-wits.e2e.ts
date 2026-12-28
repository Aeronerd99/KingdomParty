import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { devices, expect, test, type Browser, type Page } from '@playwright/test';
import { TestServer } from '../src/test-server.ts';

let work: string;
let server: TestServer;
const address = (page = '/') => `http://127.0.0.1:${server.port}${page}`;

test.beforeEach(async () => {
  work = mkdtempSync(path.join(tmpdir(), 'kingdom-party-court-of-wits-'));
  server = await TestServer.start({ dataDir: path.join(work, 'data') });
});
test.afterEach(async () => {
  await server.kill();
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const NAMES = ['Ann', 'Bo', 'Cy', 'Dee'];

async function gather(browser: Browser): Promise<Page[]> {
  const phones: Page[] = [];
  for (const name of NAMES) {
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

async function begin(on: Page, settings: Record<string, number>): Promise<void> {
  await on.getByRole('button', { name: /^Court of Wits/ }).click();
  for (const [label, value] of Object.entries(settings)) {
    await on.getByLabel(label).fill(String(value));
  }
  await on.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(on.getByRole('heading', { name: 'Answer in character' })).toBeVisible();
}

const box = (phone: Page, slot: number) =>
  phone.getByRole('region', { name: `Prompt ${slot + 1}` });
/** Sends both answers, and returns the role behind each. */
async function write(phone: Page, name: string): Promise<Map<string, string>> {
  const roles = new Map<string, string>();
  for (const slot of [0, 1]) {
    const text = `${name} zog ${slot + 1}`;
    roles.set(text, await box(phone, slot).locator('strong').first().innerText());
    await box(phone, slot).getByRole('textbox').fill(text);
    await box(phone, slot).getByRole('button', { name: 'Send' }).click();
  }
  return roles;
}
const better = (phone: Page) =>
  phone.getByRole('group', { name: 'Better answer' }).getByRole('button');
const roleFor = (phone: Page, side: number) =>
  phone.getByRole('group', { name: `Role for answer ${side + 1}` });

test('a whole duel: a refused answer, a refresh, judging and the reveal', async ({ browser }) => {
  test.setTimeout(60_000);
  const phones = await gather(browser);
  const host = await browser.newPage();
  await host.goto(address('/host'));
  await begin(host, { Rounds: 1 });

  const [ann] = phones as [Page];
  const role = await box(ann, 0).locator('strong').first().innerText();
  await box(ann, 0).getByRole('textbox').fill(`Ask the ${role}!`);
  await box(ann, 0).getByRole('button', { name: 'Send' }).click();
  await expect(box(ann, 0).getByRole('alert')).toContainText('Not sent');

  const roles = new Map<string, string>();
  for (const [i, phone] of phones.entries()) {
    for (const [text, name] of await write(phone, NAMES[i]!)) roles.set(text, name);
  }

  const answers = host.getByRole('list', { name: 'Answers' }).getByRole('listitem');
  await expect(answers).toHaveCount(2);
  // Names appear nowhere but in the answers this test wrote.
  await expect(host.locator('main .kp-choices .kp-character')).toHaveCount(0);
  const texts = (await answers.allInnerTexts()).map((text) => text.replace(/[“”]/g, '').trim());
  const authors = texts.map((text) => text.split(' ')[0]!);
  const judges = phones.filter((_, i) => !authors.includes(NAMES[i]!));
  expect(judges).toHaveLength(2);
  await expect(phones[NAMES.indexOf(authors[0]!)]!.getByText('This is your duel')).toBeVisible();

  const [first, second] = judges as [Page, Page];
  await better(first).first().click();
  await expect(better(first).first()).toHaveAttribute('aria-pressed', 'true');
  await first.reload();
  await expect(better(first).first()).toHaveAttribute('aria-pressed', 'true');
  for (const side of [0, 1]) {
    await roleFor(first, side)
      .getByRole('button', { name: roles.get(texts[side]!)! })
      .click();
  }
  await expect(host.getByText('1 of 2 have judged')).toBeVisible();
  // The second likes the same answer, but mixes the two roles up.
  await better(second).first().click();
  for (const side of [0, 1]) {
    const wrong = roles.get(texts[1 - side]!)!;
    await roleFor(second, side).getByRole('button', { name: wrong }).click();
  }

  for (const page of [host, ...phones]) {
    const reveal = page.locator('.kp-reveal');
    await expect(reveal).toContainText(`The ${roles.get(texts[0]!)!} wins the duel!`);
    await expect(reveal.getByRole('listitem').first()).toContainText('+4 points');
    await expect(reveal.getByRole('listitem').last()).toContainText('+0 points');
  }
});

test('phones alone: an unsent answer counts, and a game plays to its end', async ({ browser }) => {
  test.setTimeout(90_000);
  const phones = await gather(browser);
  const [ann, bo] = phones as [Page, Page];
  await begin(ann, { Rounds: 1, 'Seconds to write both answers': 15 });
  // Bo types but never presses Send, and the others write nothing.
  await box(bo, 0).getByRole('textbox').fill('a zog unsent');
  await expect(ann.getByRole('heading', { name: 'Answer in character' })).toBeHidden({
    timeout: 20_000,
  });
  await expect(ann.getByText('a zog unsent').first()).toBeVisible();
  await expect(bo.getByText('This is your duel')).toBeVisible();
  const skip = ann.getByRole('button', { name: 'Skip the wait' });
  await skip.click();
  await expect(ann.locator('.kp-reveal')).toContainText('stood alone');
  await skip.click();
  for (const phone of phones) {
    await expect(phone.getByRole('heading', { name: 'Nobody scored' })).toBeVisible();
  }
});
