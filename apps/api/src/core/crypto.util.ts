import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12;
const KEY_LENGTH_BYTES = 32;

/**
 * AES-256-GCM encrypt/decrypt for sensitive at-rest fields (currently:
 * `User.finEncrypted` -- Global Constraints: "FIN encrypted at rest
 * (AES-256-GCM, key from env `FIN_ENCRYPTION_KEY`, 32-byte hex)").
 *
 * `keyHex` must be a 64-character hex string (32 bytes/256 bits). The
 * output is self-contained (`${ivHex}:${authTagHex}:${ciphertextHex}`) so
 * no separate IV/tag column is needed -- a fresh random IV is generated per
 * call (GCM requires a unique IV per encryption under the same key).
 *
 * Config validation (see `core/config.ts`) already rejects a present-but-
 * malformed `FIN_ENCRYPTION_KEY` at boot; `keyFromHex` re-checks length
 * here too since these are also plain exported functions callable outside
 * that boot path (e.g. directly from tests).
 */
function keyFromHex(keyHex: string): Buffer {
  const key = Buffer.from(keyHex, 'hex');
  if (key.length !== KEY_LENGTH_BYTES) {
    throw new Error(
      `FIN_ENCRYPTION_KEY must be a ${KEY_LENGTH_BYTES}-byte hex string (${KEY_LENGTH_BYTES * 2} hex chars)`,
    );
  }
  return key;
}

export function encryptAesGcm(plaintext: string, keyHex: string): string {
  const key = keyFromHex(keyHex);
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${ciphertext.toString('hex')}`;
}

export function decryptAesGcm(payload: string, keyHex: string): string {
  const key = keyFromHex(keyHex);
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted payload format');
  }
  const [ivHex, authTagHex, ciphertextHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const ciphertext = Buffer.from(ciphertextHex, 'hex');
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return plaintext.toString('utf8');
}
