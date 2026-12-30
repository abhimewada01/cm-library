import { randomBytes } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { error, json } from '@sveltejs/kit';
import { db } from '$lib/server/db/client';
import { users } from '$lib/server/db/schema';
import { passwordHash } from '$lib/server/auth/password';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, params }) => {
  if (!locals.user || locals.user.role !== 'super_admin') error(403, 'Super Admin access is required.');
  const account = await db.query.users.findFirst({ where: eq(users.id, params.id), columns: { id: true, role: true } });
  if (!account || account.role !== 'library_admin') error(404, 'Library admin account was not found.');
  const temporaryPassword = randomBytes(9).toString('base64url');
  const passwordHashValue = await passwordHash(temporaryPassword);
  await db.update(users).set({ passwordHash: passwordHashValue, passwordResetRequired: true, sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, account.id));
  return json({ temporaryPassword, mustChangeOnLogin: true });
};
