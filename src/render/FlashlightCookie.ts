import * as THREE from 'three';
import {
  FLASHLIGHT_COOKIE_SIZE,
  computeFlashlightCookiePixel,
} from './flashlightCookieConfig';

/**
 * Generates a lightweight procedural CanvasTexture cookie for the player's
 * SpotLight flashlight, giving realistic soft radial falloff and subtle
 * vintage lens imperfections with zero extra draw calls or shaders.
 */
export function createFlashlightCookieTexture(
  size = FLASHLIGHT_COOKIE_SIZE,
): THREE.CanvasTexture {
  const safeSize = Math.max(32, Math.min(512, Math.round(size)));
  const canvas = document.createElement('canvas');
  canvas.width = safeSize;
  canvas.height = safeSize;

  const ctx = canvas.getContext('2d');
  if (ctx) {
    const image = ctx.createImageData(safeSize, safeSize);
    const data = image.data;
    const denom = Math.max(1, safeSize - 1);
    for (let y = 0; y < safeSize; y += 1) {
      const v = y / denom;
      for (let x = 0; x < safeSize; x += 1) {
        const u = x / denom;
        const pixel = computeFlashlightCookiePixel(u, v);
        const idx = (y * safeSize + x) * 4;
        data[idx] = Math.round(pixel.r * 255);
        data[idx + 1] = Math.round(pixel.g * 255);
        data[idx + 2] = Math.round(pixel.b * 255);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'FlashlightVintageCookie';
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}
