import { expect, test } from '@playwright/test';
import {
  WORLD_BUILDINGS,
  WORLD_FOOTPRINTS,
  WORLD_LANDMARKS,
  WORLD_ROADS,
  areaSpawn,
} from '../../world/AreaLayout';
import { MAP_SIZE, projectWorldPoint } from '../../ui/MapGeometry';

test('shows the complete map, tracks the live player, pans, zooms, and saves discovery', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto('/');
  await page.waitForTimeout(500);
  await page.locator('#newGame').click();
  await expect(page.locator('#mainMenu')).toBeHidden();
  await page.waitForTimeout(300);
  await page.keyboard.press('m');
  const dialog = page.locator('#worldMapDialog');
  const map = page.locator('#worldMapSvg');
  await expect(dialog).toBeVisible();
  await expect(map.locator('[data-map-region]')).toHaveCount(4);
  await expect(map.locator('[data-map-road]')).toHaveCount(WORLD_ROADS.length);
  await expect(map.locator('[data-map-footprint]')).toHaveCount(WORLD_FOOTPRINTS.length);
  await expect(map.locator('[data-map-building]')).toHaveCount(WORLD_BUILDINGS.length);
  await expect(map.locator('[data-map-region-label]')).toHaveCount(4);
  await expect(map.locator('[data-objective-marker]')).toHaveAttribute('visibility', 'visible');
  await expect(page.locator('#mapRegions li')).toHaveCount(4);
  expect(await page.locator('#mapLandmarks li').count()).toBeGreaterThan(0);

  const spawn = projectWorldPoint(areaSpawn('radio-station'));
  const playerMarker = map.locator('[data-player-marker]');
  expect(Number(await playerMarker.getAttribute('cx'))).toBeCloseTo(spawn.x);
  expect(Number(await playerMarker.getAttribute('cy'))).toBeCloseTo(spawn.z);
  const objective = WORLD_LANDMARKS.find((landmark) => landmark.id === 'station-workbench');
  if (!objective) throw new Error('The active find-note objective must map to the station workbench.');
  const target = projectWorldPoint(objective.position);
  expect(Number(await map.locator('[data-objective-marker]').getAttribute('cx'))).toBeCloseTo(target.x);
  expect(Number(await map.locator('[data-objective-marker]').getAttribute('cy'))).toBeCloseTo(target.z);

  const discoveredBeforeSave = await map.locator('[data-map-location]').evaluateAll((markers) =>
    markers.map((marker) => marker.getAttribute('data-map-location')).sort());
  expect(discoveredBeforeSave.length).toBeGreaterThan(0);

  const box = await map.boundingBox();
  if (!box) throw new Error('The map SVG must have a visible layout box.');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -250);
  await expect.poll(async () => Number((await map.getAttribute('viewBox'))?.split(' ')[2]))
    .toBeLessThan(MAP_SIZE.width);
  const zoomedView = await map.getAttribute('viewBox');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 35, box.y + box.height / 2 + 20);
  await page.mouse.up();
  expect(await map.getAttribute('viewBox')).not.toBe(zoomedView);

  await page.locator('#closeWorldMap').click();
  await expect(dialog).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#pauseMenu')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.pointerLockElement === null)).toBe(true);
  await page.locator('#saveGame').click();
  await expect(page.locator('#msg')).toContainText('tersimpan');
  const storedSave = await page.evaluate(() => new Promise<unknown>((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error('Timed out reading saved map state.')), 2000);
    const openRequest = indexedDB.open('the-last-frequency', 1);
    openRequest.onerror = () => {
      window.clearTimeout(timeout);
      reject(openRequest.error);
    };
    openRequest.onsuccess = () => {
      const database = openRequest.result;
      const readRequest = database.transaction('saves', 'readonly').objectStore('saves').get('main');
      readRequest.onerror = () => {
        window.clearTimeout(timeout);
        database.close();
        reject(readRequest.error);
      };
      readRequest.onsuccess = () => {
        window.clearTimeout(timeout);
        database.close();
        resolve(readRequest.result ?? null);
      };
    };
  }));
  expect(storedSave).toEqual(expect.objectContaining({
    worldState: expect.objectContaining({
      'map-area:radio-station': true,
      'map-location:station-workbench': true,
      'map-location:station-safe-room': true,
    }),
  }));
  expect(pageErrors).toEqual([]);
});
