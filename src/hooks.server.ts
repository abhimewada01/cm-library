import type { Handle } from '@sveltejs/kit';
import { readSession } from '$lib/server/auth/session';

export const handle: Handle = async ({ event, resolve }) => {
  const token = event.cookies.get('kitabsetu_session');
  event.locals.user = token ? await readSession(token) : null;
  return resolve(event);
};
