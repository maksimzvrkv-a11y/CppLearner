// Canvas-обёртка пикселизатора: загрузка файла пользователя и уменьшение картинки до 24×24.
// Используется только в renderer (требует DOM: FileReader, Image, document).

import { downsampleRGBA, PIXEL_IMAGE_SIZE } from './pixelize';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Загружает выбранный пользователем файл изображения в HTMLImageElement. */
export function loadImageFile(file: File): Promise<HTMLImageElement> {
  if (!file.type.startsWith('image/')) {
    return Promise.reject(new Error('Выберите файл изображения (PNG, JPG, GIF или WebP).'));
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return Promise.reject(new Error('Картинка слишком большая: максимум 5 МБ.'));
  }
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать файл изображения.'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Не удалось открыть изображение — возможно, файл повреждён.'));
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Рисует картинку на Canvas, уменьшает до size×size и возвращает data URL PNG.
 * Результат хранится в настройках и отображается с image-rendering: pixelated.
 */
export function pixelizeImageToDataUrl(img: HTMLImageElement, size: number = PIXEL_IMAGE_SIZE): string {
  const workSize = 96;
  const work = document.createElement('canvas');
  work.width = workSize;
  work.height = workSize;
  const wctx = work.getContext('2d');
  if (!wctx) throw new Error('Canvas 2D недоступен в этом окне.');
  const iw = img.naturalWidth || img.width || 1;
  const ih = img.naturalHeight || img.height || 1;
  // Вписываем картинку в квадрат 96×96 с сохранением пропорций.
  const scale = Math.min(workSize / iw, workSize / ih);
  const drawW = Math.max(1, iw * scale);
  const drawH = Math.max(1, ih * scale);
  wctx.imageSmoothingEnabled = true;
  wctx.drawImage(img, (workSize - drawW) / 2, (workSize - drawH) / 2, drawW, drawH);

  const image = wctx.getImageData(0, 0, workSize, workSize);
  const small = downsampleRGBA({ width: workSize, height: workSize, data: image.data }, size);

  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const octx = out.getContext('2d');
  if (!octx) throw new Error('Canvas 2D недоступен в этом окне.');
  const outData = new ImageData(new Uint8ClampedArray(small.data), size, size);
  octx.putImageData(outData, 0, 0);
  return out.toDataURL('image/png');
}
