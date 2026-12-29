import { and, eq, or } from 'drizzle-orm';
import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { db } from '$lib/server/db/client';
import { users } from '$lib/server/db/schema';
import { passwordVerify } from '$lib/server/auth/password';
import { signSession } from '$lib/server/auth/session';
import type { Actions } from './$types';

const loginInput = z.object({ identifier: z.string().trim().min(3).max(254), password: z.string().min(4).max(128) });

export const actions: Actions = {
  default: async ({ request, cookies }) => {
    const form = await request.formData();
    const parsed = loginInput.safeParse({ identifier: form.get('identifier'), password: form.get('password') });
    if (!parsed.success) return fail(400, { error: 'Enter your account ID and password or PIN.' });
    const identifier = parsed.data.identifier;
    const account = await db.query.users.findFirst({ where: or(eq(users.username, identifier), eq(users.mobile, identifier), eq(users.email, identifier.toLowerCase())) });
    if (!account || !(await passwordVerify(parsed.data.password, account.passwordHash))) return fail(401, { error: 'Account details did not match.' });
    const token = await signSession({ sub: account.id, role: account.role as 'super_admin' | 'library_admin' | 'student', name: account.name });
    cookies.set('kitabsetu_session', token, { path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 60 * 60 * 24 * 7 });
    redirect(303, account.role === 'student' ? '/student' : '/admin');
  },
};
