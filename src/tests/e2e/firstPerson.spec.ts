import { expect, test } from '@playwright/test';
import { areaSpawn } from '../../world/AreaLayout';
import { projectWorldPoint } from '../../ui/MapGeometry';

test('enters first person, applies camera settings, and maps live movement', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto('/');
  await page.waitForTimeout(500);
  await page.locator('#openSettings').click();
  await expect(page.locator('#mouseSensitivity')).toBeVisible();
  await expect(page.locator('#fieldOfView')).toHaveValue('75');
  await page.locator('#mouseSensitivity').evaluate((input: HTMLInputElement) => {
    input.value = '0.0035';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.locator('#fieldOfView').evaluate((input: HTMLInputElement) => {
    input.value = '82';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const settings = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('the-last-frequency-settings-v1') ?? '{}') as Record<string, unknown>);
  expect(settings.mouseSensitivity).toBeCloseTo(0.0035);
  expect(settings.fieldOfView).toBe(82);

  await page.locator('#settingsBack').click();
  await page.locator('#newGame').click();
  await expect(page.locator('#mainMenu')).toBeHidden();
  await expect(page.locator('#reticle')).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-playing', 'true');
  await expect.poll(() => page.evaluate(() =>
    document.pointerLockElement === document.querySelector('canvas'))).toBe(true);

  await page.keyboard.down('w');
  await page.waitForTimeout(700);
  await page.keyboard.up('w');
  await page.keyboard.press('m');
  const map = page.locator('#worldMapSvg');
  await expect(page.locator('#worldMapDialog')).toBeVisible();
  const playerMarker = map.locator('[data-player-marker]');
  const spawn = projectWorldPoint(areaSpawn('radio-station'));
  const movedX = Number(await playerMarker.getAttribute('cx'));
  const movedZ = Number(await playerMarker.getAttribute('cy'));
  expect(Math.hypot(movedX - spawn.x, movedZ - spawn.z)).toBeGreaterThan(0.1);
  expect(pageErrors).toEqual([]);
});
