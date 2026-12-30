import { eq, or } from 'drizzle-orm';
import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { db } from '$lib/server/db/client';
import { users } from '$lib/server/db/schema';
import { passwordVerify } from '$lib/server/auth/password';
import { signSession } from '$lib/server/auth/session';
import type { Actions } from './$types';

const loginInput = z.object({ mobile: z.string().trim().regex(/^(?:(?:\+91|91|0)[ -]?)?[6-9]\d{9}$/), password: z.string().min(4).max(128) });

export const actions: Actions = {
  default: async ({ request, cookies }) => {
    const form = await request.formData();
    const parsed = loginInput.safeParse({ mobile: form.get('mobile'), password: form.get('password') });
    if (!parsed.success) return fail(400, { error: 'Enter a valid mobile number and your password or PIN.' });
    const digits = parsed.data.mobile.replace(/\D/g, '');
    const local = digits.slice(-10);
    const account = await db.query.users.findFirst({ where: or(eq(users.mobile, parsed.data.mobile), eq(users.mobile, local), eq(users.mobile, `+91${local}`), eq(users.mobile, `91${local}`)) });
    if (!account || !(await passwordVerify(parsed.data.password, account.passwordHash))) return fail(401, { error: 'Account details did not match.' });
    const token = await signSession({ sub: account.id, role: account.role as 'super_admin' | 'library_admin' | 'student', name: account.name, sessionVersion: account.sessionVersion, mustChangePassword: account.passwordResetRequired });
    cookies.set('kitabsetu_session', token, { path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 60 * 60 * 24 * 7 });
    redirect(303, account.passwordResetRequired ? '/change-password' : account.role === 'student' ? '/student' : account.role === 'super_admin' ? '/super-admin' : '/admin');
  },
};
