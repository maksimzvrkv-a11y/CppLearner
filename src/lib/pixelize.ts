// Пикселизатор изображений (чистая часть без DOM): уменьшение RGBA-буфера до size×size.
// DOM-обёртка с Canvas и FileReader живёт в pixelizeCanvas.ts (только renderer).

export const PIXEL_IMAGE_SIZE = 24;

export interface PixelImageData {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/**
 * Уменьшает RGBA-изображение до size×size методом выборки центрального пикселя ячейки.
 * Чистая функция (без DOM) — покрывается unit-тестами.
 */
export function downsampleRGBA(source: PixelImageData, size: number): PixelImageData {
  if (size <= 0 || !Number.isInteger(size)) {
    throw new Error('Размер пикселизации должен быть положительным целым числом.');
  }
  if (source.width <= 0 || source.height <= 0) {
    throw new Error('Некорректный размер исходного изображения.');
  }
  if (source.data.length < source.width * source.height * 4) {
    throw new Error('Буфер пикселей меньше ожидаемого размера.');
  }

  const out = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sx = Math.min(source.width - 1, Math.floor(((x + 0.5) / size) * source.width));
      const sy = Math.min(source.height - 1, Math.floor(((y + 0.5) / size) * source.height));
      const si = (sy * source.width + sx) * 4;
      const di = (y * size + x) * 4;
      const alpha = source.data[si + 3];
      out[di] = source.data[si];
      out[di + 1] = source.data[si + 1];
      out[di + 2] = source.data[si + 2];
      // Почти прозрачные пиксели делаем полностью прозрачными, чтобы край был чётким.
      out[di + 3] = alpha < 16 ? 0 : alpha;
    }
  }
  return { width: size, height: size, data: out };
}
