import { sql } from 'drizzle-orm';
import {
  bigint, boolean, date, index, integer, numeric, pgSchema, text, timestamp, uniqueIndex,
} from 'drizzle-orm/pg-core';

export const libraryApp = pgSchema('library_app');
const instant = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const users = libraryApp.table('users', {
  id: text('id').primaryKey(),
  role: text('role').notNull(),
  name: text('name').notNull(),
  username: text('username').unique(),
  mobile: text('mobile').unique(),
  passwordHash: text('password_hash').notNull(),
  passwordResetRequired: boolean('password_reset_required').notNull().default(false),
  sessionVersion: integer('session_version').notNull().default(0),
  active: boolean('active').notNull().default(false),
  createdAt: instant('created_at').notNull().defaultNow(),
  email: text('email'),
}, (t) => [
  uniqueIndex('users_email_lower_unique').on(sql`lower(${t.email})`).where(sql`${t.email} is not null`),
]);

export const libraries = libraryApp.table('libraries', {
  id: text('id').primaryKey(),
  adminId: text('admin_id').notNull().references(() => users.id),
  name: text('name').notNull(),
  place: text('place').notNull(),
  seatCount: integer('seat_count').notNull(),
  status: text('status').notNull().default('pending'),
  submittedAt: instant('submitted_at').notNull().defaultNow(),
  reviewedAt: instant('reviewed_at'),
  publicCode: text('public_code'),
  paymentQrData: text('payment_qr_data'),
  subscriptionStatus: text('subscription_status').notNull().default('pending'),
  expiryDate: date('expiry_date', { mode: 'string' }),
  floorCount: integer('floor_count').notNull().default(1),
}, (t) => [uniqueIndex('libraries_public_code_unique').on(t.publicCode).where(sql`${t.publicCode} is not null`), index('libraries_admin_id_idx').on(t.adminId)]);

export const libraryFloors = libraryApp.table('library_floors', {
  id: text('id').primaryKey(),
  libraryId: text('library_id').notNull().references(() => libraries.id),
  floorNumber: integer('floor_number').notNull(),
  floorName: text('floor_name').notNull(),
  seatCount: integer('seat_count').notNull(),
}, (t) => [uniqueIndex('library_floors_number_unique').on(t.libraryId, t.floorNumber)]);

export const subscriptions = libraryApp.table('subscriptions', {
  id: text('id').primaryKey(),
  libraryId: text('library_id').notNull().references(() => libraries.id),
  plan: text('plan').notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  startsOn: date('starts_on', { mode: 'string' }).notNull(),
  endsOn: date('ends_on', { mode: 'string' }).notNull(),
  paymentStatus: text('payment_status').notNull(),
  recordedBy: text('recorded_by').notNull().references(() => users.id),
  createdAt: instant('created_at').notNull().defaultNow(),
  legacyRowid: bigint('legacy_rowid', { mode: 'number' }),
}, (t) => [index('subscriptions_library_created_idx').on(t.libraryId, t.createdAt), index('subscriptions_recorded_by_idx').on(t.recordedBy)]);

export const librarySubscriptionOrders = libraryApp.table('library_subscription_orders', {
  id: text('id').primaryKey(), libraryId: text('library_id').notNull().references(() => libraries.id),
  planId: text('plan_id').notNull(), amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  termMonths: integer('term_months').notNull(), startsOn: date('starts_on', { mode: 'string' }),
  status: text('status').notNull().default('created'), paymentId: text('payment_id'),
  createdAt: instant('created_at').notNull().defaultNow(), paidAt: instant('paid_at'),
}, (t) => [index('library_subscription_orders_library_idx').on(t.libraryId, t.createdAt)]);

export const students = libraryApp.table('students', {
  id: text('id').primaryKey(), userId: text('user_id').notNull().references(() => users.id),
  libraryId: text('library_id').notNull().references(() => libraries.id), seatNumber: integer('seat_number'),
  floorNumber: integer('floor_number').notNull().default(1), aadhaarEncrypted: text('aadhaar_encrypted'), aadhaarLast4: text('aadhaar_last4'),
  parentMobile: text('parent_mobile'), emergencyMobile: text('emergency_mobile'), whatsappOptIn: boolean('whatsapp_opt_in').notNull().default(false),
  seatShift: text('seat_shift').notNull().default('full_day'), fee: numeric('fee', { precision: 12, scale: 2 }).notNull().default('0'),
  status: text('status').notNull().default('pending'), requestedAt: instant('requested_at').notNull().defaultNow(), membershipCode: text('membership_code').unique(),
}, (t) => [index('students_library_seat_status_idx').on(t.libraryId, t.seatNumber, t.status), index('students_user_id_idx').on(t.userId)]);

export const attendance = libraryApp.table('attendance', {
  id: text('id').primaryKey(), studentId: text('student_id').notNull().references(() => students.id),
  libraryId: text('library_id').notNull().references(() => libraries.id), checkInAt: instant('check_in_at').notNull(), checkOutAt: instant('check_out_at'),
}, (t) => [index('attendance_student_checkin_idx').on(t.studentId, t.checkInAt), index('attendance_library_checkin_idx').on(t.libraryId, t.checkInAt)]);

export const notices = libraryApp.table('notices', {
  id: text('id').primaryKey(), libraryId: text('library_id').notNull().references(() => libraries.id),
  studentId: text('student_id').references(() => students.id), title: text('title').notNull(), message: text('message').notNull(), createdAt: instant('created_at').notNull().defaultNow(),
}, (t) => [index('notices_library_created_idx').on(t.libraryId, t.createdAt), index('notices_student_idx').on(t.studentId)]);

export const refreshTokens = libraryApp.table('refresh_tokens', {
  id: text('id').primaryKey(), userId: text('user_id').notNull().references(() => users.id),
  expiresAt: integer('expires_at').notNull(), revoked: boolean('revoked').notNull().default(false),
}, (t) => [index('refresh_tokens_user_idx').on(t.userId, t.expiresAt)]);

export const pinResets = libraryApp.table('pin_resets', {
  id: text('id').primaryKey(), userId: text('user_id').notNull().references(() => users.id),
  requestedAt: instant('requested_at').notNull().defaultNow(), status: text('status').notNull().default('pending'),
}, (t) => [index('pin_resets_user_status_idx').on(t.userId, t.status)]);

export const feePayments = libraryApp.table('fee_payments', {
  id: text('id').primaryKey(), studentId: text('student_id').notNull().references(() => students.id),
  libraryId: text('library_id').notNull().references(() => libraries.id), amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  feeMonth: text('fee_month').notNull(), paidOn: date('paid_on', { mode: 'string' }).notNull(), note: text('note').notNull().default(''),
  recordedBy: text('recorded_by').notNull().references(() => users.id), createdAt: instant('created_at').notNull().defaultNow(),
}, (t) => [uniqueIndex('fee_payments_student_month_unique').on(t.studentId, t.feeMonth), index('fees_library_month_idx').on(t.libraryId, t.feeMonth), index('fees_recorded_by_idx').on(t.recordedBy)]);

export const expenses = libraryApp.table('expenses', {
  id: text('id').primaryKey(), libraryId: text('library_id').notNull().references(() => libraries.id),
  title: text('title').notNull(), category: text('category').notNull(), amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  spentOn: date('spent_on', { mode: 'string' }).notNull(), note: text('note').notNull().default(''),
  recordedBy: text('recorded_by').notNull().references(() => users.id), createdAt: instant('created_at').notNull().defaultNow(),
}, (t) => [index('expenses_library_spent_idx').on(t.libraryId, t.spentOn), index('expenses_recorded_by_idx').on(t.recordedBy)]);

export const pushDevices = libraryApp.table('push_devices', {
  id: text('id').primaryKey(), userId: text('user_id').notNull().references(() => users.id), expoPushToken: text('expo_push_token').notNull().unique(),
  platform: text('platform').notNull(), active: boolean('active').notNull().default(true), updatedAt: instant('updated_at').notNull().defaultNow(),
}, (t) => [index('push_devices_user_active_idx').on(t.userId, t.active)]);

export const userAlerts = libraryApp.table('user_alerts', {
  id: text('id').primaryKey(), recipientId: text('recipient_id').notNull().references(() => users.id), libraryId: text('library_id').references(() => libraries.id),
  kind: text('kind').notNull(), title: text('title').notNull(), body: text('body').notNull(), eventKey: text('event_key').notNull().unique(),
  dataJson: text('data_json').notNull().default('{}'), readAt: instant('read_at'), pushStatus: text('push_status').notNull().default('pending'), createdAt: instant('created_at').notNull().defaultNow(),
}, (t) => [index('alerts_recipient_created_idx').on(t.recipientId, t.createdAt), index('alerts_library_idx').on(t.libraryId)]);

export const privacyConsents = libraryApp.table('privacy_consents', {
  id: text('id').primaryKey(), userId: text('user_id').references(() => users.id), subjectMobile: text('subject_mobile'),
  consentType: text('consent_type').notNull(), policyVersion: text('policy_version').notNull(), grantedAt: instant('granted_at').notNull().defaultNow(),
}, (t) => [index('privacy_consents_user_idx').on(t.userId)]);

export const dataDeletionRequests = libraryApp.table('data_deletion_requests', {
  id: text('id').primaryKey(), userId: text('user_id').notNull().references(() => users.id), libraryId: text('library_id').notNull().references(() => libraries.id),
  status: text('status').notNull().default('pending'), createdAt: instant('created_at').notNull().defaultNow(), reviewedAt: instant('reviewed_at'),
}, (t) => [index('deletion_requests_library_status_idx').on(t.libraryId, t.status), index('deletion_requests_user_idx').on(t.userId)]);

export const feePaymentSubmissions = libraryApp.table('fee_payment_submissions', {
  id: text('id').primaryKey(), studentId: text('student_id').notNull().references(() => students.id), libraryId: text('library_id').notNull().references(() => libraries.id),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(), feeMonth: text('fee_month').notNull(), receiptDataUrl: text('receipt_data_url').notNull(),
  status: text('status').notNull().default('pending'), submittedAt: instant('submitted_at').notNull().defaultNow(), reviewedAt: instant('reviewed_at'), reviewedBy: text('reviewed_by').references(() => users.id),
}, (t) => [index('fee_submissions_library_status_submitted_idx').on(t.libraryId, t.status, t.submittedAt), index('fee_submissions_student_month_idx').on(t.studentId, t.feeMonth)]);
