import { and, eq, or } from 'drizzle-orm';
import { redirect } from '@sveltejs/kit';
import { googleOAuth } from '$lib/server/auth/google';
import { signSession } from '$lib/server/auth/session';
import { db } from '$lib/server/db/client';
import { users } from '$lib/server/db/schema';
import type { RequestHandler } from './$types';

type GoogleProfile = { sub?: string; email?: string; email_verified?: boolean; name?: string };

export const GET: RequestHandler = async ({ url, cookies }) => {
  const state = cookies.get('google_oauth_state');
  const verifier = cookies.get('google_oauth_verifier');
  const code = url.searchParams.get('code');
  cookies.delete('google_oauth_state', { path: '/' });
  cookies.delete('google_oauth_verifier', { path: '/' });
  if (!state || state !== url.searchParams.get('state') || !verifier || !code) redirect(303, '/login?error=oauth-state');
  const google = googleOAuth();
  if (!google) redirect(303, '/login?error=google-not-configured');
  try {
    const tokens = await google.validateAuthorizationCode(code, verifier);
    const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${tokens.accessToken()}` } });
    if (!response.ok) redirect(303, '/login?error=google-profile');
    const profile = await response.json() as GoogleProfile;
    if (!profile.sub || !profile.email || !profile.email_verified) redirect(303, '/login?error=google-email');
    const account = await db.query.users.findFirst({ where: or(eq(users.googleSubject, profile.sub), eq(users.email, profile.email.toLowerCase())) });
    if (!account || !account.active) redirect(303, '/login?error=account-not-linked');
    if (!account.googleSubject) await db.update(users).set({ googleSubject: profile.sub }).where(eq(users.id, account.id));
    const token = await signSession({ sub: account.id, role: account.role as 'super_admin' | 'library_admin' | 'student', name: account.name });
    cookies.set('kitabsetu_session', token, { path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 60 * 60 * 24 * 7 });
    redirect(303, account.role === 'student' ? '/student' : '/admin');
  } catch (error) {
    if (error && typeof error === 'object' && 'status' in error && (error as { status: number }).status === 303) throw error;
    redirect(303, '/login?error=oauth-failed');
  }
};
