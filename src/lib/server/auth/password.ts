import argon2 from 'argon2';
import bcrypt from 'bcryptjs';

export async function passwordHash(password: string) {
  if (typeof Bun !== 'undefined') return Bun.password.hash(password, { algorithm: 'argon2id' });
  return argon2.hash(password, { type: argon2.argon2id });
}

export async function passwordVerify(password: string, hash: string) {
  if (hash.startsWith('$2a$') || hash.startsWith('$2b$') || hash.startsWith('$2y$')) return bcrypt.compare(password, hash);
  if (hash.startsWith('$argon2')) return argon2.verify(hash, password);
  if (typeof Bun !== 'undefined') return Bun.password.verify(password, hash);
  return false;
}
