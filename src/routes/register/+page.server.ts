import { fail, redirect } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '$lib/server/db/client';
import { libraries, privacyConsents, students, users } from '$lib/server/db/schema';
import { passwordHash } from '$lib/server/auth/password';
import { encryptAadhaar } from '$lib/server/auth/aadhaar';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => ({ libraries: await db.select({ id: libraries.id, name: libraries.name, place: libraries.place }).from(libraries).where(eq(libraries.status, 'approved')) });
const phone = z.string().trim().regex(/^(?:(?:\+91|91|0)[ -]?)?[6-9]\d{9}$/, 'Enter a valid Indian mobile number.');
const normalizePhone = (value: string) => `+91${value.replace(/\D/g, '').slice(-10)}`;
const registration = z.object({ name: z.string().trim().min(2).max(100), mobile: phone, aadhaar: z.string().trim().regex(/^\d{12}$/, 'Enter the 12 digit Aadhaar number.'), parentMobile: z.union([phone, z.literal('')]).default(''), emergencyMobile: z.union([phone, z.literal('')]).default(''), whatsappOptIn: z.literal('on').optional(), pin: z.string().min(4).max(128), libraryId: z.string().uuid(), privacyAccepted: z.literal('on'), ageConfirmed: z.literal('on') }).refine((value) => value.parentMobile || value.emergencyMobile, { message: 'Add a parent or emergency contact number.' });

export const actions: Actions = {
  default: async ({ request }) => {
    const form = await request.formData();
    const parsed = registration.safeParse(Object.fromEntries(form));
    if (!parsed.success) return fail(400, { error: 'Check each required field and accept the privacy and age confirmations.' });
    const library = await db.query.libraries.findFirst({ where: and(eq(libraries.id, parsed.data.libraryId), eq(libraries.status, 'approved')) });
    if (!library) return fail(400, { error: 'Choose an approved library.' });
    const userId = crypto.randomUUID();
    const studentId = crypto.randomUUID();
    let aadhaarEncrypted: string;
    try { aadhaarEncrypted = encryptAadhaar(parsed.data.aadhaar); }
    catch { return fail(503, { error: 'Secure Aadhaar storage is not configured. Contact the library administrator.' }); }
    try {
      const hash = await passwordHash(parsed.data.pin);
      await db.transaction(async (tx) => {
        await tx.insert(users).values({ id: userId, role: 'student', name: parsed.data.name, mobile: normalizePhone(parsed.data.mobile), passwordHash: hash, active: false });
        await tx.insert(students).values({ id: studentId, userId, libraryId: library.id, aadhaarEncrypted, aadhaarLast4: parsed.data.aadhaar.slice(-4), parentMobile: parsed.data.parentMobile ? normalizePhone(parsed.data.parentMobile) : null, emergencyMobile: parsed.data.emergencyMobile ? normalizePhone(parsed.data.emergencyMobile) : null, whatsappOptIn: parsed.data.whatsappOptIn === 'on', status: 'pending' });
        await tx.insert(privacyConsents).values({ id: crypto.randomUUID(), userId, subjectMobile: normalizePhone(parsed.data.mobile), consentType: 'student_registration_sensitive_data_and_guardian_attestation', policyVersion: '2026-12-29-v1' });
      });
    } catch { return fail(409, { error: 'This mobile number may already have an account. Sign in or contact the library.' }); }
    redirect(303, '/login?registered=1');
  },
};
