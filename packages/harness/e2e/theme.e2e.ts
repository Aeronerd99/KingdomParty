import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { devices, expect, test, type Locator } from '@playwright/test';
import { TestServer } from '../src/test-server.ts';

let work: string;
let server: TestServer;
const address = (page = '/') => `http://127.0.0.1:${server.port}${page}`;

test.beforeEach(async () => {
  work = mkdtempSync(path.join(tmpdir(), 'kingdom-party-theme-'));
  server = await TestServer.start({ dataDir: path.join(work, 'data') });
});
test.afterEach(async () => {
  await server.kill();
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const picture = (sprite: Locator) =>
  sprite.evaluate((element) => getComputedStyle(element).backgroundImage);

test('all fifteen characters have their own picture, and one without shows its initial', async ({
  page,
}) => {
  await page.goto(address());
  const sprites = page.getByRole('group', { name: 'Characters' }).locator('.kp-sprite');
  await expect(sprites).toHaveCount(15);
  const pictures = await Promise.all((await sprites.all()).map(picture));
  expect(new Set(pictures).size).toBe(15);
  expect(pictures).not.toContain('none');
  const loaded = await page.evaluate(
    (urls) =>
      Promise.all(
        urls.map(async (url) => {
          const image = new Image();
          image.src = url.slice(5, -2);
          await image.decode();
          return [image.naturalWidth, image.naturalHeight];
        }),
      ),
    pictures,
  );
  expect(loaded).toEqual(pictures.map(() => [448, 64]));

  const first = sprites.first();
  await first.evaluate((element) => element.setAttribute('class', 'kp-sprite kp-sprite-nobody'));
  expect(await picture(first)).toBe('none');
  expect(await first.evaluate((element) => getComputedStyle(element).color)).toBe(
    'rgb(255, 241, 208)',
  );
});

test('everyone stands before the kingdom on the display, by day and by night, and the artists are named', async ({
  browser,
  page,
}) => {
  const phone = await (await browser.newContext(devices['Pixel 7'])).newPage();
  await phone.goto(address());
  await phone.getByRole('button', { name: 'Knight' }).click();
  await phone.getByLabel('Your name').fill('Ann');
  await phone.getByRole('button', { name: 'Join' }).click();
  // A page of its own, because the changed clock stays with it.
  const display = await page.context().newPage();
  await display.clock.install({ time: new Date(2026, 9, 3, 17, 58) });
  await display.goto(address('/display'));
  const scene = display.locator('html');
  await expect(scene).toHaveAttribute('data-scene', 'kingdom-day');
  await expect(display.getByRole('list', { name: 'Party' })).toContainText('Ann');
  await display.clock.runFor('03:00');
  await expect(scene).toHaveAttribute('data-scene', 'kingdom-night');

  await page.goto(address('/host'));
  const icons = page.locator('.game-icon img');
  await expect(icons).toHaveCount(8);
  for (const icon of await icons.all()) {
    await expect
      .poll(() => icon.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .not.toBe(0);
  }
  await page.getByText('Art and sound credits').click();
  await expect(page.locator('.credits')).toContainText('Eliza Wyatt');
  // Those of an installed game, from its own assets.
  await expect(page.locator('.credits')).toContainText('head/heads/wolf/male');
});

test('winter brings its own lobby and falling snow, and is still there after a restart', async ({
  page,
}) => {
  const host = await page.context().newPage();
  await host.goto(address('/host'));
  await page.goto(address('/display'));
  const scene = page.locator('html');
  const snow = page.locator('.snow');
  await expect(scene).toHaveAttribute('data-scene', /^kingdom-(day|night)$/);
  await expect(snow).toHaveCount(0);

  const winter = host.getByRole('checkbox', { name: 'Winter' });
  await winter.click();
  await expect(winter).toBeChecked();
  await expect(scene).toHaveAttribute('data-scene', 'kingdom-winter');
  await expect(snow).toHaveCSS('pointer-events', 'none');
  const drawn = () => snow.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const before = await drawn();
  await expect.poll(drawn).not.toBe(before);

  await server.kill();
  server = await TestServer.start({ dataDir: path.join(work, 'data') });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(address('/display'));
  await expect(scene).toHaveAttribute('data-scene', 'kingdom-winter');
  // Without motion the flakes hang still.
  await expect(snow).toBeAttached();
  const still = await drawn();
  await page.waitForTimeout(300);
  expect(await drawn()).toBe(still);
});

test('whoever joins walks in through the gateway, and the others make room', async ({
  browser,
  page,
}) => {
  const join = async (character: string, name: string) => {
    const phone = await (await browser.newContext(devices['Pixel 7'])).newPage();
    await phone.goto(address());
    await phone.getByRole('button', { name: character }).click();
    await phone.getByLabel('Your name').fill(name);
    await phone.getByRole('button', { name: 'Join' }).click();
    await expect(phone.getByRole('banner')).toBeVisible();
  };
  await join('Knight', 'Ann');
  await page.goto(address('/display'));
  const person = (name: string) =>
    page.getByRole('list', { name: 'Party' }).getByRole('listitem').filter({ hasText: name });
  const walking = page.locator('.kp-walk');
  const spot = async (name: string) => (await person(name).boundingBox())!;
  // Already here, so already in place.
  await expect(person('Ann')).toBeVisible();
  await expect(walking).toHaveCount(0);
  const ann = await spot('Ann');

  await join('Mage', 'Bo');
  await expect(person('Bo').locator('.kp-walk')).toBeVisible();
  const start = await spot('Bo');
  const sheet = await person('Bo')
    .locator('.kp-walk')
    .evaluate(async (element) => {
      const image = new Image();
      image.src = getComputedStyle(element).backgroundImage.slice(5, -2);
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    });
  expect(sheet).toEqual([512, 128]);
  await expect(walking).toHaveCount(0, { timeout: 5000 });
  const end = await spot('Bo');
  expect(start.y).toBeLessThan(end.y);
  expect((await spot('Ann')).x).toBeLessThan(ann.x);
  expect((await spot('Ann')).y).toBe(end.y);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await join('Bard', 'Cy');
  await expect(person('Cy')).toBeVisible();
  await expect(walking).toHaveCount(0);
});

test('effects never catch a tap, and are gone within two seconds', async ({ page }) => {
  await page.goto(address());
  await page.getByRole('button', { name: 'Knight' }).click();
  await page.getByLabel('Your name').fill('Ann');
  await page.getByRole('button', { name: 'Join' }).click();
  const other = await (await page.context().browser()!.newContext()).newPage();
  await other.goto(address());
  await other.getByRole('button', { name: 'Mage' }).click();
  await other.getByLabel('Your name').fill('Bo');
  await other.getByRole('button', { name: 'Join' }).click();

  await page.getByRole('button', { name: /^Reference/ }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const travel = page.locator('.effect').first();
  await expect(travel).toBeAttached();
  await expect(travel).toHaveCSS('pointer-events', 'none');
  await expect(page.locator('.effect')).toHaveCount(0, { timeout: 2500 });
});
