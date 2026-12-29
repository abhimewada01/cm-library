export const passwordHash = (password: string) => Bun.password.hash(password, { algorithm: 'argon2id' });
export const passwordVerify = (password: string, hash: string) => Bun.password.verify(password, hash);
