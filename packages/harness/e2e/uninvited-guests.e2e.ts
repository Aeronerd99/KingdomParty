import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { devices, expect, test, type Browser, type Page } from '@playwright/test';
import { TestServer } from '../src/test-server.ts';

let work: string;
let server: TestServer;
const address = (page = '/') => `http://127.0.0.1:${server.port}${page}`;

test.beforeEach(async () => {
  work = mkdtempSync(path.join(tmpdir(), 'kingdom-party-uninvited-guests-'));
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

test('a round: invitations, a feast, a vote, and a last guess', async ({ browser }) => {
  test.setTimeout(90_000);
  const phones = await gather(browser);
  const host = await browser.newPage();
  await host.goto(address('/host'));
  await host.getByRole('button', { name: /^Uninvited Guests/ }).click();
  await host.getByLabel('Rounds').fill('1');
  await host.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(host.getByRole('heading', { name: 'Read your invitation' })).toBeVisible();

  let intruder = -1;
  let place = '';
  for (const [i, phone] of phones.entries()) {
    // Nothing shows until it is tapped.
    await expect(phone.getByText('The feast is here')).toHaveCount(0);
    await phone.getByRole('button', { name: 'Tap to look' }).click();
    const text = await phone.locator('main').innerText();
    if (text.includes('You were not invited!')) intruder = i;
    else place = /The feast is here: (.+)/.exec(text)![1]!.trim();
    await phone.getByRole('button', { name: 'I am ready' }).click();
  }
  expect(intruder).toBeGreaterThanOrEqual(0);

  await expect(host.getByRole('heading', { name: 'Question each other' })).toBeVisible();
  const [ann] = phones as [Page];
  const ideas = ann.getByRole('region', { name: 'You could ask' }).getByRole('listitem');
  const before = await ideas.allInnerTexts();
  await ann.getByRole('button', { name: 'Other ideas' }).click();
  await expect(ideas.first()).not.toHaveText(before[0]!);
  await ann.reload();
  await expect(ideas).toHaveCount(3);
  for (const phone of phones.slice(0, 3)) {
    await phone.getByRole('button', { name: 'I am ready to vote' }).click();
  }

  await expect(host.getByRole('heading', { name: 'Who does not belong here?' })).toBeVisible();
  for (const [i, phone] of phones.entries()) {
    // The first round is certain to have an intruder.
    await expect(phone.getByRole('button', { name: 'Everyone belongs here' })).toHaveCount(0);
    const target = i === intruder ? (i + 1) % 4 : intruder;
    await phone.locator('main').getByRole('button', { name: NAMES[target]! }).click();
  }

  await expect(host.getByRole('heading', { name: 'Caught!' })).toBeVisible();
  const caught = phones[intruder]!;
  await caught
    .getByRole('group', { name: 'Places' })
    .getByRole('button', { name: place, exact: true })
    .click();
  await caught.getByRole('button', { name: `Say “${place}”` }).click();
  for (const page of [host, ...phones]) {
    const reveal = page.locator('.kp-reveal');
    await expect(reveal).toContainText(place.replace(/^The /, ''));
    await expect(reveal).toContainText('The Intruder.');
    await expect(reveal.getByRole('listitem').filter({ hasText: NAMES[intruder]! })).toContainText([
      '+2',
    ]);
  }
  await host.getByRole('button', { name: 'Skip the wait' }).click();
  await expect(host.locator('.kp-reveal')).toContainText('win!');
});
