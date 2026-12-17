import { describe, expect, it } from 'vitest';
import { sanitizerCompileFlags } from '../../electron/toolchain/sanitizers';

describe('Флаги санитайзеров', () => {
  it('возвращает пустой список без санитайзеров', () => {
    expect(sanitizerCompileFlags([])).toEqual([]);
  });

  it('формирует -fsanitize=address,undefined и -fno-omit-frame-pointer', () => {
    expect(sanitizerCompileFlags(['address', 'undefined'])).toEqual([
      '-fsanitize=address,undefined',
      '-fno-omit-frame-pointer'
    ]);
  });

  it('поддерживает одиночный санитайзер', () => {
    expect(sanitizerCompileFlags(['address'])).toEqual(['-fsanitize=address', '-fno-omit-frame-pointer']);
    expect(sanitizerCompileFlags(['undefined'])).toEqual(['-fsanitize=undefined', '-fno-omit-frame-pointer']);
  });
});