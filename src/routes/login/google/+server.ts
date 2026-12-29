import { generateCodeVerifier, generateState } from 'arctic';
import { redirect } from '@sveltejs/kit';
import { googleOAuth } from '$lib/server/auth/google';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ cookies }) => {
  const google = googleOAuth();
  if (!google) redirect(303, '/login?error=google-not-configured');
  const state = generateState();
  const verifier = generateCodeVerifier();
  const url = google.createAuthorizationURL(state, verifier, ['openid', 'profile', 'email']);
  const secure = process.env.NODE_ENV === 'production';
  cookies.set('google_oauth_state', state, { path: '/', httpOnly: true, sameSite: 'lax', secure, maxAge: 600 });
  cookies.set('google_oauth_verifier', verifier, { path: '/', httpOnly: true, sameSite: 'lax', secure, maxAge: 600 });
  redirect(303, url);
};
