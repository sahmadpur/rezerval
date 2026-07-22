import { randomBytes } from 'crypto';
import { decryptAesGcm, encryptAesGcm } from './crypto.util';

const KEY = randomBytes(32).toString('hex');

describe('crypto.util (AES-256-GCM)', () => {
  it('round-trips plaintext through encrypt/decrypt', () => {
    const plaintext = 'AZE1234';
    const encrypted = encryptAesGcm(plaintext, KEY);
    expect(encrypted).not.toEqual(plaintext);
    expect(decryptAesGcm(encrypted, KEY)).toEqual(plaintext);
  });

  it('produces a different ciphertext each call (random IV) for the same plaintext', () => {
    const plaintext = 'AZE1234';
    const a = encryptAesGcm(plaintext, KEY);
    const b = encryptAesGcm(plaintext, KEY);
    expect(a).not.toEqual(b);
    expect(decryptAesGcm(a, KEY)).toEqual(plaintext);
    expect(decryptAesGcm(b, KEY)).toEqual(plaintext);
  });

  it('rejects a key that is not 32 bytes of hex', () => {
    expect(() => encryptAesGcm('AZE1234', 'not-hex')).toThrow();
    expect(() => encryptAesGcm('AZE1234', 'ab')).toThrow();
  });

  it('fails to decrypt with the wrong key (auth tag mismatch)', () => {
    const encrypted = encryptAesGcm('AZE1234', KEY);
    const wrongKey = randomBytes(32).toString('hex');
    expect(() => decryptAesGcm(encrypted, wrongKey)).toThrow();
  });

  it('fails to decrypt a tampered payload', () => {
    const encrypted = encryptAesGcm('AZE1234', KEY);
    const [iv, tag, ciphertext] = encrypted.split(':');
    const tamperedByte =
      ciphertext.slice(0, -2) + (ciphertext.slice(-2) === '00' ? '01' : '00');
    const tampered = `${iv}:${tag}:${tamperedByte}`;
    expect(() => decryptAesGcm(tampered, KEY)).toThrow();
  });
});
