import { and, eq } from 'drizzle-orm';
import { error, json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { z } from 'zod';
import { db } from '$lib/server/db/client';
import { feePayments, libraries, students, users } from '$lib/server/db/schema';
import type { RequestHandler } from './$types';

const requestSchema = z.object({ feeMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });
type ReminderStudent = { name: string; mobile: string | null; fee: string; paid: string | null };

function whatsappNumber(value: string | null) {
  const digits = (value || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  return null;
}

async function sendTemplate(student: ReminderStudent, libraryName: string, feeMonth: string, amountDue: number) {
  if (!env.WHATSAPP_ACCESS_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID || !env.WHATSAPP_TEMPLATE_NAME) return false;
  const phone = whatsappNumber(student.mobile);
  if (!phone) return false;
  const version = env.WHATSAPP_GRAPH_API_VERSION || 'v27.0';
  const response = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(env.WHATSAPP_PHONE_NUMBER_ID!)}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', recipient_type: 'individual', to: phone, type: 'template',
      template: {
        name: env.WHATSAPP_TEMPLATE_NAME,
        language: { code: env.WHATSAPP_TEMPLATE_LANGUAGE || 'en' },
        components: [{ type: 'body', parameters: [
          { type: 'text', text: student.name },
          { type: 'text', text: `₹${amountDue.toLocaleString('en-IN')}` },
          { type: 'text', text: feeMonth },
          { type: 'text', text: libraryName },
        ] }],
      },
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const payload = await response.json().catch(() => null) as { messages?: unknown[] } | null;
  return response.ok && Array.isArray(payload?.messages) && payload.messages.length > 0;
}

export const POST: RequestHandler = async ({ request, locals }) => {
  if (!locals.user || locals.user.role !== 'library_admin') error(403, 'Library administrator access is required.');
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) error(400, 'Choose a valid fee month.');
  if (!env.WHATSAPP_ACCESS_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID || !env.WHATSAPP_TEMPLATE_NAME) error(503, 'WhatsApp Business API and an approved reminder template must be configured.');

  const library = await db.query.libraries.findFirst({ where: eq(libraries.adminId, locals.user.sub) });
  if (!library) error(404, 'Library account not found.');
  const rows = await db.select({ name: users.name, mobile: users.mobile, fee: students.fee, paid: feePayments.amount })
    .from(students)
    .innerJoin(users, eq(users.id, students.userId))
    .leftJoin(feePayments, and(eq(feePayments.studentId, students.id), eq(feePayments.feeMonth, parsed.data.feeMonth)))
    .where(and(eq(students.libraryId, library.id), eq(students.status, 'approved'), eq(users.active, true), eq(students.whatsappOptIn, true)));
  const due = rows.filter((student) => Number(student.fee) > Number(student.paid || 0));
  let sent = 0;
  let failed = 0;
  for (let offset = 0; offset < due.length; offset += 5) {
    const batch = due.slice(offset, offset + 5);
    const results = await Promise.all(batch.map(async (student) => {
      try { return await sendTemplate(student, library.name, parsed.data.feeMonth, Number(student.fee) - Number(student.paid || 0)); }
      catch { return false; }
    }));
    sent += results.filter(Boolean).length;
    failed += results.length - results.filter(Boolean).length;
  }
  return json({ sent, failed, eligible: due.length, feeMonth: parsed.data.feeMonth });
};
