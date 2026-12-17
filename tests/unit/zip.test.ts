import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildZip, crc32, writeZipFile } from '../../electron/toolchain/zip';

describe('CRC32', () => {
  it('считает CRC32 для известных данных', () => {
    // CRC32("123456789") = 0xCBF43926 (контрольное значение спецификации).
    expect(crc32(Buffer.from('123456789', 'utf8'))).toBe(0xcbf43926);
    expect(crc32('')).toBe(0);
  });
});

describe('ZIP-архив (метод STORE)', () => {
  it('содержит корректные сигнатуры и центральный каталог', () => {
    const zip = buildZip([
      { name: 'a.txt', data: Buffer.from('hello', 'utf8') },
      { name: 'dir/b.txt', data: Buffer.from('world', 'utf8') }
    ]);
    // Последовательность сигнатур начинается с локального заголовка и заканчивается EOCD.
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    const eocd = zip.readUInt32LE(zip.length - 22);
    expect(eocd).toBe(0x06054b50);
    // Центральный каталог содержит обе записи.
    const centralCount = zip.readUInt16LE(zip.length - 12);
    expect(centralCount).toBe(2);
  });

  it('пишет файл, который можно распаковать (структурная проверка)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zip-test-'));
    try {
      const target = join(dir, 'out.zip');
      writeZipFile(target, [
        { name: 'proj/main.cpp', data: Buffer.from('int main(){return 0;}', 'utf8') }
      ]);
      const bytes = readFileSync(target);
      expect(bytes.length).toBeGreaterThan(60);
      // Имя файла в архиве (UTF-8): ищем подстроку "main.cpp".
      const text = bytes.toString('utf8');
      expect(text).toContain('main.cpp');
      // EOCD в конце.
      expect(bytes.readUInt32LE(bytes.length - 22)).toBe(0x06054b50);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('поддерживает кириллические имена файлов (флаг UTF-8)', () => {
    const zip = buildZip([{ name: 'проект/файл.cpp', data: Buffer.from('x', 'utf8') }]);
    const header = zip.subarray(0, 30);
    expect(header.readUInt16LE(6) & 0x0800).toBe(0x0800); // UTF-8 flag
    expect(zip.toString('utf8')).toContain('проект/файл.cpp');
  });
});