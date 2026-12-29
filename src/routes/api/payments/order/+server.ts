import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { env } from '$env/dynamic/private';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db/client';
import { libraries, librarySubscriptionOrders } from '$lib/server/db/schema';
import { razorpayClient } from '$lib/server/payments';
import type { RequestHandler } from './$types';

const orderSchema = z.object({ planId: z.literal('basic') });
const amountRupees = Number(env.PAYMENT_BASIC_AMOUNT_INR || 1);

export const POST: RequestHandler = async ({ request, locals }) => {
  if (!locals.user || locals.user.role !== 'library_admin') error(403, 'Library administrator access is required.');
  const input = orderSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) error(400, 'Select a valid subscription plan.');
  const library = await db.query.libraries.findFirst({ where: eq(libraries.adminId, locals.user.sub) });
  if (!library) error(404, 'Library account not found.');
  if (!Number.isSafeInteger(Math.round(amountRupees * 100)) || amountRupees < 1) error(500, 'Subscription price is not configured.');
  const order = await razorpayClient().orders.create({ amount: Math.round(amountRupees * 100), currency: 'INR', receipt: crypto.randomUUID().replaceAll('-', '').slice(0, 32), notes: { libraryId: library.id, planId: input.data.planId } });
  await db.insert(librarySubscriptionOrders).values({ id: order.id, libraryId: library.id, planId: input.data.planId, amount: String(amountRupees), termMonths: 1, startsOn: new Date().toISOString().slice(0, 10), status: 'created' });
  return json({ applicationId: library.id, orderId: order.id, amount: order.amount, currency: order.currency, keyId: env.RAZORPAY_KEY_ID, plan: 'Basic', termMonths: 1 }, { status: 201 });
};
