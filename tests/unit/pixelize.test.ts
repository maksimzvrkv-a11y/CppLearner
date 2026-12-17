import { describe, expect, it } from 'vitest';
import { downsampleRGBA, PIXEL_IMAGE_SIZE } from '../../src/lib/pixelize';

describe('Пикселизатор изображений: downsampleRGBA', () => {
  it('уменьшает 4×4 до 2×2, выбирая центральный пиксель каждой ячейки', () => {
    const width = 4;
    const height = 4;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        data[idx] = x * 10;
        data[idx + 1] = y * 10;
        data[idx + 2] = 100;
        data[idx + 3] = 255;
      }
    }
    const out = downsampleRGBA({ width, height, data }, 2);
    expect(out.width).toBe(2);
    expect(out.height).toBe(2);
    expect(out.data.length).toBe(2 * 2 * 4);
    // (0,0) → исходный (1,1); (1,0) → (3,1); (0,1) → (1,3); (1,1) → (3,3)
    const pixel = (x: number, y: number): number[] => {
      const idx = (y * 2 + x) * 4;
      return [out.data[idx], out.data[idx + 1], out.data[idx + 2], out.data[idx + 3]];
    };
    expect(pixel(0, 0)).toEqual([10, 10, 100, 255]);
    expect(pixel(1, 0)).toEqual([30, 10, 100, 255]);
    expect(pixel(0, 1)).toEqual([10, 30, 100, 255]);
    expect(pixel(1, 1)).toEqual([30, 30, 100, 255]);
  });

  it('делает почти прозрачные пиксели полностью прозрачными, сохраняя остальные', () => {
    const data = new Uint8ClampedArray([200, 100, 50, 5, 10, 20, 30, 200, 1, 2, 3, 15, 4, 5, 6, 16]);
    const out = downsampleRGBA({ width: 2, height: 2, data }, 2);
    const alphas = [0, 1, 2, 3].map((i) => out.data[i * 4 + 3]);
    expect(alphas).toEqual([0, 200, 0, 16]);
  });

  it('работает для неквадратного исходника и запрашиваемого размера 24×24', () => {
    const data = new Uint8ClampedArray(8 * 2 * 4).fill(255);
    const out = downsampleRGBA({ width: 8, height: 2, data }, PIXEL_IMAGE_SIZE);
    expect(out.width).toBe(24);
    expect(out.height).toBe(24);
    expect(out.data.length).toBe(24 * 24 * 4);
  });

  it('отклоняет некорректные размеры и слишком короткий буфер', () => {
    const valid = { width: 2, height: 2, data: new Uint8ClampedArray(16) };
    expect(() => downsampleRGBA(valid, 0)).toThrow();
    expect(() => downsampleRGBA(valid, 2.5)).toThrow();
    expect(() => downsampleRGBA({ width: 0, height: 2, data: new Uint8ClampedArray(0) }, 2)).toThrow();
    expect(() => downsampleRGBA({ width: 4, height: 4, data: new Uint8ClampedArray(10) }, 2)).toThrow();
  });
});
