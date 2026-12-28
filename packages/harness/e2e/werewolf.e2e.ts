import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { devices, expect, test, type Browser, type Page } from '@playwright/test';
import { TestServer } from '../src/test-server.ts';

let work: string;
let server: TestServer;
const address = (page = '/') => `http://127.0.0.1:${server.port}${page}`;
const start = async (port = 0) => {
  server = await TestServer.start({ dataDir: path.join(work, 'data'), port });
};

test.beforeEach(async () => {
  work = mkdtempSync(path.join(tmpdir(), 'kingdom-party-werewolf-'));
  await start();
});
test.afterEach(async () => {
  await server.kill();
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const NAMES = ['Ann', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay'];

/** Writes down what a page would say, since a test browser has no voice. */
const recordSpeech = () => {
  const spoken: string[] = [];
  Object.assign(globalThis, { spoken });
  Object.defineProperty(globalThis, 'speechSynthesis', {
    value: { cancel() {}, speak: ({ text }: { text: string }) => spoken.push(text) },
  });
};
const spokenOn = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { spoken: string[] }).spoken);

async function join(browser: Browser, name: string): Promise<Page> {
  const context = await browser.newContext(devices['Pixel 7']);
  await context.addInitScript(recordSpeech);
  const phone = await context.newPage();
  await phone.goto(address());
  await phone.getByRole('group', { name: 'Characters' }).getByRole('button').first().click();
  await phone.getByLabel('Your name').fill(name);
  await phone.getByRole('button', { name: 'Join' }).click();
  await expect(phone.getByRole('banner')).toContainText(name);
  return phone;
}
async function gather(browser: Browser, count: number): Promise<Page[]> {
  const phones: Page[] = [];
  for (const name of NAMES.slice(0, count)) phones.push(await join(browser, name));
  return phones;
}

async function begin(on: Page, narration: string): Promise<void> {
  await on.getByRole('button', { name: /^Werewolf/ }).click();
  await on.getByLabel('Narration').selectOption(narration);
  await on.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(on.getByText('Everyone has a secret role')).toBeVisible();
  await expect(on.getByText('Some night questions are decoys.')).toBeVisible();
}

const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name });
const answer = (page: Page, group: string, name: string) =>
  page.getByRole('group', { name: group }).getByRole('button', { name }).click();

/** Who holds which role, read from each phone's own card. */
async function readRoles(phones: Page[]): Promise<Map<string, Page[]>> {
  const roles = new Map<string, Page[]>();
  for (const phone of phones) {
    await phone.getByRole('button', { name: 'Tap to look' }).click();
    const role = await phone.locator('.kp-card strong').innerText();
    roles.set(role, [...(roles.get(role) ?? []), phone]);
  }
  return roles;
}
const nameOf = (phones: Page[], phone: Page) => NAMES[phones.indexOf(phone)]!;

/** One night in which the wolves take "victim", if there is one, and nobody helps. */
async function playNight(phones: Page[], wolves: Page[], victim: string | null) {
  for (const phone of phones) await expect(heading(phone, 'Choose a player')).toBeVisible();
  const other = (phone: Page) => NAMES.find((name) => name !== nameOf(phones, phone))!;
  for (const phone of phones) {
    const target = wolves.includes(phone) && victim ? victim : other(phone);
    await answer(phone, 'Players', target);
  }
  for (const phone of phones) await expect(heading(phone, 'One more question')).toBeVisible();
  for (const phone of phones) await answer(phone, 'Other answers', 'Nobody');
}

test('phones alone: a whole game, through a refresh, a restart and a sleeping phone', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const phones = await gather(browser, 5);
  const lead = phones[0]!;
  await begin(lead, 'Lead reads aloud');
  const roles = await readRoles(phones);
  const wolf = roles.get('Werewolf')![0]!;
  const villagers = roles.get('Villager')!;
  const doctor = roles.get('Doctor')![0]!;

  // The lead reads; the others see the same line without the extra ideas.
  await expect(lead.getByText('Read this aloud:')).toBeVisible();
  await expect(phones[1]!.getByText('Read this aloud:')).toBeHidden();
  await expect(phones[1]!.locator('.kp-narration')).toHaveText(
    await lead.locator('.kp-narration').first().innerText(),
  );
  await expect(lead.getByRole('button', { name: 'Read aloud on this device' })).toBeHidden();
  await lead.getByRole('button', { name: 'Skip the wait' }).click();

  // Night 1. A picked name survives a refresh and a server restart.
  const victim = nameOf(phones, villagers[0]!);
  await answer(wolf, 'Players', victim);
  const chosen = wolf.getByRole('button', { name: new RegExp(victim) });
  await expect(chosen).toHaveAttribute('aria-pressed', 'true');
  const scene = lead.locator('html');
  await expect(scene).toHaveAttribute('data-scene', 'night-village');
  await wolf.reload();
  await expect(chosen).toHaveAttribute('aria-pressed', 'true');
  const { port } = server;
  await server.kill();
  await expect(wolf.getByText('Reconnecting…')).toBeVisible();
  await start(port);
  await expect(wolf.getByText('(paused)')).toBeVisible();
  await expect(chosen).toHaveAttribute('aria-pressed', 'true');

  // A locked phone stops completely. The server gives up on it after 15 seconds.
  const sleeper = villagers[1]!;
  const chrome = await sleeper.context().newCDPSession(sleeper);
  await chrome.send('Debugger.enable');
  await chrome.send('Debugger.pause');
  await lead.waitForTimeout(16_000);
  const party = await browser.newPage();
  await party.goto(address('/host'));
  await expect(party.getByRole('list', { name: 'Party' }).getByText('Away ·')).toBeVisible();
  await chrome.send('Debugger.resume');
  await chrome.detach();
  await expect(party.getByRole('list', { name: 'Party' }).getByText('Away ·')).toBeHidden();
  await expect(heading(sleeper, 'Choose a player')).toBeVisible();
  await lead.getByRole('button', { name: 'Resume' }).click();

  // The Doctor protects somebody else, so the victim is gone at dawn.
  const awake = nameOf(phones, villagers[1]!);
  for (const phone of phones.filter((each) => each !== wolf)) {
    await answer(phone, 'Players', phone === villagers[1] ? victim : awake);
  }
  await expect(heading(wolf, 'One more question')).toBeVisible();
  for (const phone of phones) await answer(phone, 'Other answers', 'Nobody');
  await expect(heading(doctor, 'Dawn of day 1')).toBeVisible();
  await expect(doctor.getByText('taken in the night, Villager')).toBeVisible();
  await expect(scene).toHaveAttribute('data-scene', 'day-village');
  await expect(heading(villagers[0]!, 'You are out')).toBeVisible();
  await expect(villagers[0]!.getByRole('region', { name: 'Who everyone is' })).toContainText(
    'Werewolf',
  );
  await lead.getByRole('button', { name: 'Skip the wait' }).click();
  await expect(heading(doctor, /^Day 1/)).toBeVisible();
  await lead.getByRole('button', { name: 'Skip the wait' }).click();

  // Everyone left votes for the wolf, who votes for nobody.
  for (const phone of phones.filter((each) => each !== villagers[0])) {
    await expect(heading(phone, 'Who should leave the village?')).toBeVisible();
    if (phone === wolf) await answer(phone, 'Skip', 'Nobody');
    else await answer(phone, 'Vote', nameOf(phones, wolf));
  }
  await expect(doctor.getByRole('region', { name: 'Votes' }).getByRole('listitem')).toHaveCount(4);
  await lead.getByRole('button', { name: 'Skip the wait' }).click();
  for (const phone of phones) await expect(heading(phone, 'The village wins!')).toBeVisible();
  await expect(doctor.getByRole('region', { name: 'What happened' })).toContainText('suspected');
  await expect(villagers[0]!.getByRole('banner')).toContainText('5 points');
  await expect(doctor.getByRole('banner')).toContainText('6 points');
  await expect(wolf.getByRole('banner')).toContainText('1 point');
  await lead.getByRole('button', { name: 'Back to the lobby' }).click();
  await expect(scene).toHaveAttribute('data-scene', /^kingdom-/);
});

test('with a display: the app voice speaks on the one device chosen', async ({ browser }) => {
  test.setTimeout(60_000);
  const phones = await gather(browser, 6);
  const context = await browser.newContext();
  await context.addInitScript(recordSpeech);
  const host = await context.newPage();
  await host.goto(address('/host'));
  await begin(host, 'App voice');
  const line = () => host.locator('.kp-narration').innerText();
  const turnOn = host.getByRole('button', { name: 'Read aloud on this device' });

  // Offered on the shared screen and the lead's phone only, and silent until it is tapped.
  await expect(phones[0]!.getByRole('button', { name: 'Read aloud on this device' })).toBeVisible();
  await expect(phones[1]!.getByRole('button', { name: 'Read aloud on this device' })).toBeHidden();
  expect(await spokenOn(host)).toEqual([]);
  const lines = [await line()];
  await turnOn.click();
  expect(await spokenOn(host)).toEqual(lines);

  const roles = await readRoles(phones);
  await host.getByRole('button', { name: 'Skip the wait' }).click();
  // Six players have no kill on the first night.
  await expect(host.getByText('The werewolves take nobody tonight.')).toBeVisible();
  lines.push(await line());
  await answer(phones[1]!, 'Players', NAMES[0]!);
  expect(await spokenOn(host)).toEqual(lines);
  expect(await spokenOn(phones[0]!)).toEqual([]);

  // After a refresh the browser needs a new tap, and the page says so.
  await host.reload();
  const back = host.getByRole('button', { name: 'Turn the voice back on' });
  await back.click();
  expect(await spokenOn(host)).toEqual([lines[1]]);
  await host.getByRole('button', { name: 'Stop the voice' }).click();
  await expect(turnOn).toBeVisible();

  const wolves = roles.get('Werewolf')!;
  await playNight(phones, wolves, null);
  await expect(host.getByText('Everyone is safe.')).toBeVisible();
  expect(await spokenOn(host)).toEqual([lines[1]]);

  // Wolves know each other, and nobody's screen names a role without a tap.
  await expect(wolves[0]!.getByText('Your pack:')).toBeHidden();
  await wolves[0]!.getByRole('button', { name: 'Tap to look' }).click();
  await expect(wolves[0]!.getByText(`Your pack: ${nameOf(phones, wolves[1]!)}`)).toBeVisible();
});

test('night screens look the same for every role', async ({ browser }) => {
  const phones = await gather(browser, 6);
  await begin(phones[0]!, 'Silent text');
  await phones[0]!.getByRole('button', { name: 'Skip the wait' }).click();
  // The lead's phone has the game controls as well.
  const others = phones.slice(1);
  const layoutOf = async (page: Page) => {
    const parts = page.locator('main').locator('h2, h3, button, .kp-prompt p, [role=timer]');
    const boxes = [];
    for (const part of await parts.all()) {
      const box = (await part.boundingBox())!;
      const disabled = await part.isDisabled();
      boxes.push({ ...box, disabled });
    }
    return boxes;
  };
  for (const title of ['Choose a player', 'One more question']) {
    for (const phone of phones) await expect(heading(phone, title)).toBeVisible();
    // Past the opening fade, and the moment in which buttons do not work yet.
    for (const phone of phones) {
      await expect(
        phone.getByRole('group', { name: 'Players' }).getByRole('button').first(),
      ).toBeEnabled();
    }
    const layouts = await Promise.all(others.map(layoutOf));
    for (const layout of layouts) expect(layout).toEqual(layouts[0]);
    if (title === 'Choose a player') {
      for (const phone of phones) {
        const mine = nameOf(phones, phone);
        await answer(
          phone,
          'Players',
          NAMES.find((name) => name !== mine)!,
        );
      }
    }
  }
});
