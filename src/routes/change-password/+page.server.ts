import { eq, sql } from 'drizzle-orm';
import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { db } from '$lib/server/db/client';
import { passwordHash } from '$lib/server/auth/password';
import { signSession } from '$lib/server/auth/session';
import { users } from '$lib/server/db/schema';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.user) redirect(303, '/login');
  if (!locals.user.mustChangePassword) redirect(303, locals.user.role === 'student' ? '/student' : locals.user.role === 'super_admin' ? '/super-admin' : '/admin');
  return { user: locals.user };
};

export const actions: Actions = {
  default: async ({ request, locals, cookies }) => {
    if (!locals.user) redirect(303, '/login');
    const form = await request.formData();
    const parsed = z.object({ password: z.string().min(8).max(128), confirm: z.string().min(8).max(128) }).safeParse({ password: form.get('password'), confirm: form.get('confirm') });
    if (!parsed.success || parsed.data.password !== parsed.data.confirm) return fail(400, { error: 'Enter matching passwords with at least 8 characters.' });
    const hash = await passwordHash(parsed.data.password);
    const [updated] = await db.update(users).set({ passwordHash: hash, passwordResetRequired: false, sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, locals.user.sub)).returning({ id: users.id, role: users.role, name: users.name, sessionVersion: users.sessionVersion });
    if (!updated) return fail(404, { error: 'Account was not found.' });
    const token = await signSession({ sub: updated.id, role: updated.role as 'super_admin' | 'library_admin' | 'student', name: updated.name, sessionVersion: updated.sessionVersion, mustChangePassword: false });
    cookies.set('kitabsetu_session', token, { path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 60 * 60 * 24 * 7 });
    redirect(303, updated.role === 'student' ? '/student' : updated.role === 'super_admin' ? '/super-admin' : '/admin');
  },
};
