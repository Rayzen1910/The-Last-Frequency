import { expect, test } from '@playwright/test';

test('loads the main menu and opens accessibility settings without runtime errors', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'THE LAST FREQUENCY' })).toBeVisible();
  await expect(page.locator('#continueGame')).toBeDisabled();
  await page.locator('#openSettings').click();
  await expect(page.locator('#settings')).toHaveAttribute('open', '');
  await expect(page.locator('#subtitleSize')).toBeVisible();
  await page.locator('#reduceMotion').check();
  const preferences = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('the-last-frequency-settings-v1') ?? '{}') as Record<string, unknown>);
  expect(preferences.reduceMotion).toBe(true);
  expect(pageErrors).toEqual([]);
});
