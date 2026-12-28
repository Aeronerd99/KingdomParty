import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { devices, expect, test, type Browser, type Page } from '@playwright/test';
import { TestServer } from '../src/test-server.ts';

let work: string;
let server: TestServer;
const address = (page = '/') => `http://127.0.0.1:${server.port}${page}`;

test.beforeEach(async () => {
  work = mkdtempSync(path.join(tmpdir(), 'kingdom-party-kings-ransom-'));
  server = await TestServer.start({ dataDir: path.join(work, 'data') });
});
test.afterEach(async () => {
  await server.kill();
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

async function gather(browser: Browser): Promise<Page[]> {
  const phones: Page[] = [];
  for (const name of ['Ann', 'Bo', 'Cy', 'Dee']) {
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

test('a question about the table, and then a stake on the last one', async ({ browser }) => {
  test.setTimeout(90_000);
  const phones = await gather(browser);
  const [ann, ...others] = phones as [Page, ...Page[]];
  const host = await browser.newPage();
  await host.goto(address('/host'));
  await host.getByRole('button', { name: /^The King’s Ransom/ }).click();
  await expect(host.getByRole('heading', { name: 'The King’s Ransom' })).toBeVisible();
  await expect(host.getByLabel('Double or nothing')).toBeChecked();
  await expect(host.getByLabel('The Forger')).not.toBeChecked();
  await host.getByLabel('Questions').fill('3');
  await host.getByRole('button', { name: 'Start', exact: true }).click();

  /** The table adds up to 10. Bo's guess of 9 is the closest that is not too high. */
  const upToTheBets = async () => {
    for (const [i, phone] of phones.entries()) {
      await phone.getByLabel('Your own number').fill(['1', '2', '3', '4'][i]!);
      await phone.getByRole('button', { name: 'Send' }).click();
    }
    await expect(host.getByRole('heading', { name: 'What do you all add up to?' })).toBeVisible();
    for (const [i, phone] of phones.entries()) {
      // Only digits get in.
      await phone
        .getByLabel('Your guess at the total')
        .pressSequentially(['5', '9x', '12', '20'][i]!);
      await phone.getByRole('button', { name: 'Send' }).click();
    }
    for (const page of [host, ...phones]) await expect(page.getByText('6 to 1')).toBeVisible();
  };
  await upToTheBets();
  await expect(host.locator('main')).not.toContainText('add up to 10');
  const banner = (phone: Page, guess: string) =>
    phone
      .getByRole('group', { name: 'Banners' })
      .getByRole('button')
      .filter({ has: phone.getByText(guess, { exact: true }) });
  const place = (phone: Page) => phone.getByRole('button', { name: 'Place my bets' }).click();
  // Everyone paid an ante of 2 out of 20.
  await expect(ann.getByText('18 gold', { exact: true })).toBeVisible();
  // Any amount will do, but no more than 10 in all.
  const amount = (guess: string) => ann.getByRole('slider', { name: `Gold on ${guess}` });
  await banner(ann, '9').click();
  await amount('9').fill('7');
  await banner(ann, '12').click();
  await expect(amount('12')).toHaveAttribute('max', '3');
  await place(ann);
  for (const phone of others) await phone.getByRole('button', { name: 'Bet nothing' }).click();
  // Ann wins 21 and loses 2. Bo wrote the winning guess, and gets the pot of 8.
  const gold = (page: Page, name: string) =>
    page.getByRole('list', { name: 'Gold' }).getByRole('listitem').filter({ hasText: name });
  for (const page of [host, ...phones]) {
    await expect(page.getByRole('heading', { name: 'You add up to 10' })).toBeVisible();
    await expect(gold(page, 'Ann')).toContainText('37');
    await expect(gold(page, 'Bo')).toContainText('26');
    await expect(gold(page, 'Cy')).toContainText('18');
  }

  const skip = () => host.getByRole('button', { name: 'Skip the wait' }).click();
  await skip();
  // A fact. Nobody guesses, so there is nothing to bet on.
  await expect(host.getByText('Question 2 of 3')).toBeVisible();
  await skip();
  await expect(host.getByText('Source:')).toBeVisible();
  await skip();

  await upToTheBets();
  // Two more antes leave 33. A bet of 2 leaves 31 to stake.
  await banner(ann, '9').click();
  await ann.getByRole('button', { name: 'All: 31' }).click();
  await ann.getByRole('group', { name: 'Stake on' }).getByRole('button', { name: '9' }).click();
  await place(ann);
  for (const phone of others) await phone.getByRole('button', { name: 'Bet nothing' }).click();
  await expect(gold(host, 'Ann')).toContainText('70');
  await expect(gold(host, 'Ann')).toContainText('stake +31');
  await skip();
  await expect(host.getByRole('heading', { name: 'Ann wins!' })).toBeVisible();
});
