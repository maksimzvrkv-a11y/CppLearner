import { writeFileSync } from 'node:fs';

/**
 * Минимальный ZIP-архив методом STORE (без сжатия) — только стандартные модули Node,
 * поэтому установка не требует нативных аддонов (требование ТЗ для npm install на Windows).
 *
 * Структура ZIP: Local File Headers + данные + Central Directory + End of Central Directory.
 * Имена файлов пишутся в UTF-8 (флаг 0x800) — кириллица в именах сохраняется.
 */

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

export function crc32(data: Buffer | string): number {
  const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const DOS_EPOCH = Date.UTC(1980, 0, 1, 0, 0, 0);

function dosDateTime(date: Date): { time: number; date: number } {
  const d = new Date(date.getTime() < DOS_EPOCH ? DOS_EPOCH : date);
  return {
    time: (((d.getUTCHours() & 0x1f) << 11) | ((d.getUTCMinutes() & 0x3f) << 5) | ((d.getUTCSeconds() >> 1) & 0x1f)) >>> 0,
    date: ((((d.getUTCFullYear() - 1980) & 0x7f) << 9) | ((d.getUTCMonth() + 1) & 0x0f) << 5 | (d.getUTCDate() & 0x1f)) >>> 0
  };
}

export interface ZipEntry {
  /** Имя файла внутри архива (плоское, без каталогов). */
  name: string;
  data: Buffer;
}

interface CentralEntry {
  name: string;
  crc: number;
  size: number;
  offset: number;
  dosTime: number;
  dosDate: number;
}

function localHeader(name: string, crc: number, size: number, dosTime: number, dosDate: number): Buffer {
  const nameBuf = Buffer.from(name, 'utf8');
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0); // local file header signature
  header.writeUInt16LE(20, 4); // version needed
  header.writeUInt16LE(0x0800, 6); // flags: UTF-8 names
  header.writeUInt16LE(0, 8); // method: store
  header.writeUInt16LE(dosTime, 10);
  header.writeUInt16LE(dosDate, 12);
  header.writeUInt32LE(crc, 14);
  header.writeUInt32LE(size, 18);
  header.writeUInt32LE(size, 22);
  header.writeUInt16LE(nameBuf.length, 26);
  header.writeUInt16LE(0, 28); // extra length
  return Buffer.concat([header, nameBuf]);
}

function centralHeader(entry: CentralEntry): Buffer {
  const nameBuf = Buffer.from(entry.name, 'utf8');
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0); // central directory signature
  header.writeUInt16LE(20, 4); // version made by (20 = 2.0 + MS-DOS)
  header.writeUInt16LE(20, 6); // version needed
  header.writeUInt16LE(0x0800, 8); // flags: UTF-8
  header.writeUInt16LE(0, 10); // method: store
  header.writeUInt16LE(entry.dosTime, 12);
  header.writeUInt16LE(entry.dosDate, 14);
  header.writeUInt32LE(entry.crc, 16);
  header.writeUInt32LE(entry.size, 20);
  header.writeUInt32LE(entry.size, 24);
  header.writeUInt16LE(nameBuf.length, 28);
  header.writeUInt16LE(0, 30); // extra length
  header.writeUInt16LE(0, 32); // comment length
  header.writeUInt16LE(0, 34); // disk start
  header.writeUInt16LE(0, 36); // internal attrs
  header.writeUInt32LE(0, 38); // external attrs
  header.writeUInt32LE(entry.offset, 42); // local header offset
  return Buffer.concat([header, nameBuf]);
}

function endOfCentral(count: number, size: number, offset: number): Buffer {
  const header = Buffer.alloc(22);
  header.writeUInt32LE(0x06054b50, 0); // EOCD signature
  header.writeUInt16LE(0, 4); // disk
  header.writeUInt16LE(0, 6); // cd disk
  header.writeUInt16LE(count, 8);
  header.writeUInt16LE(count, 10);
  header.writeUInt32LE(size, 12);
  header.writeUInt32LE(offset, 16);
  header.writeUInt16LE(0, 20); // comment length
  return header;
}

/** Собирает ZIP-архив (метод STORE) в один Buffer. */
export function buildZip(entries: ZipEntry[], timestamp = new Date()): Buffer {
  const buffers: Buffer[] = [];
  const central: CentralEntry[] = [];
  let offset = 0;

  for (const entry of entries) {
    const { time, date } = dosDateTime(timestamp);
    buffers.push(localHeader(entry.name, crc32(entry.data), entry.data.length, time, date));
    buffers.push(entry.data);
    central.push({ ...entry, crc: crc32(entry.data), size: entry.data.length, offset, dosTime: time, dosDate: date });
    offset += 30 + Buffer.byteLength(entry.name, 'utf8') + entry.data.length;
  }

  const centralStart = offset;
  const centralBuffers: Buffer[] = [];
  let centralSize = 0;
  for (const entry of central) {
    const header = centralHeader(entry);
    centralBuffers.push(header);
    centralSize += header.length;
  }
  buffers.push(...centralBuffers);
  buffers.push(endOfCentral(entries.length, centralSize, centralStart));
  return Buffer.concat(buffers);
}

/** Записывает ZIP в файл (архивы учебных проектов маленькие — пишем целиком). */
export function writeZipFile(filePath: string, entries: ZipEntry[]): void {
  writeFileSync(filePath, buildZip(entries));
}