import { expect, test } from '@playwright/test';
import {
  WORLD_FOOTPRINTS,
  WORLD_LANDMARKS,
  areaSpawn,
} from '../../world/AreaLayout';
import { MAP_ROADS, MAP_STRUCTURES } from '../../world/MapDetail';
import { MAP_SIZE, projectWorldPoint } from '../../ui/MapGeometry';

const FOOTPRINT_KINDS = new Set(['room', 'restricted-room', 'corridor', 'fence', 'gate']);
const LEGACY_FOOTPRINT_IDS = new Set(WORLD_FOOTPRINTS.map((footprint) => footprint.id));

const EXPECTED_FOOTPRINT_COUNT = MAP_STRUCTURES.filter(
  (structure) => LEGACY_FOOTPRINT_IDS.has(structure.id) || FOOTPRINT_KINDS.has(structure.kind),
).length;
const EXPECTED_BUILDING_COUNT = MAP_STRUCTURES.length - EXPECTED_FOOTPRINT_COUNT;

async function openMap(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/');
  await page.waitForTimeout(500);
  await page.locator('#newGame').click();
  await expect(page.locator('#mainMenu')).toBeHidden();
  await page.waitForTimeout(300);
  await page.keyboard.press('m');
  await expect(page.locator('#worldMapDialog')).toBeVisible();
}

test('shows the complete map, tracks the live player, pans, zooms, and saves discovery', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await openMap(page);
  const dialog = page.locator('#worldMapDialog');
  const map = page.locator('#worldMapSvg');
  await expect(map.locator('[data-map-region]')).toHaveCount(4);
  await expect(map.locator('[data-map-road]')).toHaveCount(MAP_ROADS.length);
  await expect(map.locator('[data-map-footprint]')).toHaveCount(EXPECTED_FOOTPRINT_COUNT);
  await expect(map.locator('[data-map-building]')).toHaveCount(EXPECTED_BUILDING_COUNT);
  // Every structure from MAP_STRUCTURES renders exactly once across the two layers.
  expect(EXPECTED_FOOTPRINT_COUNT + EXPECTED_BUILDING_COUNT).toBe(MAP_STRUCTURES.length);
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

test('fits the map dialog at desktop viewports without clipping and zooms through every tier', async ({ page }) => {
  test.setTimeout(180_000);
  const viewports = [
    { width: 1280, height: 720 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ] as const;

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await openMap(page);
    const dialog = page.locator('#worldMapDialog');
    const map = page.locator('#worldMapSvg');

    // No clipped dialog content and no horizontal overflow in the right-hand panel.
    const metrics = await dialog.evaluate((element) => {
      const aside = element.querySelector('aside');
      const svg = element.querySelector('#worldMapSvg');
      const dialogRect = element.getBoundingClientRect();
      const svgRect = svg?.getBoundingClientRect() ?? null;
      return {
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
        asideScrollWidth: aside?.scrollWidth ?? 0,
        asideClientWidth: aside?.clientWidth ?? 0,
        dialog: { left: dialogRect.left, top: dialogRect.top, right: dialogRect.right, bottom: dialogRect.bottom },
        svg: svgRect
          ? { left: svgRect.left, top: svgRect.top, right: svgRect.right, bottom: svgRect.bottom, width: svgRect.width, height: svgRect.height }
          : null,
      };
    });
    expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.clientHeight + 1);
    expect(metrics.asideScrollWidth).toBeLessThanOrEqual(metrics.asideClientWidth + 1);
    expect(metrics.svg).not.toBeNull();
    const svgRect = metrics.svg!;
    expect(svgRect.width).toBeGreaterThan(0);
    expect(svgRect.height).toBeGreaterThan(0);
    expect(svgRect.left).toBeGreaterThanOrEqual(metrics.dialog.left - 1);
    expect(svgRect.top).toBeGreaterThanOrEqual(metrics.dialog.top - 1);
    expect(svgRect.right).toBeLessThanOrEqual(metrics.dialog.right + 1);
    expect(svgRect.bottom).toBeLessThanOrEqual(metrics.dialog.bottom + 1);

    // Every discovered location marker sits inside the SVG viewport rect.
    const locationRects = await map.locator('[data-map-location]').evaluateAll((markers) => {
      const svg = document.querySelector('#worldMapSvg');
      const viewport = svg?.getBoundingClientRect();
      if (!viewport) return null;
      return {
        viewport: {
          left: viewport.left,
          top: viewport.top,
          right: viewport.right,
          bottom: viewport.bottom,
        },
        markers: markers.map((marker) => {
          const rect = marker.getBoundingClientRect();
          return { id: marker.getAttribute('data-map-location'), left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
        }),
      };
    });
    expect(locationRects).not.toBeNull();
    expect(locationRects!.markers.length).toBeGreaterThan(0);
    for (const marker of locationRects!.markers) {
      expect(marker.left, `${marker.id} left`).toBeGreaterThanOrEqual(locationRects!.viewport.left - 1);
      expect(marker.right, `${marker.id} right`).toBeLessThanOrEqual(locationRects!.viewport.right + 1);
      expect(marker.top, `${marker.id} top`).toBeGreaterThanOrEqual(locationRects!.viewport.top - 1);
      expect(marker.bottom, `${marker.id} bottom`).toBeLessThanOrEqual(locationRects!.viewport.bottom + 1);
    }

    await expect(map).toHaveAttribute('data-map-zoom-tier', 'far');
    await page.screenshot({ path: `test-results/map/map-${viewport.width}x${viewport.height}.png` });

    // Repeated wheel zooms must pass through far -> mid -> near.
    const tiers = new Set<string>();
    tiers.add((await map.getAttribute('data-map-zoom-tier')) ?? '');
    const box = await map.boundingBox();
    if (!box) throw new Error('The map SVG must have a visible layout box.');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let step = 0; step < 20; step += 1) {
      await page.mouse.wheel(0, -250);
      await page.waitForTimeout(25);
      tiers.add((await map.getAttribute('data-map-zoom-tier')) ?? '');
      if (tiers.has('near')) break;
    }
    expect(tiers.has('far')).toBe(true);
    expect(tiers.has('mid')).toBe(true);
    expect(tiers.has('near')).toBe(true);

    if (viewport.width === 1440) {
      const regionButtons = page.locator('#mapRegions li button');
      await expect(regionButtons).toHaveCount(4);
      for (let index = 0; index < 4; index += 1) {
        await regionButtons.nth(index).click();
        await page.waitForTimeout(150);
        await page.screenshot({ path: `test-results/map/map-region-${index}-${viewport.width}x${viewport.height}.png` });
      }
    }
  }
});
