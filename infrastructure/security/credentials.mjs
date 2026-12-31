import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

export const sessionAgeSeconds = 12 * 60 * 60;

const deriveKey = promisify(scrypt);
const scryptOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const unknownAccountSalt = randomBytes(16);
const unknownAccountKey = randomBytes(64);

export function sessionDigest(token) {
  return createHash('sha256').update(token).digest();
}

export async function makePasswordKey(password) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, 64, scryptOptions);
  return { salt, key };
}

export async function matchesPassword(password, account) {
  const key = await deriveKey(password, account?.salt ?? unknownAccountSalt, 64, scryptOptions);
  return timingSafeEqual(key, account?.password_key ?? unknownAccountKey) && Boolean(account);
}
