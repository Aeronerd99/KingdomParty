import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { devices, expect, test, type Browser, type Page } from '@playwright/test';
import { TestServer } from '../src/test-server.ts';

let work: string;
let server: TestServer;
const address = (page = '/') => `http://127.0.0.1:${server.port}${page}`;

test.beforeEach(async () => {
  work = mkdtempSync(path.join(tmpdir(), 'kingdom-party-tall-tales-'));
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

async function begin(on: Page, settings: Record<string, number>): Promise<void> {
  await on.getByRole('button', { name: /^Tall Tales/ }).click();
  for (const [label, value] of Object.entries(settings)) {
    await on.getByLabel(label).fill(String(value));
  }
  await on.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(on.getByText('Round 1 of')).toBeVisible();
}

const field = (phone: Page) => phone.getByLabel('Your meaning');
const answers = (phone: Page) => phone.getByRole('group', { name: 'Answers' }).getByRole('button');
async function write(phone: Page, text: string): Promise<void> {
  await field(phone).fill(text);
  await phone.getByRole('button', { name: 'Send' }).click();
}
const choose = (phone: Page, text: string) => answers(phone).filter({ hasText: text }).click();

test('phones alone: a round with an unsent answer, a missing one and a refresh', async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const phones = await gather(browser, 4);
  const [ann, bo, cy, dee] = phones as [Page, Page, Page, Page];
  await begin(ann, { Rounds: 1, 'Seconds to write': 15 });

  await write(ann, 'a zog for soup.');
  await expect(ann.getByText('Sent: A zog for soup')).toBeVisible();
  await write(bo, 'A ZOG FOR HATS');
  await expect(ann.getByText('2 of 4 have written one')).toBeVisible();
  // Cy types but never presses Send, and Dee writes nothing.
  await field(cy).fill('a zog for boats');

  await expect(answers(dee)).toHaveCount(5, { timeout: 20_000 });
  for (const text of ['A zog for soup', 'A zog for hats', 'A zog for boats']) {
    await expect(answers(dee).filter({ hasText: text })).toHaveCount(1);
  }
  // Their own answer is not among the choices, before or after a refresh.
  await expect(cy.getByText('Yours is in the list too: “A zog for boats”')).toBeVisible();
  await expect(answers(cy)).toHaveCount(4);
  await choose(cy, 'A zog for soup');
  await cy.reload();
  await expect(cy.getByText('Yours is in the list too: “A zog for boats”')).toBeVisible();
  await expect(answers(cy).filter({ hasText: 'A zog for soup' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  for (const phone of [ann, bo, dee]) await choose(phone, 'A zog for boats');

  // One reveal at a time, the most convincing fake last.
  const reveal = dee.locator('.kp-reveal');
  await expect(reveal).toContainText('“A zog for soup” is a tall tale!');
  await expect(reveal).toContainText(/Written by.*Ann/);
  await expect(dee.getByText('A zog for boats')).toBeHidden();
  await ann.getByRole('button', { name: 'Skip the wait' }).click();
  await expect(reveal).toContainText('“A zog for boats” is a tall tale!');
  await ann.getByRole('button', { name: 'Skip the wait' }).click();
  await expect(reveal).toContainText('Nobody found it.');
  await ann.getByRole('button', { name: 'Skip the wait' }).click();
  for (const phone of phones) {
    await expect(phone.getByRole('heading', { name: 'Cy wins!' })).toBeVisible();
  }
  await expect(cy.getByRole('banner')).toContainText('5 points');
  await expect(ann.getByRole('banner')).toContainText('3 points');
  await expect(dee.getByRole('banner')).toContainText('2 points');
});

test('with a display: two alike share one answer, and the shared screen names nobody', async ({
  browser,
}) => {
  const phones = await gather(browser, 3);
  const [ann, bo, cy] = phones as [Page, Page, Page];
  const host = await browser.newPage();
  await host.goto(address('/host'));
  await begin(host, { Rounds: 2 });
  await write(ann, 'a zog for soup');
  await write(bo, 'The soup zog!');
  await write(cy, 'a zog for hats');

  const list = host.getByRole('list', { name: 'Answers' });
  await expect(list.getByRole('listitem')).toHaveCount(4);
  await expect(list.getByText('zog for soup', { exact: false })).toHaveCount(1);
  await expect(host.locator('main .kp-character')).toHaveCount(0);
  for (const phone of [ann, bo]) {
    await expect(phone.getByText('Yours is in the list too: “A zog for soup”')).toBeVisible();
    await choose(phone, 'A zog for hats');
  }
  await choose(cy, 'A zog for soup');

  const reveal = host.locator('.kp-reveal');
  await expect(reveal).toContainText('“A zog for soup” is a tall tale!');
  for (const name of ['Ann', 'Bo', 'Cy']) await expect(reveal).toContainText(name);
  const skip = host.getByRole('button', { name: 'Skip the wait' });
  await skip.click();
  await expect(reveal).toContainText('“A zog for hats” is a tall tale!');
  await skip.click();
  await expect(reveal).toContainText('That is the real meaning.');
  await skip.click();
  await expect(host.getByRole('heading', { name: 'After round 1 of 2' })).toBeVisible();
  await skip.click();
  await expect(host.getByText('Round 2 of 2')).toBeVisible();
  // The box is empty again for the new word.
  await expect(field(ann)).toHaveValue('');
});

test('read aloud: screens show numbers, and the chosen device says the answers', async ({
  browser,
}) => {
  const phones = await gather(browser, 3);
  const [ann, bo, cy] = phones as [Page, Page, Page];
  const context = await browser.newContext();
  // Writes down what the page would say, since a test browser has no voice.
  await context.addInitScript(() => {
    const spoken: string[] = [];
    Object.assign(globalThis, { spoken });
    Object.defineProperty(globalThis, 'speechSynthesis', {
      value: { cancel() {}, speak: ({ text }: { text: string }) => spoken.push(text) },
    });
  });
  const host = await context.newPage();
  const spoken = () => host.evaluate(() => (globalThis as unknown as { spoken: string[] }).spoken);
  await host.goto(address('/host'));
  await host.getByRole('button', { name: /^Tall Tales/ }).click();
  await host.getByLabel('Read the answers aloud').check();
  await host.getByRole('button', { name: 'Start', exact: true }).click();
  await host.getByRole('button', { name: 'Read aloud on this device' }).click();
  expect(await spoken()).toEqual([expect.stringMatching(/^The word is/)]);

  await write(ann, 'a zogg for soop');
  await write(bo, 'a zog for hats');
  await write(cy, 'a zog for boats');
  await expect(answers(bo)).toHaveText([/^Answer \d$/, /^Answer \d$/, /^Answer \d$/]);
  for (const page of [host, bo, cy]) await expect(page.getByText(/soop/)).toBeHidden();
  await expect.poll(async () => (await spoken()).length).toBe(6);
  const said = await spoken();
  const soup = said.find((line) => line.includes('zogg for soop'))!.slice(0, 'Answer 1'.length);
  await expect(ann.getByText(`Yours is ${soup}.`)).toBeVisible();
  // For anybody who missed one.
  await host.getByRole('button', { name: 'Say it again' }).click();
  expect((await spoken()).slice(6)).toEqual(said.slice(1));

  for (const phone of [bo, cy]) await choose(phone, soup);
  await answers(ann).first().click();
  const reveal = host.locator('.kp-reveal');
  // Waits for each reveal to change, so that a slow screen is never skipped twice.
  let shown = await reveal.innerText();
  while (!shown.includes('soop')) {
    await host.getByRole('button', { name: 'Skip the wait' }).click();
    await expect(reveal).not.toHaveText(shown, { useInnerText: true });
    shown = await reveal.innerText();
  }
  expect(shown).toContain(`${soup}, “A zogg for soop”, is a tall tale!`);
});
