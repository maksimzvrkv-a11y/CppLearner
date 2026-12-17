import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, SecretError, type SafeStorageLike } from '../../electron/main/secrets';

/** Простейшая обратимая «шифровалка» для проверки логики без Electron. */
function fakeStorage(available = true): SafeStorageLike {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plain) => Buffer.from(`enc:${Buffer.from(plain, 'utf8').toString('base64')}`, 'utf8'),
    decryptString: (encrypted) => {
      const raw = encrypted.toString('utf8');
      if (!raw.startsWith('enc:')) throw new Error('bad payload');
      return Buffer.from(raw.slice(4), 'base64').toString('utf8');
    }
  };
}

describe('Секреты через safeStorage', () => {
  it('шифрует и расшифровывает ключ; в base64-строке нет открытого текста', () => {
    const storage = fakeStorage();
    const encrypted = encryptSecret('sk-secret-12345', storage);
    expect(encrypted).not.toContain('sk-secret-12345');
    expect(encrypted).not.toContain('secret');
    const decoded = Buffer.from(encrypted, 'base64').toString('utf8');
    expect(decoded).not.toContain('sk-secret-12345');
    expect(decryptSecret(encrypted, storage)).toBe('sk-secret-12345');
  });

  it('отказывается шифровать, если шифрование ОС недоступно', () => {
    const storage = fakeStorage(false);
    expect(() => encryptSecret('sk-secret', storage)).toThrow(SecretError);
    expect(() => encryptSecret('sk-secret', storage)).toThrow(/safeStorage/);
  });

  it('отказывается расшифровывать при недоступном шифровании', () => {
    const available = fakeStorage(true);
    const encrypted = encryptSecret('sk-secret', available);
    const unavailable = fakeStorage(false);
    expect(() => decryptSecret(encrypted, unavailable)).toThrow(SecretError);
  });

  it('повреждённые данные дают понятную ошибку SecretError', () => {
    const storage = fakeStorage();
    const encrypted = encryptSecret('sk-secret', storage);
    const tampered = Buffer.from('испорчено', 'utf8').toString('base64');
    expect(tampered).not.toBe(encrypted);
    expect(() => decryptSecret(tampered, storage)).toThrow(SecretError);
    expect(() => decryptSecret(tampered, storage)).toThrow(/Введите ключ заново/);
  });

  it('пустой ключ не шифруется', () => {
    const storage = fakeStorage();
    expect(() => encryptSecret('', storage)).toThrow(SecretError);
    expect(() => encryptSecret('   ', storage)).toThrow(SecretError);
  });
});
