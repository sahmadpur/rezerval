import type Redis from 'ioredis';
import type { RecordedMail } from '../notifications/test-mail-recorder.token';

/** Recorded mail is only useful for the lifetime of an OTP (10 min); no
 * reason to keep it in Redis any longer than that. */
const TTL_SECONDS = 600;

export function lastMailKey(email: string): string {
  return `test:lastmail:${email.trim().toLowerCase()}`;
}

export async function writeLastMail(
  redis: Redis,
  to: string,
  mail: RecordedMail,
): Promise<void> {
  await redis.set(lastMailKey(to), JSON.stringify(mail), 'EX', TTL_SECONDS);
}

export async function readLastMail(
  redis: Redis,
  email: string,
): Promise<RecordedMail | null> {
  const raw = await redis.get(lastMailKey(email));
  return raw ? (JSON.parse(raw) as RecordedMail) : null;
}
