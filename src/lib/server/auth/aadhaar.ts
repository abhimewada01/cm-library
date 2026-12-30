import { createCipheriv, randomBytes } from 'node:crypto';
import { env } from '$env/dynamic/private';

export function encryptAadhaar(number: string) {
  if (!/^\d{12}$/.test(number)) throw new Error('Aadhaar must contain exactly 12 digits.');
  const encodedKey = env.AADHAAR_ENCRYPTION_KEY_BASE64;
  if (!encodedKey) throw new Error('AADHAAR_ENCRYPTION_KEY_BASE64 is required to store Aadhaar numbers.');
  const key = Buffer.from(encodedKey, 'base64');
  if (key.length !== 32) throw new Error('AADHAAR_ENCRYPTION_KEY_BASE64 must decode to 32 bytes.');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(number, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64');
}
