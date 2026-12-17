// Шифрование API-ключа через Electron safeStorage.
// Модуль не импортирует Electron напрямую — интерфейс SafeStorageLike передаётся из main-процесса
// (и подменяется в unit-тестах).

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export class SecretError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecretError';
  }
}

/** Шифрует секрет и возвращает base64 для хранения в JSON. Без шифрования ОС — отказ. */
export function encryptSecret(value: string, storage: SafeStorageLike): string {
  if (!storage.isEncryptionAvailable()) {
    throw new SecretError(
      'Шифрование ОС (safeStorage) недоступно — API-ключ не сохранён. Ключ нельзя хранить в открытом виде.'
    );
  }
  if (!value || value.trim().length === 0) {
    throw new SecretError('Пустой API-ключ.');
  }
  const encrypted = storage.encryptString(value);
  return encrypted.toString('base64');
}

/** Расшифровывает base64-строку, сохранённую encryptSecret. */
export function decryptSecret(payload: string, storage: SafeStorageLike): string {
  if (!storage.isEncryptionAvailable()) {
    throw new SecretError('Шифрование ОС (safeStorage) недоступно — не удаётся расшифровать API-ключ.');
  }
  try {
    const decrypted = storage.decryptString(Buffer.from(payload, 'base64'));
    if (!decrypted) throw new Error('empty');
    return decrypted;
  } catch {
    throw new SecretError('Не удалось расшифровать сохранённый API-ключ. Введите ключ заново в настройках.');
  }
}
