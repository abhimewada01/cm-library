import { fail, redirect } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '$lib/server/db/client';
import { libraries, privacyConsents, students, users } from '$lib/server/db/schema';
import { passwordHash } from '$lib/server/auth/password';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => ({ libraries: await db.select({ id: libraries.id, name: libraries.name, place: libraries.place }).from(libraries).where(eq(libraries.status, 'approved')) });
const registration = z.object({ name: z.string().trim().min(2).max(100), mobile: z.string().trim().regex(/^\+?[\d\s()-]{8,20}$/), pin: z.string().min(4).max(128), libraryId: z.string().uuid(), privacyAccepted: z.literal('on'), ageConfirmed: z.literal('on') });

export const actions: Actions = {
  default: async ({ request }) => {
    const form = await request.formData();
    const parsed = registration.safeParse(Object.fromEntries(form));
    if (!parsed.success) return fail(400, { error: 'Check each required field and accept the privacy and age confirmations.' });
    const library = await db.query.libraries.findFirst({ where: and(eq(libraries.id, parsed.data.libraryId), eq(libraries.status, 'approved')) });
    if (!library) return fail(400, { error: 'Choose an approved library.' });
    const userId = crypto.randomUUID();
    const studentId = crypto.randomUUID();
    try {
      const hash = await passwordHash(parsed.data.pin);
      await db.transaction(async (tx) => {
        await tx.insert(users).values({ id: userId, role: 'student', name: parsed.data.name, mobile: parsed.data.mobile, passwordHash: hash, active: false });
        await tx.insert(students).values({ id: studentId, userId, libraryId: library.id, status: 'pending' });
        await tx.insert(privacyConsents).values({ id: crypto.randomUUID(), userId, subjectMobile: parsed.data.mobile, consentType: 'privacy_and_guardian_attestation', policyVersion: '2026-12-29-v1' });
      });
    } catch { return fail(409, { error: 'This mobile number may already have an account. Sign in or contact the library.' }); }
    redirect(303, '/login?registered=1');
  },
};
