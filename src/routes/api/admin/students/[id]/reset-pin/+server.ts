import { randomInt } from 'node:crypto';
import { eq, and, sql } from 'drizzle-orm';
import { error, json } from '@sveltejs/kit';
import { db } from '$lib/server/db/client';
import { libraries, students, users } from '$lib/server/db/schema';
import { passwordHash } from '$lib/server/auth/password';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, params }) => {
  if (!locals.user || locals.user.role !== 'library_admin') error(403, 'Library administrator access is required.');
  const library = await db.query.libraries.findFirst({ where: eq(libraries.adminId, locals.user.sub), columns: { id: true } });
  if (!library) error(404, 'Library account not found.');
  const student = await db.query.students.findFirst({ where: and(eq(students.id, params.id), eq(students.libraryId, library.id)), columns: { userId: true } });
  if (!student) error(404, 'Student was not found in this library.');
  const temporaryPin = String(randomInt(10_000_000, 100_000_000));
  const passwordHashValue = await passwordHash(temporaryPin);
  await db.update(users).set({ passwordHash: passwordHashValue, passwordResetRequired: true, sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, student.userId));
  return json({ temporaryPin, mustChangeOnLogin: true });
};
