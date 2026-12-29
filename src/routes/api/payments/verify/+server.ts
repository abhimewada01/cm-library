import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { env } from '$env/dynamic/private';
import { db } from '$lib/server/db/client';
import { libraries, librarySubscriptionOrders, subscriptions } from '$lib/server/db/schema';
import { razorpayClient } from '$lib/server/payments';
import type { RequestHandler } from './$types';

const verification = z.object({ applicationId: z.string().uuid(), razorpay_order_id: z.string().min(10), razorpay_payment_id: z.string().min(10), razorpay_signature: z.string().regex(/^[\da-f]{64}$/i) });
const addMonth = (date: Date) => { const next = new Date(date); next.setUTCMonth(next.getUTCMonth() + 1); return next.toISOString().slice(0, 10); };

export const POST: RequestHandler = async ({ request, locals }) => {
  if (!locals.user || locals.user.role !== 'library_admin') error(403, 'Library administrator access is required.');
  const input = verification.safeParse(await request.json().catch(() => null));
  if (!input.success) error(400, 'Payment verification details are invalid.');
  if (!env.RAZORPAY_KEY_SECRET) error(503, 'Razorpay is not configured.');
  const order = await db.query.librarySubscriptionOrders.findFirst({ where: and(eq(librarySubscriptionOrders.id, input.data.razorpay_order_id), eq(librarySubscriptionOrders.libraryId, input.data.applicationId)) });
  if (!order || order.libraryId !== input.data.applicationId) error(404, 'Subscription order was not found.');
  const owner = await db.query.libraries.findFirst({ where: and(eq(libraries.id, order.libraryId), eq(libraries.adminId, locals.user.sub)) });
  if (!owner) error(403, 'You cannot confirm payment for this library.');
  const expectedSignature = createHmac('sha256', env.RAZORPAY_KEY_SECRET).update(`${input.data.razorpay_order_id}|${input.data.razorpay_payment_id}`).digest();
  const suppliedSignature = Buffer.from(input.data.razorpay_signature, 'hex');
  if (suppliedSignature.length !== expectedSignature.length || !timingSafeEqual(expectedSignature, suppliedSignature)) error(400, 'Payment signature did not verify.');
  if (order.status === 'paid' && order.paymentId === input.data.razorpay_payment_id) {
    const library = await db.query.libraries.findFirst({ where: eq(libraries.id, order.libraryId) });
    return json({ status: 'paid', libraryId: order.libraryId, expiryDate: library?.expiryDate });
  }
  let payment = await razorpayClient().payments.fetch(input.data.razorpay_payment_id);
  const expectedAmount = Math.round(Number(order.amount) * 100);
  if (payment.order_id !== order.id || payment.amount !== expectedAmount || payment.currency !== 'INR') error(409, 'Payment does not match the subscription order.');
  if (payment.status === 'authorized') payment = await razorpayClient().payments.capture(input.data.razorpay_payment_id, expectedAmount, 'INR');
  if (payment.status !== 'captured') error(409, 'Razorpay has not captured this payment yet.');
  const today = new Date().toISOString().slice(0, 10);
  const expiryDate = addMonth(new Date(`${today}T12:00:00.000Z`));
  await db.transaction(async (tx) => {
    const updated = await tx.update(librarySubscriptionOrders).set({ status: 'paid', paymentId: payment.id, paidAt: new Date() }).where(and(eq(librarySubscriptionOrders.id, order.id), eq(librarySubscriptionOrders.status, 'created'))).returning({ id: librarySubscriptionOrders.id });
    if (!updated.length) throw new Error('Payment order was already processed.');
    await tx.insert(subscriptions).values({ id: crypto.randomUUID(), libraryId: order.libraryId, plan: 'Basic', amount: order.amount, startsOn: today, endsOn: expiryDate, paymentStatus: 'paid', recordedBy: (await tx.query.libraries.findFirst({ where: eq(libraries.id, order.libraryId) }))!.adminId });
    await tx.update(libraries).set({ subscriptionStatus: 'active', expiryDate }).where(eq(libraries.id, order.libraryId));
  });
  return json({ status: 'paid', libraryId: order.libraryId, expiryDate });
};
