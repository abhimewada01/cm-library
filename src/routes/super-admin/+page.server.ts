import { asc, eq } from 'drizzle-orm';
import { redirect } from '@sveltejs/kit';
import { db } from '$lib/server/db/client';
import { libraries, users } from '$lib/server/db/schema';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.user) redirect(303, '/login');
  if (locals.user.role !== 'super_admin') redirect(303, locals.user.role === 'student' ? '/student' : '/admin');
  if (locals.user.mustChangePassword) redirect(303, '/change-password');
  const admins = await db.select({ id: users.id, name: users.name, mobile: users.mobile, active: users.active, libraryName: libraries.name })
    .from(users).leftJoin(libraries, eq(libraries.adminId, users.id)).where(eq(users.role, 'library_admin')).orderBy(asc(users.name));
  return { user: locals.user, admins };
};
