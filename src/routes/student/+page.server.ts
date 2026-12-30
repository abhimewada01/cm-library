import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = ({ locals }) => {
  if (!locals.user) redirect(303, '/login');
  if (locals.user.mustChangePassword) redirect(303, '/change-password');
  if (locals.user.role !== 'student') redirect(303, '/admin');
  return { user: locals.user };
};
