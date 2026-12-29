import { SignJWT, jwtVerify } from 'jose';
import { env } from '$env/dynamic/private';

const secret = () => {
  const value = env.SESSION_JWT_SECRET;
  if (!value || value.length < 32) throw new Error('SESSION_JWT_SECRET must be at least 32 characters.');
  return new TextEncoder().encode(value);
};

export type SessionClaims = { sub: string; role: 'super_admin' | 'library_admin' | 'student'; name: string };

export async function signSession(claims: SessionClaims) {
  return new SignJWT({ role: claims.role, name: claims.name })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(secret());
}

export async function readSession(token: string): Promise<SessionClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ['HS256'] });
    if (typeof payload.sub !== 'string' || typeof payload.role !== 'string' || typeof payload.name !== 'string') return null;
    if (!['super_admin', 'library_admin', 'student'].includes(payload.role)) return null;
    return { sub: payload.sub, role: payload.role as SessionClaims['role'], name: payload.name };
  } catch { return null; }
}
