import { db } from '$lib/server/db/client';
import { libraries } from '$lib/server/db/schema';
import { json } from '@sveltejs/kit';
import { asc, eq, sql } from 'drizzle-orm';

export async function GET() {
  const rows = await db.select({
    id: libraries.id,
    name: libraries.name,
    place: libraries.place,
    seatCount: libraries.seatCount,
    activeMembers: sql<number>`(select count(*)::int from library_app.students s join library_app.users u on u.id=s.user_id where s.library_id=${libraries.id} and s.status='approved' and u.active=true)`,
  }).from(libraries).where(eq(libraries.status, 'approved')).orderBy(asc(libraries.name));
  return json(rows, { headers: { 'cache-control': 'public, max-age=60, stale-while-revalidate=120' } });
}
