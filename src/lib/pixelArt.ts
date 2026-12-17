// Встроенные пиксельные персонажи (кот, лиса, сова) и отрисовка спрайта на маленьком Canvas.
// Холст имеет логическое разрешение 24×24, а CSS растягивает его с image-rendering: pixelated.

export const SPRITE_SIZE = 24;

export type SpriteId = 'cat' | 'fox' | 'owl';

export const SPRITE_NAMES: Record<SpriteId, string> = {
  cat: 'Кот',
  fox: 'Лиса',
  owl: 'Сова'
};

function px(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, width, height);
}

function drawCat(ctx: CanvasRenderingContext2D, blink: boolean): void {
  const fur = '#f59e0b';
  const furDark = '#b45309';
  const ear = '#fb7185';
  const white = '#fff7ed';
  const dark = '#1f2937';

  // Уши
  px(ctx, 4, 1, 3, 3, furDark);
  px(ctx, 3, 3, 5, 3, fur);
  px(ctx, 2, 5, 6, 3, furDark);
  px(ctx, 17, 1, 3, 3, furDark);
  px(ctx, 16, 3, 5, 3, fur);
  px(ctx, 16, 5, 6, 3, furDark);
  px(ctx, 5, 3, 1, 2, ear);
  px(ctx, 18, 3, 1, 2, ear);

  // Голова
  px(ctx, 4, 5, 16, 2, fur);
  px(ctx, 3, 7, 18, 11, fur);
  px(ctx, 2, 9, 20, 7, fur);
  px(ctx, 4, 18, 16, 2, furDark);

  // Полоски на лбу
  px(ctx, 10, 5, 2, 3, furDark);
  px(ctx, 13, 5, 2, 3, furDark);

  // Щёки
  px(ctx, 5, 15, 5, 4, white);
  px(ctx, 14, 15, 5, 4, white);

  // Глаза
  if (blink) {
    px(ctx, 7, 12, 4, 1, dark);
    px(ctx, 13, 12, 4, 1, dark);
  } else {
    px(ctx, 7, 10, 4, 4, white);
    px(ctx, 13, 10, 4, 4, white);
    px(ctx, 8, 11, 2, 2, dark);
    px(ctx, 14, 11, 2, 2, dark);
  }

  // Нос и рот
  px(ctx, 11, 15, 2, 1, ear);
  px(ctx, 10, 16, 4, 1, dark);
  px(ctx, 11, 17, 2, 1, dark);

  // Усы
  px(ctx, 0, 15, 3, 1, dark);
  px(ctx, 0, 18, 3, 1, dark);
  px(ctx, 21, 15, 3, 1, dark);
  px(ctx, 21, 18, 3, 1, dark);
}

function drawFox(ctx: CanvasRenderingContext2D, blink: boolean): void {
  const fur = '#ea580c';
  const dark = '#7c2d12';
  const light = '#fdba74';
  const white = '#fff7ed';
  const black = '#1f2937';

  // Острые уши
  px(ctx, 4, 0, 2, 2, dark);
  px(ctx, 3, 2, 4, 3, fur);
  px(ctx, 2, 5, 5, 3, dark);
  px(ctx, 18, 0, 2, 2, dark);
  px(ctx, 17, 2, 4, 3, fur);
  px(ctx, 17, 5, 5, 3, dark);
  px(ctx, 4, 2, 1, 2, light);
  px(ctx, 19, 2, 1, 2, light);

  // Голова
  px(ctx, 4, 5, 16, 2, fur);
  px(ctx, 3, 7, 18, 10, fur);
  px(ctx, 2, 9, 20, 6, fur);

  // Белая мордочка и щёки
  px(ctx, 6, 14, 12, 5, white);
  px(ctx, 8, 19, 8, 2, white);
  px(ctx, 4, 9, 3, 4, white);
  px(ctx, 17, 9, 3, 4, white);

  // Глаза
  if (blink) {
    px(ctx, 6, 12, 4, 1, black);
    px(ctx, 14, 12, 4, 1, black);
  } else {
    px(ctx, 6, 10, 4, 3, black);
    px(ctx, 14, 10, 4, 3, black);
    px(ctx, 7, 11, 2, 1, '#fde68a');
    px(ctx, 15, 11, 2, 1, '#fde68a');
  }

  // Нос и рот
  px(ctx, 11, 15, 2, 2, black);
  px(ctx, 10, 17, 4, 1, dark);
  px(ctx, 11, 18, 2, 1, dark);
}

function drawOwl(ctx: CanvasRenderingContext2D, blink: boolean): void {
  const body = '#92400e';
  const dark = '#451a03';
  const belly = '#fde68a';
  const white = '#fff7ed';
  const pupil = '#0f172a';
  const beak = '#f59e0b';

  // Ушки-кисточки
  px(ctx, 4, 2, 2, 2, dark);
  px(ctx, 3, 3, 3, 2, dark);
  px(ctx, 18, 2, 2, 2, dark);
  px(ctx, 18, 3, 3, 2, dark);

  // Тело
  px(ctx, 6, 3, 12, 2, dark);
  px(ctx, 4, 5, 16, 13, body);
  px(ctx, 5, 18, 14, 3, dark);
  px(ctx, 7, 21, 10, 1, dark);

  // Крылья
  px(ctx, 2, 8, 3, 8, dark);
  px(ctx, 19, 8, 3, 8, dark);

  // Живот и пёрышки
  px(ctx, 8, 16, 8, 4, belly);
  px(ctx, 10, 17, 1, 2, body);
  px(ctx, 12, 17, 1, 2, body);
  px(ctx, 14, 17, 1, 2, body);

  // Большие глаза
  px(ctx, 5, 8, 6, 6, white);
  px(ctx, 13, 8, 6, 6, white);
  if (blink) {
    px(ctx, 6, 11, 4, 1, dark);
    px(ctx, 14, 11, 4, 1, dark);
  } else {
    px(ctx, 7, 10, 2, 2, pupil);
    px(ctx, 15, 10, 2, 2, pupil);
  }

  // Клюв
  px(ctx, 11, 13, 2, 2, beak);
  px(ctx, 11, 15, 2, 1, '#d97706');

  // Лапы
  px(ctx, 8, 22, 2, 2, beak);
  px(ctx, 14, 22, 2, 2, beak);
}

/** Рисует выбранный пресет на холсте 24×24. blink — закрытые глаза (моргание/сон). */
export function drawPreset(ctx: CanvasRenderingContext2D, id: SpriteId, blink = false): void {
  ctx.clearRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  ctx.imageSmoothingEnabled = false;
  if (id === 'fox') drawFox(ctx, blink);
  else if (id === 'owl') drawOwl(ctx, blink);
  else drawCat(ctx, blink);
}
