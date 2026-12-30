import { json, redirect, type Handle } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { readSession } from '$lib/server/auth/session';
import { db } from '$lib/server/db/client';
import { users } from '$lib/server/db/schema';

export const handle: Handle = async ({ event, resolve }) => {
  const token = event.cookies.get('kitabsetu_session');
  const claims = token ? await readSession(token) : null;
  if (claims) {
    const current = await db.query.users.findFirst({ where: eq(users.id, claims.sub), columns: { id: true, role: true, name: true, active: true, sessionVersion: true, passwordResetRequired: true } });
    event.locals.user = current && current.active && current.sessionVersion === claims.sessionVersion
      ? { sub: current.id, role: current.role as typeof claims.role, name: current.name, sessionVersion: current.sessionVersion, mustChangePassword: current.passwordResetRequired }
      : null;
    if (!event.locals.user) event.cookies.delete('kitabsetu_session', { path: '/' });
  } else {
    event.locals.user = null;
    if (token) event.cookies.delete('kitabsetu_session', { path: '/' });
  }
  if (event.locals.user?.mustChangePassword && event.url.pathname !== '/change-password' && event.url.pathname !== '/api/health' && !event.url.pathname.startsWith('/_app/')) {
    if (event.url.pathname.startsWith('/api/')) return json({ message: 'Change your temporary password before continuing.' }, { status: 403 });
    redirect(303, '/change-password');
  }
  return resolve(event);
};
