import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { z } from 'zod';
import QRCode from 'qrcode';
import { MongoClient } from 'mongodb';
import Razorpay from 'razorpay';

const port = Number(process.env.PORT || process.env.API_PORT || 4000);
const dbPath = resolve(process.env.DB_PATH || 'server/data/library.sqlite');
mkdirSync(dirname(dbPath), { recursive: true });
class SQLiteDatabase {
  currentBatch = null;
  close() {}
  call(action, sql, params = []) {
    const result = spawnSync(process.env.PYTHON || 'python', [resolve('server/sqlite_bridge.py'), dbPath], {
      input: JSON.stringify(action === 'batch' ? { action, statements: sql } : { action, sql, params }), encoding: 'utf8', windowsHide: true,
    });
    if (result.error || result.status !== 0) throw new Error(`SQLite operation failed: ${result.stderr || result.error?.message || 'Python SQLite error'}`);
    return result.stdout.trim() ? JSON.parse(result.stdout) : null;
  }
  pragma() { return this; }
  exec(sql) { this.call('exec', sql); }
  prepare(sql) { return { run: (...params) => { if(this.currentBatch){this.currentBatch.push({sql,params});return {changes:1};}return this.call('run', sql, params); }, get: (...params) => this.call('get', sql, params), all: (...params) => this.call('all', sql, params) }; }
  transaction(fn) { return (...args) => { const commands=[];this.currentBatch=commands;try{const result=fn(...args);this.currentBatch=null;this.call('batch',commands);return result;}catch(error){this.currentBatch=null;throw error;} }; }
}
const db = new SQLiteDatabase();
db.exec(`
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('super_admin','library_admin','student')), name TEXT NOT NULL, username TEXT UNIQUE, mobile TEXT UNIQUE, email TEXT UNIQUE, password_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS libraries(id TEXT PRIMARY KEY, public_code TEXT, admin_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL, place TEXT NOT NULL, seat_count INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', subscription_status TEXT NOT NULL DEFAULT 'pending', expiry_date TEXT, submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, reviewed_at TEXT);
CREATE TABLE IF NOT EXISTS subscriptions(id TEXT PRIMARY KEY, library_id TEXT NOT NULL REFERENCES libraries(id), plan TEXT NOT NULL, amount REAL NOT NULL, starts_on TEXT NOT NULL, ends_on TEXT NOT NULL, payment_status TEXT NOT NULL, recorded_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, razorpay_order_id TEXT, razorpay_payment_id TEXT);
CREATE TABLE IF NOT EXISTS library_subscription_orders(id TEXT PRIMARY KEY, library_id TEXT NOT NULL REFERENCES libraries(id), plan_id TEXT NOT NULL, amount REAL NOT NULL, term_months INTEGER NOT NULL, starts_on TEXT, status TEXT NOT NULL DEFAULT 'created', payment_id TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, paid_at TEXT);
CREATE TABLE IF NOT EXISTS students(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), library_id TEXT NOT NULL REFERENCES libraries(id), seat_number INTEGER, seat_shift TEXT NOT NULL DEFAULT 'full_day' CHECK(seat_shift IN ('full_day','first_half','second_half')), fee REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending', requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, membership_code TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS attendance(id TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id), library_id TEXT NOT NULL REFERENCES libraries(id), check_in_at TEXT NOT NULL, check_out_at TEXT);
CREATE TABLE IF NOT EXISTS notices(id TEXT PRIMARY KEY, library_id TEXT NOT NULL REFERENCES libraries(id), title TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS refresh_tokens(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS pin_resets(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, status TEXT NOT NULL DEFAULT 'pending');
CREATE TABLE IF NOT EXISTS fee_payments(id TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id), library_id TEXT NOT NULL REFERENCES libraries(id), amount REAL NOT NULL, fee_month TEXT NOT NULL, paid_on TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', recorded_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(student_id,fee_month));
CREATE TABLE IF NOT EXISTS expenses(id TEXT PRIMARY KEY, library_id TEXT NOT NULL REFERENCES libraries(id), title TEXT NOT NULL, category TEXT NOT NULL, amount REAL NOT NULL, spent_on TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', recorded_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS push_devices(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expo_push_token TEXT NOT NULL UNIQUE, platform TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS user_alerts(id TEXT PRIMARY KEY, recipient_id TEXT NOT NULL REFERENCES users(id), library_id TEXT REFERENCES libraries(id), kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, event_key TEXT NOT NULL UNIQUE, data_json TEXT NOT NULL DEFAULT '{}', read_at TEXT, push_status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS privacy_consents(id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id), subject_mobile TEXT, consent_type TEXT NOT NULL, policy_version TEXT NOT NULL, granted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS data_deletion_requests(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), library_id TEXT NOT NULL REFERENCES libraries(id), status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, reviewed_at TEXT);
CREATE TABLE IF NOT EXISTS fee_payment_submissions(id TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id), library_id TEXT NOT NULL REFERENCES libraries(id), amount REAL NOT NULL, fee_month TEXT NOT NULL, receipt_data_url TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')), submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, reviewed_at TEXT, reviewed_by TEXT REFERENCES users(id));
`);
const mongoUri = process.env.MONGODB_URI?.trim();
const mongoClient = mongoUri ? new MongoClient(mongoUri, { serverSelectionTimeoutMS: 10000 }) : null;
let mongoCredentials;
async function connectCredentialStore() {
  if (!mongoClient) {
    console.warn('MONGODB_URI is not set; authentication is using the local SQLite credential fallback.');
    return;
  }
  await mongoClient.connect();
  const database = mongoClient.db(process.env.MONGODB_DB || 'cm_library');
  mongoCredentials = database.collection('auth_credentials');
  await mongoCredentials.createIndex({ userId: 1 }, { unique: true });
  for (const field of ['username', 'mobile', 'email']) {
    await mongoCredentials.createIndex({ [field]: 1 }, { unique: true, partialFilterExpression: { [field]: { $type: 'string' } } });
  }
  // Preserve existing Mongo password hashes; copy SQL login identifiers and hashes for missing credentials.
  for (const user of db.prepare('SELECT id,role,username,mobile,email,password_hash FROM users').all()) {
    await ensureCredential(user.id);
  }
  console.log('MongoDB authentication connected; SQL login accounts were migrated without overwriting existing Mongo password hashes.');
}
function credentialIdentity(user) {
  const set = { role: user.role, updatedAt: new Date() };
  const unset = {};
  for (const field of ['username', 'mobile', 'email']) {
    const value = typeof user[field] === 'string' && user[field].trim() ? user[field].trim() : null;
    if (value) set[field] = field === 'username' || field === 'email' ? value.toLowerCase() : value;
    else unset[field] = '';
  }
  return { set, unset };
}
async function findCredential(identifier) {
  if (!mongoCredentials) {
    const user = db.prepare('SELECT * FROM users WHERE lower(username)=lower(?) OR mobile=? OR lower(email)=lower(?)').get(identifier, identifier, identifier);
    return user ? { user, passwordHash: user.password_hash } : null;
  }
  const normalized = identifier.trim().toLowerCase();
  const credential = await mongoCredentials.findOne({ $or: [{ username: normalized }, { email: normalized }, { mobile: identifier }] });
  if (!credential) return null;
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(credential.userId);
  return user ? { user, passwordHash: credential.passwordHash } : null;
}
async function readPasswordHash(user) {
  if (!mongoCredentials) return user?.password_hash;
  const credential = await mongoCredentials.findOne({ userId: user.id }, { projection: { passwordHash: 1 } });
  return credential?.passwordHash;
}
async function writePasswordHash(userId, passwordHash) {
  if (mongoCredentials) await mongoCredentials.updateOne({ userId }, { $set: { passwordHash, updatedAt: new Date() } }, { upsert: true });
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(passwordHash, userId);
}
async function ensureCredential(userId) {
  if (!mongoCredentials) return;
  const user = db.prepare('SELECT id,role,username,mobile,email,password_hash FROM users WHERE id=?').get(userId);
  if (!user) throw new Error('Cannot create MongoDB credentials for a missing user profile.');
  const { set, unset } = credentialIdentity(user);
  await mongoCredentials.updateOne({ userId }, { $set: set, $unset: unset, $setOnInsert: { passwordHash: user.password_hash, createdAt: new Date() } }, { upsert: true });
}
try { db.exec('ALTER TABLE libraries ADD COLUMN payment_qr_data TEXT'); } catch (error) { if (!String(error.message).includes('duplicate column name')) throw error; }
try { db.exec('ALTER TABLE users ADD COLUMN email TEXT'); } catch (error) { if (!String(error.message).includes('duplicate column name')) throw error; }
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users(lower(email)) WHERE email IS NOT NULL');
try { db.exec('ALTER TABLE notices ADD COLUMN student_id TEXT REFERENCES students(id)'); } catch (error) { if (!String(error.message).includes('duplicate column name')) throw error; }
try { db.exec('ALTER TABLE libraries ADD COLUMN public_code TEXT'); } catch (error) { if (!String(error.message).includes('duplicate column name')) throw error; }
try { db.exec("ALTER TABLE libraries ADD COLUMN subscription_status TEXT NOT NULL DEFAULT 'pending'"); } catch (error) { if (!String(error.message).includes('duplicate column name')) throw error; }
try { db.exec('ALTER TABLE libraries ADD COLUMN expiry_date TEXT'); } catch (error) { if (!String(error.message).includes('duplicate column name')) throw error; }
try { db.exec('ALTER TABLE library_subscription_orders ADD COLUMN starts_on TEXT'); } catch (error) { if (!String(error.message).includes('duplicate column name')) throw error; }
try { db.exec('ALTER TABLE subscriptions ADD COLUMN razorpay_order_id TEXT'); } catch (error) { if (!String(error.message).includes('duplicate column name')) throw error; }
try { db.exec('ALTER TABLE subscriptions ADD COLUMN razorpay_payment_id TEXT'); } catch (error) { if (!String(error.message).includes('duplicate column name')) throw error; }
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_razorpay_order_id ON subscriptions(razorpay_order_id) WHERE razorpay_order_id IS NOT NULL');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_razorpay_payment_id ON subscriptions(razorpay_payment_id) WHERE razorpay_payment_id IS NOT NULL');
db.exec(`UPDATE libraries SET expiry_date=(SELECT s.ends_on FROM subscriptions s WHERE s.library_id=libraries.id ORDER BY s.created_at DESC,s.rowid DESC LIMIT 1),
  subscription_status=CASE WHEN EXISTS(SELECT 1 FROM subscriptions s WHERE s.library_id=libraries.id AND s.id=(SELECT latest.id FROM subscriptions latest WHERE latest.library_id=libraries.id ORDER BY latest.created_at DESC,latest.rowid DESC LIMIT 1) AND s.payment_status='paid' AND s.ends_on>=date('now','+5 hours','+30 minutes')) THEN 'active'
  WHEN EXISTS(SELECT 1 FROM subscriptions s WHERE s.library_id=libraries.id AND s.id=(SELECT latest.id FROM subscriptions latest WHERE latest.library_id=libraries.id ORDER BY latest.created_at DESC,latest.rowid DESC LIMIT 1) AND s.payment_status='paid') THEN 'expired' ELSE 'pending' END
  WHERE subscription_status='pending' AND EXISTS(SELECT 1 FROM subscriptions s WHERE s.library_id=libraries.id)`);
try { db.exec("ALTER TABLE students ADD COLUMN seat_shift TEXT NOT NULL DEFAULT 'full_day' CHECK(seat_shift IN ('full_day','first_half','second_half'))"); } catch (error) { if (!String(error.message).includes('duplicate column name')) throw error; }
db.exec(`
CREATE TRIGGER IF NOT EXISTS trg_students_seat_shift_insert BEFORE INSERT ON students
WHEN NEW.status='approved' AND NEW.seat_number IS NOT NULL AND EXISTS (
  SELECT 1 FROM students existing WHERE existing.library_id=NEW.library_id AND existing.seat_number=NEW.seat_number AND existing.status='approved'
    AND (NEW.seat_shift='full_day' OR existing.seat_shift='full_day' OR NEW.seat_shift=existing.seat_shift)
)
BEGIN SELECT RAISE(ABORT,'SEAT_SLOT_TAKEN'); END;
CREATE TRIGGER IF NOT EXISTS trg_students_seat_shift_update BEFORE UPDATE OF library_id,seat_number,seat_shift,status ON students
WHEN NEW.status='approved' AND NEW.seat_number IS NOT NULL AND EXISTS (
  SELECT 1 FROM students existing WHERE existing.id<>NEW.id AND existing.library_id=NEW.library_id AND existing.seat_number=NEW.seat_number AND existing.status='approved'
    AND (NEW.seat_shift='full_day' OR existing.seat_shift='full_day' OR NEW.seat_shift=existing.seat_shift)
)
BEGIN SELECT RAISE(ABORT,'SEAT_SLOT_TAKEN'); END;
`);
db.exec('CREATE INDEX IF NOT EXISTS idx_students_library_seat_status ON students(library_id,seat_number,status)');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_libraries_public_code ON libraries(public_code)');
const createLibraryCode = () => `GL-${String(randomBytes(4).readUInt32BE(0) % 900000 + 100000)}`;
for (const library of db.prepare('SELECT id FROM libraries WHERE public_code IS NULL').all()) db.prepare('UPDATE libraries SET public_code=? WHERE id=?').run(createLibraryCode(), library.id);

const secret = Buffer.from(process.env.JWT_SECRET || '');
if (secret.length < 32) throw new Error('Set JWT_SECRET to a random value with at least 32 characters in .env');
const app = express();
// Render terminates TLS and forwards one trusted proxy hop. This also lets
// express-rate-limit safely derive client IPs from X-Forwarded-For.
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({contentSecurityPolicy:{directives:{
  ...helmet.contentSecurityPolicy.getDefaultDirectives(),
  'script-src':["'self'",'https://checkout.razorpay.com'],
  'frame-src':["'self'",'https://checkout.razorpay.com','https://api.razorpay.com'],
  'connect-src':["'self'",'https://checkout.razorpay.com','https://api.razorpay.com'],
}}}));
app.use(cors({ origin: process.env.CORS_ORIGIN?.split(',').map((x) => x.trim()) || true }));
app.use(compression());
app.get('/v1/payments/razorpay/webhook',(_req,res)=>res.json({ok:true,configured:Boolean(process.env.RAZORPAY_WEBHOOK_SECRET?.trim()),message:'Razorpay webhook endpoint is live. Razorpay sends signed POST events to this URL.'}));
app.post('/v1/payments/razorpay/webhook',express.raw({type:'application/json'}),(req,res)=>{
  const webhookSecret=process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if(!webhookSecret)return res.status(503).json({message:'Razorpay webhook is not configured.'});
  const signature=String(req.headers['x-razorpay-signature']||'');
  if(!Buffer.isBuffer(req.body)||! /^[\da-f]{64}$/i.test(signature))return res.status(400).end();
  const expected=createHmac('sha256',webhookSecret).update(req.body).digest();
  const provided=Buffer.from(signature,'hex');
  if(provided.length!==expected.length||!timingSafeEqual(expected,provided))return res.status(400).end();
  let event;try{event=JSON.parse(req.body.toString('utf8'));}catch{return res.status(400).end();}
  if(event.event==='payment.captured'){
    const payment=event.payload?.payment?.entity;
    if(payment?.status!=='captured'||!payment?.order_id||!payment?.id||!activateLibrarySubscription(payment.order_id,payment.id,payment.amount,payment.currency))return res.status(404).json({message:'Subscription order not found or payment details do not match.'});
  }
  return res.status(200).json({received:true});
});
app.use(express.json({ limit: '8mb' }));
app.use(express.static(resolve('web-build'), {
  index: false,
  setHeaders(res, filePath) {
    if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
    else if (filePath.includes('_expo\\static\\')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  },
}));
app.use('/v1/auth', rateLimit({ windowMs: 15 * 60_000, limit: 50, standardHeaders: 'draft-8', legacyHeaders: false }));

const sendError = (res, status, message, code) => res.status(status).json({ message, code });
function seatShiftTaken(libraryId, seatNumber, seatShift, excludeStudentId = null) {
  return Boolean(db.prepare(`SELECT 1 FROM students WHERE library_id=? AND seat_number=? AND status='approved' AND (? IS NULL OR id<>?)
    AND (?='full_day' OR seat_shift='full_day' OR seat_shift=?) LIMIT 1`).get(libraryId,seatNumber,excludeStudentId,excludeStudentId,seatShift,seatShift));
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const id = () => randomUUID();
const person = (u) => ({ id: u.id, name: u.name, username: u.username, mobile: u.mobile, email: u.email || undefined });
const LIBRARY_PLANS = {
  basic: { name: 'Basic', amount: 1, termMonths: 1 },
};
function razorpayCredentials() {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  return keyId && keySecret ? { keyId, keySecret } : null;
}
function createRazorpayClient({ keyId, keySecret }) {
  const client = new Razorpay({ key_id: keyId, key_secret: keySecret });
  const testOrigin = process.env.NODE_ENV === 'test' ? process.env.RAZORPAY_TEST_API_ORIGIN : undefined;
  if (testOrigin) {
    const target = new URL(testOrigin);
    if (target.protocol !== 'http:' || !['127.0.0.1', 'localhost', '::1'].includes(target.hostname)) {
      throw new Error('RAZORPAY_TEST_API_ORIGIN must be a local HTTP test server.');
    }
    client.api.rq.defaults.baseURL = target.origin;
  }
  return client;
}
async function createRazorpayOrder({ keyId, keySecret }, { amount, receipt, notes }) {
  const paise = Math.round(amount * 100);
  if (!Number.isSafeInteger(paise) || paise < 100) {
    const error = new Error('Payment amount must be at least ₹1.');
    error.statusCode = 400;
    throw error;
  }
  try {
    const client = createRazorpayClient({ keyId, keySecret });
    return await client.orders.create({ amount: paise, currency: 'INR', receipt, notes });
  } catch (cause) {
    const status = Number(cause?.statusCode) === 401 ? 401 : 500;
    console.error('Razorpay order creation failed:', status, cause?.error?.code || 'gateway_error');
    const error = new Error(status === 401 ? 'Razorpay credentials were rejected.' : 'Razorpay could not create the payment order. Please try again.');
    error.statusCode = status;
    throw error;
  }
}
function addMonthsIso(dateIso, months) {
  const date = new Date(`${dateIso}T12:00:00.000Z`);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString().slice(0, 10);
}
function addDaysIso(dateIso, days) {
  const date=new Date(`${dateIso}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate()+days);
  return date.toISOString().slice(0,10);
}
function activateLibrarySubscription(orderId,paymentId,amount,currency) {
  const order=db.prepare('SELECT * FROM library_subscription_orders WHERE id=?').get(orderId);
  if(!order||Number(amount)!==Math.round(order.amount*100)||currency!=='INR')return false;
  let newlyPaid=false;
  const tx=db.transaction(()=>{
    const latest=db.prepare('SELECT status,payment_id FROM library_subscription_orders WHERE id=?').get(orderId);
    if(latest?.status==='paid')return latest.payment_id===paymentId;
    if(latest?.status!=='created')return false;
    const startsOn=order.starts_on||indiaDate(),endsOn=addMonthsIso(startsOn,order.term_months);
    const adminId=db.prepare('SELECT admin_id FROM libraries WHERE id=?').get(order.library_id)?.admin_id;
    if(!adminId)return false;
    db.prepare("INSERT INTO subscriptions(id,library_id,plan,amount,starts_on,ends_on,payment_status,recorded_by,razorpay_order_id,razorpay_payment_id) VALUES(?,?,?,?,?,?,'paid',?,?,?)").run(id(),order.library_id,LIBRARY_PLANS[order.plan_id].name,order.amount,startsOn,endsOn,adminId,orderId,paymentId);
    db.prepare("UPDATE libraries SET status='approved',subscription_status='active',expiry_date=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=?").run(endsOn,order.library_id);
    db.prepare('UPDATE users SET active=1 WHERE id=?').run(adminId);
    db.prepare("UPDATE library_subscription_orders SET status='paid',payment_id=?,paid_at=CURRENT_TIMESTAMP WHERE id=?").run(paymentId,orderId);
    newlyPaid=true;
    return true;
  });
  let activated;
  try { activated=tx(); }
  catch(error) {
    if(String(error?.message||'').includes('UNIQUE constraint failed: subscriptions.razorpay_order_id')||String(error?.message||'').includes('UNIQUE constraint failed: subscriptions.razorpay_payment_id'))return false;
    throw error;
  }
  if(activated&&newlyPaid){
    const library=db.prepare('SELECT name,place,expiry_date AS expiryDate FROM libraries WHERE id=?').get(order.library_id);
    const amountLabel=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(order.amount);
    for(const admin of db.prepare("SELECT id FROM users WHERE role='super_admin' AND active=1").all())createAlert({recipientId:admin.id,libraryId:order.library_id,kind:'library_subscription_paid',title:'New library subscription paid',body:`${library?.name||'A library'}${library?.place?` (${library.place})`:''} paid ${amountLabel} for the ${LIBRARY_PLANS[order.plan_id].name} plan. Subscription is active through ${library?.expiryDate||''}.`,eventKey:`library-subscription-paid:${orderId}:${admin.id}`,data:{libraryId:order.library_id,orderId,paymentId,planId:order.plan_id,amount:order.amount}});
  }
  return activated;
}

async function deliverPush(alert) {
  const devices = db.prepare('SELECT expo_push_token FROM push_devices WHERE user_id=? AND active=1').all(alert.recipient_id);
  if (!devices.length) { db.prepare("UPDATE user_alerts SET push_status='no_device' WHERE id=?").run(alert.id); return; }
  for (const device of devices) {
    try {
      const headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
      if (process.env.EXPO_PUSH_ACCESS_TOKEN) headers.Authorization = `Bearer ${process.env.EXPO_PUSH_ACCESS_TOKEN}`;
      const response = await fetch('https://exp.host/--/api/v2/push/send', { method: 'POST', headers, body: JSON.stringify({ to: device.expo_push_token, title: alert.title, body: alert.body, sound: 'default', data: { alertId: alert.id, kind: alert.kind } }) });
      const payload = await response.json().catch(() => null);
      const ticket = Array.isArray(payload?.data) ? payload.data[0] : payload?.data;
      if (!response.ok || ticket?.status !== 'ok') {
        db.prepare("UPDATE user_alerts SET push_status='failed' WHERE id=?").run(alert.id);
        if (ticket?.details?.error === 'DeviceNotRegistered') db.prepare('UPDATE push_devices SET active=0 WHERE expo_push_token=?').run(device.expo_push_token);
      } else db.prepare("UPDATE user_alerts SET push_status='sent' WHERE id=?").run(alert.id);
    } catch (error) {
      console.error('Push delivery failed:', error.message);
      db.prepare("UPDATE user_alerts SET push_status='failed' WHERE id=?").run(alert.id);
    }
  }
}

function createAlert({ recipientId, libraryId = null, kind, title, body, eventKey, data = {} }) {
  const alertId = id();
  const result = db.prepare('INSERT OR IGNORE INTO user_alerts(id,recipient_id,library_id,kind,title,body,event_key,data_json) VALUES(?,?,?,?,?,?,?,?)').run(alertId, recipientId, libraryId, kind, title, body, eventKey, JSON.stringify(data));
  if (!result.changes) return null;
  const alert = db.prepare('SELECT * FROM user_alerts WHERE id=?').get(alertId);
  void deliverPush(alert);
  return alert;
}

async function issueTokens(user) {
  const now = Math.floor(Date.now() / 1000);
  const accessToken = await new SignJWT({ role: user.role }).setProtectedHeader({ alg: 'HS256' }).setSubject(user.id).setIssuedAt(now).setExpirationTime('20m').sign(secret);
  const refreshId = id();
  const refreshToken = await new SignJWT({ jti: refreshId, type: 'refresh' }).setProtectedHeader({ alg: 'HS256' }).setSubject(user.id).setIssuedAt(now).setExpirationTime('30d').sign(secret);
  db.prepare('INSERT INTO refresh_tokens(id,user_id,expires_at) VALUES(?,?,?)').run(refreshId, user.id, now + 30 * 86400);
  return { accessToken, refreshToken };
}
const tokenUser = wrap(async (req, res, next) => {
  const value = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!value) return sendError(res, 401, 'Sign in to continue.', 'AUTH_REQUIRED');
  try {
    const { payload } = await jwtVerify(value, secret);
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(payload.sub);
    if (!user || !user.active) return sendError(res, 403, 'This account is not active.', 'ACCOUNT_INACTIVE');
    user.password_hash = await readPasswordHash(user);
    if (!user.password_hash) return sendError(res, 503, 'Account credentials are unavailable. Contact your administrator.', 'CREDENTIALS_UNAVAILABLE');
    if (user.role === 'library_admin') {
      const library = db.prepare('SELECT subscription_status,expiry_date FROM libraries WHERE admin_id=?').get(user.id);
      const subscriptionActive = library?.subscription_status === 'active' && library.expiry_date && library.expiry_date >= indiaDate();
      const statusOnlyRoutes = new Set(['/v1/auth/session','/v1/auth/logout','/v1/admin/dashboard','/v1/admin/subscriptions/checkout-order']);
      if (!subscriptionActive && !statusOnlyRoutes.has(req.path)) return sendError(res,403,'Your library subscription is expired. Check its status in the app and renew on the website.','SUBSCRIPTION_EXPIRED');
    }
    req.user = user; next();
  } catch { return sendError(res, 401, 'Your session expired. Please sign in again.', 'TOKEN_INVALID'); }
});
const roles = (...allowed) => (req, res, next) => allowed.includes(req.user.role) ? next() : sendError(res, 403, 'You do not have permission for this action.', 'FORBIDDEN');
const schema = (shape, req, res) => { const result = shape.safeParse(req.body); if (!result.success) { sendError(res, 400, result.error.issues[0]?.message || 'Check the submitted details.', 'VALIDATION_ERROR'); return null; } return result.data; };

app.get('/v1/health', (_req, res) => res.json({ status: 'ok', service: 'CM Library API', authenticationStore: mongoCredentials ? 'mongodb' : 'sqlite-fallback' }));

app.post('/v1/auth/login', wrap(async (req, res) => {
  const data = schema(z.object({ identifier: z.string().trim().min(1), pin: z.string().min(1) }), req, res); if (!data) return;
  const matched = await findCredential(data.identifier);
  const user = matched?.user;
  if (!user || !matched.passwordHash || !(await bcrypt.compare(data.pin, matched.passwordHash))) return sendError(res, 401, 'Username, mobile/email or password/PIN is incorrect.', 'INVALID_CREDENTIALS');
  if (!user.active) {
    const application = db.prepare('SELECT status FROM libraries WHERE admin_id=?').get(user.id);
    if (user.role === 'library_admin') return sendError(res, 403, application?.status === 'rejected' ? 'Library application was not approved. Contact Super Admin.' : 'Library application is awaiting Super Admin approval.', application?.status === 'rejected' ? 'APPLICATION_REJECTED' : 'APPLICATION_PENDING');
    return sendError(res, 403, 'Student registration is awaiting library approval.', 'STUDENT_PENDING');
  }
  const tokens = await issueTokens(user);
  let account;
  if (user.role === 'student') {
    account = db.prepare(`SELECT s.id, u.name, u.mobile, s.seat_number AS seatNumber, s.seat_shift AS seatShift, l.name AS libraryName, l.place AS libraryAddress FROM students s JOIN users u ON u.id=s.user_id JOIN libraries l ON l.id=s.library_id WHERE u.id=?`).get(user.id);
  } else if (user.role === 'library_admin') {
    const library=db.prepare('SELECT id,subscription_status AS subscriptionStatus,expiry_date AS expiryDate FROM libraries WHERE admin_id=?').get(user.id);
    if(library.subscriptionStatus==='active'&&library.expiryDate&&library.expiryDate<indiaDate())library.subscriptionStatus='expired';
    account = { ...person(user), libraryId: library.id, libraryStatus: 'active', subscriptionStatus: library.subscriptionStatus, expiryDate: library.expiryDate };
  } else account = person(user);
  res.json({ ...tokens, role: user.role, account });
}));
app.post('/v1/auth/refresh', wrap(async (req, res) => {
  const value = z.string().parse(req.body?.refreshToken);
  try {
    const { payload } = await jwtVerify(value, secret);
    const record = db.prepare('SELECT * FROM refresh_tokens WHERE id=? AND user_id=?').get(payload.jti, payload.sub);
    if (!record || record.revoked || record.expires_at < Date.now() / 1000) return sendError(res, 401, 'Refresh token expired.', 'TOKEN_INVALID');
    db.prepare('UPDATE refresh_tokens SET revoked=1 WHERE id=?').run(record.id);
    const user = db.prepare('SELECT * FROM users WHERE id=? AND active=1').get(payload.sub);
    if (!user) return sendError(res, 401, 'Account is inactive.', 'ACCOUNT_INACTIVE');
    res.json(await issueTokens(user));
  } catch { sendError(res, 401, 'Refresh token is invalid.', 'TOKEN_INVALID'); }
}));
app.post('/v1/auth/logout', tokenUser, wrap(async (req, res) => {
  const value = req.body?.refreshToken;
  if (typeof value === 'string') try { const { payload } = await jwtVerify(value, secret); db.prepare('UPDATE refresh_tokens SET revoked=1 WHERE id=? AND user_id=?').run(payload.jti, req.user.id); } catch {}
  db.prepare('UPDATE refresh_tokens SET revoked=1 WHERE user_id=?').run(req.user.id);
  res.status(204).end();
}));
app.post('/v1/super-admin/me/password',tokenUser,roles('super_admin'),wrap(async(req,res)=>{
  const d=schema(z.object({currentPassword:z.string().min(1),nextPassword:z.string().min(8).max(128)}),req,res);if(!d)return;
  if(!await bcrypt.compare(d.currentPassword,req.user.password_hash))return sendError(res,400,'Current password is incorrect.','INVALID_PASSWORD');
  await writePasswordHash(req.user.id, await bcrypt.hash(d.nextPassword,12));
  db.prepare('UPDATE refresh_tokens SET revoked=1 WHERE user_id=?').run(req.user.id);
  res.status(204).end();
}));
app.post('/v1/admin/me/password',tokenUser,roles('library_admin'),wrap(async(req,res)=>{
  const d=schema(z.object({currentPassword:z.string().min(1),nextPassword:z.string().min(8).max(128)}),req,res);if(!d)return;
  if(!await bcrypt.compare(d.currentPassword,req.user.password_hash))return sendError(res,400,'Current password is incorrect.','INVALID_PASSWORD');
  await writePasswordHash(req.user.id, await bcrypt.hash(d.nextPassword,12));
  db.prepare('UPDATE refresh_tokens SET revoked=1 WHERE user_id=?').run(req.user.id);
  res.status(204).end();
}));
app.get('/v1/auth/me', tokenUser, (req, res) => res.json({ role: req.user.role, account: person(req.user) }));

app.post('/v1/me/push-token', tokenUser, roles('library_admin','super_admin'), (req,res) => {
  const d=schema(z.object({token:z.string().trim().min(20).max(512),platform:z.enum(['android','ios','web'])}),req,res);if(!d)return;
  if(!/^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]+\]$/.test(d.token))return sendError(res,400,'Invalid Expo push token.','INVALID_PUSH_TOKEN');
  db.prepare(`INSERT INTO push_devices(id,user_id,expo_push_token,platform,active,updated_at) VALUES(?,?,?,?,1,CURRENT_TIMESTAMP)
    ON CONFLICT(expo_push_token) DO UPDATE SET user_id=excluded.user_id,platform=excluded.platform,active=1,updated_at=CURRENT_TIMESTAMP`).run(id(),req.user.id,d.token,d.platform);
  for(const alert of db.prepare("SELECT * FROM user_alerts WHERE recipient_id=? AND read_at IS NULL AND push_status='no_device' ORDER BY created_at DESC LIMIT 20").all(req.user.id)){
    db.prepare("UPDATE user_alerts SET push_status='pending' WHERE id=?").run(alert.id);void deliverPush(alert);
  }
  res.status(204).end();
});
app.delete('/v1/me/push-token', tokenUser, roles('library_admin','super_admin'), (req,res) => {
  const token=String(req.body?.token||'');if(token)db.prepare('DELETE FROM push_devices WHERE user_id=? AND expo_push_token=?').run(req.user.id,token);
  res.status(204).end();
});
app.get('/v1/super-admin/alerts',tokenUser,roles('super_admin'),(req,res)=>{
  runExpiredSubscriptionAlerts();
  res.json(db.prepare('SELECT id,kind,title,body,created_at AS createdAt,read_at AS readAt,push_status AS pushStatus FROM user_alerts WHERE recipient_id=? ORDER BY created_at DESC LIMIT 50').all(req.user.id));
});
app.patch('/v1/alerts/:id/read',tokenUser,roles('library_admin','super_admin'),(req,res)=>{
  db.prepare('UPDATE user_alerts SET read_at=COALESCE(read_at,CURRENT_TIMESTAMP) WHERE id=? AND recipient_id=?').run(req.params.id,req.user.id);
  res.status(204).end();
});

app.get('/v1/libraries/active', (_req, res) => res.json(db.prepare(`SELECT l.id,l.name,l.place,l.seat_count AS seatCount,
  (SELECT COUNT(*) FROM students s JOIN users u ON u.id=s.user_id WHERE s.library_id=l.id AND s.status='approved' AND u.active=1) AS activeMembers
  FROM libraries l WHERE l.status='approved' ORDER BY l.name`).all()));
app.post('/v1/library-applications/checkout-order',rateLimit({
  windowMs:60*60_000,
  limit:30,
  standardHeaders:'draft-8',
  legacyHeaders:false,
  handler:(_req,res)=>sendError(res,429,'Too many checkout attempts from this network. Please wait for the rate limit to reset before trying again.','CHECKOUT_RATE_LIMIT'),
}),wrap(async (req,res) => {
  const d=schema(z.object({adminName:z.string().trim().min(2),adminMobile:z.string().trim().min(8),adminUsername:z.string().trim().min(3),adminPassword:z.string().min(8),libraryName:z.string().trim().min(2),place:z.string().trim().min(2),seatCount:z.number().int().positive().max(100000),privacyAccepted:z.literal(true),planId:z.enum(['basic'])}),req,res);if(!d)return;
  const gateway=razorpayCredentials();if(!gateway)return sendError(res,503,'Online subscriptions are not configured yet. Please contact CM Library support.','RAZORPAY_NOT_CONFIGURED');
  const plan=LIBRARY_PLANS[d.planId];
  let existing=db.prepare(`SELECT u.id AS adminId,u.password_hash AS passwordHash,u.role,l.id AS libraryId,l.status AS libraryStatus
    FROM users u LEFT JOIN libraries l ON l.admin_id=u.id WHERE lower(u.username)=lower(?) OR u.mobile=?`).get(d.adminUsername,d.adminMobile);
  let adminId,libraryId;
  if(existing){
    if(existing.role!=='library_admin'||!existing.libraryId||existing.libraryStatus!=='pending'||!await bcrypt.compare(d.adminPassword,existing.passwordHash))return sendError(res,409,'This username or mobile is already registered. Sign in or contact CM Library support.','DUPLICATE_ACCOUNT');
    adminId=existing.adminId;libraryId=existing.libraryId;
  } else {
    if(db.prepare('SELECT 1 FROM users WHERE lower(username)=lower(?) OR mobile=?').get(d.adminUsername,d.adminMobile))return sendError(res,409,'Username or mobile number is already registered.','DUPLICATE_ACCOUNT');
    adminId=id();libraryId=id();
  }
  const order=await createRazorpayOrder(gateway,{amount:plan.amount,receipt:id().replaceAll('-','').slice(0,32),notes:{libraryId,planId:d.planId}});
  if(!existing){
    const tx=db.transaction(()=>{
      db.prepare("INSERT INTO users(id,role,name,username,mobile,password_hash,active) VALUES(?,'library_admin',?,?,?,?,0)").run(adminId,d.adminName,d.adminUsername,d.adminMobile,bcrypt.hashSync(d.adminPassword,12));
      db.prepare("INSERT INTO libraries(id,public_code,admin_id,name,place,seat_count,status,subscription_status) VALUES(?,?,?,?,?,?,'pending','pending')").run(libraryId,createLibraryCode(),adminId,d.libraryName,d.place,d.seatCount);
      db.prepare('INSERT INTO privacy_consents(id,user_id,subject_mobile,consent_type,policy_version) VALUES(?,?,?,?,?)').run(id(),adminId,d.adminMobile,'privacy_and_terms','2026-11-20-v1');
    });tx();await ensureCredential(adminId);
  } else {
    db.prepare('UPDATE users SET name=? WHERE id=?').run(d.adminName,adminId);
    db.prepare('UPDATE libraries SET name=?,place=?,seat_count=? WHERE id=?').run(d.libraryName,d.place,d.seatCount,libraryId);
  }
  db.prepare("INSERT INTO library_subscription_orders(id,library_id,plan_id,amount,term_months,starts_on,status) VALUES(?,?,?,?,?,?,'created')").run(order.id,libraryId,d.planId,plan.amount,plan.termMonths,indiaDate());
  res.status(201).json({applicationId:libraryId,orderId:order.id,amount:order.amount,currency:order.currency,keyId:gateway.keyId,plan:plan.name,termMonths:plan.termMonths});
}));
app.post('/v1/library-subscriptions/verify', wrap(async(req,res)=>{
  const d=schema(z.object({applicationId:z.string().uuid(),razorpay_order_id:z.string().min(5).max(80),razorpay_payment_id:z.string().min(5).max(80),razorpay_signature:z.string().length(64)}),req,res);if(!d)return;
  const gateway=razorpayCredentials();if(!gateway)return sendError(res,503,'Online subscriptions are not configured yet.','RAZORPAY_NOT_CONFIGURED');
  const order=db.prepare(`SELECT o.*,l.admin_id FROM library_subscription_orders o JOIN libraries l ON l.id=o.library_id WHERE o.id=? AND o.library_id=?`).get(d.razorpay_order_id,d.applicationId);
  if(!order)return sendError(res,404,'Subscription payment order was not found.','PAYMENT_ORDER_NOT_FOUND');
  if(!/^[\da-f]{64}$/i.test(d.razorpay_signature))return sendError(res,400,'Razorpay payment signature is invalid.','INVALID_PAYMENT_SIGNATURE');
  const expected=createHmac('sha256',gateway.keySecret).update(`${d.razorpay_order_id}|${d.razorpay_payment_id}`).digest();
  const provided=Buffer.from(d.razorpay_signature,'hex');
  if(provided.length!==expected.length||!timingSafeEqual(expected,provided))return sendError(res,400,'Razorpay payment signature could not be verified.','INVALID_PAYMENT_SIGNATURE');
  if(order.status==='paid'){
    if(order.payment_id!==d.razorpay_payment_id)return sendError(res,409,'This order was already confirmed with a different payment. Contact support if you were charged more than once.','PAYMENT_ALREADY_PROCESSED');
    return res.json({status:'paid',libraryId:order.library_id,expiryDate:db.prepare('SELECT expiry_date AS expiryDate FROM libraries WHERE id=?').get(order.library_id).expiryDate});
  }
  const razorpay=createRazorpayClient(gateway);
  let payment;
  try { payment=await razorpay.payments.fetch(d.razorpay_payment_id); }
  catch(error) { console.error('Razorpay payment lookup failed:',Number(error?.statusCode)||500,error?.error?.code||'gateway_error');return sendError(res,Number(error?.statusCode)===401?401:500,'Could not confirm payment with Razorpay. Please try again.','PAYMENT_LOOKUP_FAILED'); }
  const expectedAmount=Math.round(order.amount*100);
  if(payment?.order_id!==order.id||payment?.amount!==expectedAmount||payment?.currency!=='INR')return sendError(res,409,'Payment did not match the subscription order.','PAYMENT_MISMATCH');
  if(payment.status==='authorized'){
    try { payment=await razorpay.payments.capture(d.razorpay_payment_id,expectedAmount,'INR'); }
    catch(error) {
      // A capture request can time out after Razorpay has completed it. Re-fetch
      // before reporting failure so a successful capture can still be applied.
      try { payment=await razorpay.payments.fetch(d.razorpay_payment_id); }
      catch(fetchError) { console.error('Razorpay payment capture could not be confirmed:',Number(error?.statusCode)||500,error?.error?.code||'gateway_error');return sendError(res,503,'Payment is authorized but capture is still being confirmed. Please wait briefly and try verification again.','PAYMENT_CAPTURE_PENDING'); }
      if(payment?.order_id!==order.id||payment?.amount!==expectedAmount||payment?.currency!=='INR')return sendError(res,409,'Payment did not match the subscription order.','PAYMENT_MISMATCH');
      if(payment.status!=='captured') { console.error('Razorpay payment capture failed:',Number(error?.statusCode)||500,error?.error?.code||'gateway_error');return sendError(res,409,'Razorpay authorized the payment but did not capture it. Please contact support before paying again.','PAYMENT_CAPTURE_FAILED'); }
    }
  }
  if(payment?.status!=='captured')return sendError(res,409,'Payment is not captured yet. Refresh this page in a moment or contact support.','PAYMENT_NOT_CAPTURED');
  if(!activateLibrarySubscription(order.id,d.razorpay_payment_id,payment.amount,payment.currency))return sendError(res,409,'Payment did not match the subscription order.','PAYMENT_MISMATCH');
  res.json({status:'paid',libraryId:order.library_id,expiryDate:db.prepare('SELECT expiry_date AS expiryDate FROM libraries WHERE id=?').get(order.library_id).expiryDate});
}));
app.post('/v1/library-applications', wrap(async (req, res) => {
  const s = z.object({ adminName: z.string().trim().min(2), adminMobile: z.string().trim().min(8), adminUsername: z.string().trim().min(3), adminPassword: z.string().min(8), libraryName: z.string().trim().min(2), place: z.string().trim().min(2), seatCount: z.number().int().positive().max(100000), privacyAccepted: z.literal(true) });
  const d = schema(s, req, res); if (!d) return;
  if (db.prepare('SELECT 1 FROM users WHERE username=? OR mobile=?').get(d.adminUsername, d.adminMobile)) return sendError(res, 409, 'Username or mobile number is already registered.', 'DUPLICATE_ACCOUNT');
  const adminId = id(), libraryId = id();
  const tx = db.transaction(() => { db.prepare("INSERT INTO users(id,role,name,username,mobile,password_hash,active) VALUES(?,'library_admin',?,?,?,?,0)").run(adminId,d.adminName,d.adminUsername,d.adminMobile,bcrypt.hashSync(d.adminPassword,12)); db.prepare('INSERT INTO libraries(id,public_code,admin_id,name,place,seat_count) VALUES(?,?,?,?,?,?)').run(libraryId,createLibraryCode(),adminId,d.libraryName,d.place,d.seatCount); db.prepare('INSERT INTO privacy_consents(id,user_id,subject_mobile,consent_type,policy_version) VALUES(?,?,?,?,?)').run(id(),adminId,d.adminMobile,'privacy_and_terms','2026-11-20-v1'); });
  tx(); await ensureCredential(adminId); res.status(201).json({ applicationId: libraryId, status: 'pending' });
}));
app.post('/v1/auth/forgot-pin', (req,res) => { const mobile = String(req.body?.mobile || '').trim(); const user = db.prepare('SELECT id FROM users WHERE mobile=? AND role=\'student\'').get(mobile); if (user) db.prepare('INSERT INTO pin_resets(id,user_id) VALUES(?,?)').run(id(),user.id); res.status(202).json({ message: 'If the mobile belongs to a student account, a reset request was sent to its library admin.' }); });
app.post('/v1/auth/forgot-password', wrap(async (req,res) => {
  const data = schema(z.object({ email: z.string().trim().email().max(254) }), req, res); if (!data) return;
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !publishableKey) return sendError(res, 503, 'Password reset email is not configured yet. Set the Supabase URL and publishable key in .env.', 'PASSWORD_RESET_NOT_CONFIGURED');
  const redirectTo = process.env.SUPABASE_PASSWORD_RESET_REDIRECT_URL;
  const url = new URL(`${supabaseUrl}/auth/v1/recover`);
  if (redirectTo) url.searchParams.set('redirect_to', redirectTo);
  const response = await fetch(url, { method: 'POST', headers: { apikey: publishableKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: data.email.toLowerCase() }) });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    const providerMessage = detail?.msg || detail?.message || detail?.error_description || detail?.error_code || 'unknown error';
    if (response.status === 429 || /rate.?limit/i.test(String(providerMessage))) {
      const retryHeader = Number(response.headers.get('retry-after'));
      const retryFromMessage = Number(String(providerMessage).match(/(?:after|wait(?:\s+about)?)\s+(\d{1,3})\s*seconds?/i)?.[1]);
      const retrySeconds = Math.max(1, Math.min(900, retryHeader || retryFromMessage || 60));
      res.setHeader('Retry-After', String(retrySeconds));
      return sendError(res, 429, `A reset link was requested recently. Please wait about ${retrySeconds} seconds before trying again.`, 'PASSWORD_RESET_RATE_LIMIT');
    }
    console.error('Supabase password reset request failed:', response.status, providerMessage);
    return sendError(res, 502, 'Supabase could not send the reset email. Check the Supabase Auth account and email settings.', 'PASSWORD_RESET_SEND_FAILED');
  }
  res.status(202).json({ message: 'If this email is registered, Supabase will send a password reset link.' });
}));
app.post('/v1/auth/update-password', wrap(async (req,res) => {
  const data = schema(z.object({ accessToken: z.string().min(20), nextPassword: z.string().min(8).max(128) }), req, res); if (!data) return;
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !publishableKey) return sendError(res, 503, 'Password reset email is not configured yet. Set the Supabase URL and publishable key in .env.', 'PASSWORD_RESET_NOT_CONFIGURED');
  const authResponse = await fetch(`${supabaseUrl}/auth/v1/user`, { headers: { apikey: publishableKey, Authorization: `Bearer ${data.accessToken}` }, signal: AbortSignal.timeout(10000) });
  if (!authResponse.ok) return sendError(res, 400, 'This reset link is invalid or expired. Request a new link.', 'PASSWORD_RESET_LINK_INVALID');
  const authUser = await authResponse.json();
  const account = db.prepare('SELECT id FROM users WHERE lower(email)=lower(?)').get(String(authUser.email || ''));
  if (!account) return sendError(res, 400, 'This email is not linked to a CM Library account. Contact your administrator.', 'ACCOUNT_EMAIL_NOT_LINKED');
  await writePasswordHash(account.id, bcrypt.hashSync(data.nextPassword,12));
  db.prepare('UPDATE refresh_tokens SET revoked=1 WHERE user_id=?').run(account.id);
  res.status(204).end();
}));

app.get('/v1/super-admin/library-applications', tokenUser, roles('super_admin'), (_req,res) => res.json(db.prepare("SELECT l.id, u.name AS adminName,u.mobile AS adminMobile,u.username AS adminUsername,l.name AS libraryName,l.place,l.seat_count AS seatCount,l.status,l.submitted_at AS submittedAt FROM libraries l JOIN users u ON u.id=l.admin_id WHERE l.status='pending' ORDER BY l.submitted_at").all()));
app.post('/v1/super-admin/library-applications/:id/review', tokenUser, roles('super_admin'), (req,res) => {
  const d = schema(z.discriminatedUnion('decision', [z.object({decision:z.literal('approve'),subscription:z.object({plan:z.string().trim().min(1),amount:z.number().nonnegative(),startsOn:z.string().date(),endsOn:z.string().date(),paymentStatus:z.enum(['paid','pending'])})}),z.object({decision:z.literal('reject'),note:z.string().optional()})]),req,res); if(!d)return;
  const library=db.prepare("SELECT * FROM libraries WHERE id=? AND status='pending'").get(req.params.id); if(!library)return sendError(res,404,'Pending library application not found.','NOT_FOUND');
  const tx=db.transaction(()=>{if(d.decision==='approve'){const active=d.subscription.paymentStatus==='paid'&&d.subscription.endsOn>=indiaDate();db.prepare("INSERT INTO subscriptions(id,library_id,plan,amount,starts_on,ends_on,payment_status,recorded_by) VALUES(?,?,?,?,?,?,?,?)").run(id(),library.id,d.subscription.plan,d.subscription.amount,d.subscription.startsOn,d.subscription.endsOn,d.subscription.paymentStatus,req.user.id);db.prepare("UPDATE libraries SET status=?,subscription_status=?,expiry_date=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=?").run(active?'approved':'pending',active?'active':'pending',d.subscription.endsOn,library.id);db.prepare('UPDATE users SET active=? WHERE id=?').run(active?1:0,library.admin_id);}else db.prepare("UPDATE libraries SET status='rejected',reviewed_at=CURRENT_TIMESTAMP WHERE id=?").run(library.id);});tx();res.status(204).end();
});
app.get('/v1/super-admin/subscriptions',tokenUser,roles('super_admin'),(_req,res)=>res.json(db.prepare('SELECT s.id,s.plan,s.amount,s.starts_on AS startsOn,s.ends_on AS endsOn,s.payment_status AS paymentStatus,s.created_at AS createdAt,l.id AS libraryId,l.name AS libraryName,l.place FROM subscriptions s JOIN libraries l ON l.id=s.library_id ORDER BY s.created_at DESC,s.rowid DESC').all()));
app.get('/v1/super-admin/libraries',tokenUser,roles('super_admin'),(_req,res)=>{
  const month=currentMonth();
  const libraries=db.prepare(`SELECT l.id,l.public_code AS publicCode,l.name,l.place,l.seat_count AS seatCount,l.status,
    u.name AS adminName,u.username AS adminUsername,u.mobile AS adminMobile,
    (SELECT COUNT(*) FROM students s JOIN users su ON su.id=s.user_id WHERE s.library_id=l.id AND s.status='approved' AND su.active=1) AS activeMembers,
    (SELECT COUNT(*) FROM students s WHERE s.library_id=l.id AND s.status='pending') AS pendingStudents,
    (SELECT COUNT(DISTINCT s.seat_number) FROM students s JOIN users su ON su.id=s.user_id WHERE s.library_id=l.id AND s.status='approved' AND su.active=1 AND s.seat_number IS NOT NULL) AS occupiedSeats,
    (SELECT COALESCE(SUM(f.amount),0) FROM fee_payments f WHERE f.library_id=l.id AND f.fee_month=?) AS revenueThisMonth,
    (SELECT json_object('plan',sub.plan,'amount',sub.amount,'startsOn',sub.starts_on,'endsOn',sub.ends_on,'paymentStatus',sub.payment_status) FROM subscriptions sub WHERE sub.library_id=l.id ORDER BY sub.created_at DESC,sub.rowid DESC LIMIT 1) AS subscriptionJson
    FROM libraries l JOIN users u ON u.id=l.admin_id ORDER BY CASE l.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,l.name COLLATE NOCASE`).all(month);
  res.json(libraries.map(({subscriptionJson,...library})=>({...library,subscription:subscriptionJson?JSON.parse(subscriptionJson):null})));
});
app.get('/v1/super-admin/libraries/:id/students',tokenUser,roles('super_admin'),(req,res)=>{
  if(!db.prepare('SELECT 1 FROM libraries WHERE id=?').get(req.params.id))return sendError(res,404,'Library not found.','NOT_FOUND');
  const month=currentMonth();
  res.json(db.prepare(`SELECT s.id,u.name,u.mobile,s.status,s.seat_number AS seatNumber,s.seat_shift AS seatShift,s.fee AS monthlyFee,
    CASE WHEN s.status='approved' AND u.active=1 THEN 'active' WHEN s.status='pending' THEN 'pending' ELSE 'inactive' END AS memberStatus,
    CASE WHEN f.id IS NULL THEN 0 ELSE 1 END AS feePaid
    FROM students s JOIN users u ON u.id=s.user_id LEFT JOIN fee_payments f ON f.student_id=s.id AND f.fee_month=?
    WHERE s.library_id=? ORDER BY CASE s.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,u.name COLLATE NOCASE`).all(month,req.params.id));
});
app.patch('/v1/super-admin/libraries/:id',tokenUser,roles('super_admin'),(req,res)=>{
  const d=schema(z.object({seatCount:z.number().int().positive().max(10000)}),req,res);if(!d)return;
  const library=db.prepare('SELECT id,status FROM libraries WHERE id=?').get(req.params.id);if(!library)return sendError(res,404,'Library not found.','NOT_FOUND');
  const maxAssignedSeat=db.prepare("SELECT COALESCE(MAX(seat_number),0) AS maxSeat FROM students WHERE library_id=? AND status='approved' AND seat_number IS NOT NULL").get(library.id).maxSeat;
  if(d.seatCount<maxAssignedSeat)return sendError(res,400,`Seat capacity cannot be lower than assigned seat ${maxAssignedSeat}.`,'SEAT_CAPACITY_TOO_LOW');
  db.prepare('UPDATE libraries SET seat_count=? WHERE id=?').run(d.seatCount,library.id);res.status(204).end();
});
app.post('/v1/super-admin/libraries/:id/subscriptions',tokenUser,roles('super_admin'),(req,res)=>{
  const d=schema(z.object({plan:z.string().trim().min(1).max(80),amount:z.number().nonnegative(),startsOn:z.string().date(),endsOn:z.string().date(),paymentStatus:z.enum(['paid','pending'])}),req,res);if(!d)return;
  const library=db.prepare('SELECT id FROM libraries WHERE id=?').get(req.params.id);if(!library)return sendError(res,404,'Library not found.','NOT_FOUND');
  const active=d.paymentStatus==='paid'&&d.endsOn>=indiaDate();const subscriptionStatus=active?'active':d.paymentStatus==='paid'?'expired':'pending';const tx=db.transaction(()=>{db.prepare("INSERT INTO subscriptions(id,library_id,plan,amount,starts_on,ends_on,payment_status,recorded_by,created_at) VALUES(?,?,?,?,?,?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))").run(id(),library.id,d.plan,d.amount,d.startsOn,d.endsOn,d.paymentStatus,req.user.id);db.prepare("UPDATE libraries SET status=CASE WHEN ?='active' THEN 'approved' ELSE status END,subscription_status=?,expiry_date=? WHERE id=?").run(subscriptionStatus,subscriptionStatus,d.endsOn,library.id);if(active)db.prepare('UPDATE users SET active=1 WHERE id=(SELECT admin_id FROM libraries WHERE id=?)').run(library.id);});tx();res.status(201).json({message:'Subscription update recorded.'});
});
app.patch('/v1/super-admin/libraries/:libraryId/students/:studentId',tokenUser,roles('super_admin'),(req,res)=>{
  const d=schema(z.object({monthlyFee:z.number().nonnegative().max(10000000)}),req,res);if(!d)return;
  const result=db.prepare('UPDATE students SET fee=? WHERE id=? AND library_id=?').run(d.monthlyFee,req.params.studentId,req.params.libraryId);
  if(!result.changes)return sendError(res,404,'Student was not found in this library.','NOT_FOUND');res.status(204).end();
});

app.post('/v1/students/register', wrap(async(req,res)=>{const d=schema(z.object({name:z.string().trim().min(2),mobile:z.string().trim().min(8),pin:z.string().min(4),libraryId:z.string().uuid(),privacyAccepted:z.literal(true),ageConfirmed:z.literal(true)}),req,res);if(!d)return;const lib=db.prepare("SELECT id FROM libraries WHERE id=? AND status='approved'").get(d.libraryId);if(!lib)return sendError(res,400,'Choose an approved library.','LIBRARY_UNAVAILABLE');if(db.prepare('SELECT 1 FROM users WHERE mobile=?').get(d.mobile))return sendError(res,409,'Mobile number is already registered.','DUPLICATE_ACCOUNT');const uid=id(),sid=id();const tx=db.transaction(()=>{db.prepare("INSERT INTO users(id,role,name,mobile,password_hash,active) VALUES(?,'student',?,?,?,0)").run(uid,d.name,d.mobile,bcrypt.hashSync(d.pin,12));db.prepare('INSERT INTO students(id,user_id,library_id) VALUES(?,?,?)').run(sid,uid,d.libraryId);const consent=db.prepare('INSERT INTO privacy_consents(id,user_id,consent_type,policy_version) VALUES(?,?,?,?)');consent.run(id(),uid,'privacy_and_terms','2026-11-20-v1');consent.run(id(),uid,'age_or_guardian_attestation','2026-11-20-v1');});tx();await ensureCredential(uid);res.status(201).json({studentId:sid,status:'pending'});}));
app.post('/v1/students/data-deletion-requests',tokenUser,roles('student'),(req,res)=>{const s=myStudent(req.user.id);if(!s)return sendError(res,404,'Student profile not found.','NOT_FOUND');const existing=db.prepare("SELECT id FROM data_deletion_requests WHERE user_id=? AND status='pending'").get(req.user.id);if(existing)return res.status(200).json({requestId:existing.id,status:'pending'});const requestId=id();const tx=db.transaction(()=>{db.prepare('INSERT INTO data_deletion_requests(id,user_id,library_id) VALUES(?,?,?)').run(requestId,req.user.id,s.library_id);const admin=db.prepare('SELECT admin_id FROM libraries WHERE id=?').get(s.library_id);if(admin)createAlert({recipientId:admin.admin_id,libraryId:s.library_id,kind:'data_deletion_request',title:'Student data deletion request',body:'A student requested deletion or anonymization of account data. Verify the request privately and review records that must be retained.',eventKey:`data-deletion:${requestId}`,data:{requestId,studentId:s.id,studentName:s.name,mobile:s.mobile}});});tx();res.status(201).json({requestId,status:'pending'});});
const myStudent=(userId)=>db.prepare('SELECT s.*,u.name,u.mobile,l.name AS libraryName,l.place AS libraryAddress FROM students s JOIN users u ON u.id=s.user_id JOIN libraries l ON l.id=s.library_id WHERE s.user_id=?').get(userId);
app.get('/v1/auth/session',tokenUser,(req,res)=>{
  if(req.user.role==='student'){
    const s=myStudent(req.user.id);
    if(!s)return sendError(res,404,'Student profile not found.','NOT_FOUND');
    return res.json({role:req.user.role,account:{id:s.id,name:s.name,mobile:s.mobile,seatNumber:s.seat_number,seatShift:s.seat_shift,libraryName:s.libraryName,libraryAddress:s.libraryAddress}});
  }
  if(req.user.role==='library_admin'){
    const library=adminLibrary(req.user.id);
    if(!library)return sendError(res,404,'Library not found.','NOT_FOUND');
    const subscriptionStatus=library.subscription_status==='active'&&library.expiry_date&&library.expiry_date<indiaDate()?'expired':library.subscription_status;
    return res.json({role:req.user.role,account:{...person(req.user),libraryId:library.id,libraryStatus:library.status,subscriptionStatus,expiryDate:library.expiry_date}});
  }
  return res.json({role:req.user.role,account:person(req.user)});
});
app.get('/v1/students/me',tokenUser,roles('student'),(req,res)=>{const s=myStudent(req.user.id);if(!s)return sendError(res,404,'Student profile not found.','NOT_FOUND');res.json({id:s.id,name:s.name,mobile:s.mobile,seatNumber:s.seat_number,seatShift:s.seat_shift,libraryName:s.libraryName,libraryAddress:s.libraryAddress});});
const autoCheckoutExpiredAttendance=({studentId,libraryId}={})=>{const filters=['a.check_out_at IS NULL'],params=[];if(studentId){filters.push('a.student_id=?');params.push(studentId);}if(libraryId){filters.push('a.library_id=?');params.push(libraryId);}const rows=db.prepare(`SELECT a.id,a.check_in_at AS checkInAt,s.seat_shift AS seatShift FROM attendance a JOIN students s ON s.id=a.student_id WHERE ${filters.join(' AND ')}`).all(...params);const now=Date.now(),close=db.prepare('UPDATE attendance SET check_out_at=? WHERE id=? AND check_out_at IS NULL');let count=0;for(const row of rows){const start=Date.parse(row.checkInAt.includes('T')?row.checkInAt:`${row.checkInAt.replace(' ','T')}Z`);if(!Number.isFinite(start))continue;const limitHours=row.seatShift==='full_day'?22:12;if(now>=start+limitHours*60*60*1000)count+=close.run(new Date(start+limitHours*60*60*1000).toISOString(),row.id).changes;}return count;};
autoCheckoutExpiredAttendance();
const attendanceCheckoutTimer=setInterval(()=>autoCheckoutExpiredAttendance(),30_000);attendanceCheckoutTimer.unref?.();
app.get('/v1/students/attendance',tokenUser,roles('student'),(req,res)=>{const s=myStudent(req.user.id);autoCheckoutExpiredAttendance({studentId:s.id});const history=req.query.history==='1';const month=/^\d{4}-\d{2}$/.test(String(req.query.month||''))?String(req.query.month):new Date().toISOString().slice(0,7);const sql="SELECT date(check_in_at) AS date,CASE WHEN instr(check_in_at,'T')>0 THEN check_in_at ELSE strftime('%Y-%m-%dT%H:%M:%SZ',check_in_at) END AS checkInAt,CASE WHEN check_out_at IS NULL THEN NULL WHEN instr(check_out_at,'T')>0 THEN check_out_at ELSE strftime('%Y-%m-%dT%H:%M:%SZ',check_out_at) END AS checkOutAt,CASE WHEN check_out_at IS NULL THEN NULL ELSE CAST((julianday(check_out_at)-julianday(check_in_at))*1440 AS INTEGER) END AS durationMinutes,CASE WHEN check_out_at IS NULL THEN CAST((julianday('now')-julianday(check_in_at))*86400 AS INTEGER) ELSE CAST((julianday(check_out_at)-julianday(check_in_at))*86400 AS INTEGER) END AS durationSeconds FROM attendance WHERE student_id=? AND "+(history?'1=1':'(strftime(\'%Y-%m\',check_in_at)=? OR check_out_at IS NULL)')+" ORDER BY check_in_at DESC";res.json(history?db.prepare(sql).all(s.id):db.prepare(sql).all(s.id,month));});
app.get('/v1/students/notices',tokenUser,roles('student'),(req,res)=>{const s=myStudent(req.user.id);res.json(db.prepare('SELECT id,title,message,created_at AS createdAt FROM notices WHERE library_id=? AND (student_id IS NULL OR student_id=?) ORDER BY created_at DESC').all(s.library_id,s.id));});
app.get('/v1/students/fees',tokenUser,roles('student'),(req,res)=>{const s=myStudent(req.user.id);if(!s)return sendError(res,404,'Student profile not found.','NOT_FOUND');const month=/^\d{4}-\d{2}$/.test(String(req.query.month||''))?String(req.query.month):currentMonth();const payment=db.prepare('SELECT amount,paid_on AS paidOn FROM fee_payments WHERE student_id=? AND fee_month=?').get(s.id,month);const submission=db.prepare("SELECT id,status,submitted_at AS submittedAt FROM fee_payment_submissions WHERE student_id=? AND fee_month=? AND status='pending' ORDER BY submitted_at DESC LIMIT 1").get(s.id,month);const monthlyFee=Number(s.fee||0),paidAmount=Number(payment?.amount||0),amountDue=Math.max(0,monthlyFee-paidAmount);const admin=db.prepare('SELECT u.mobile,l.payment_qr_data AS paymentQrData FROM libraries l JOIN users u ON u.id=l.admin_id WHERE l.id=?').get(s.library_id);res.json({month,monthlyFee,paidAmount,amountDue,paymentStatus:amountDue===0?'paid':'due',paidOn:payment?.paidOn||null,pendingSubmission:submission||null,paymentQrData:admin?.paymentQrData||null,dueDate:null,libraryName:s.libraryName,librarianMobile:admin?.mobile||''});});
app.post('/v1/students/fees/submissions',tokenUser,roles('student'),rateLimit({windowMs:60*60_000,limit:5,standardHeaders:'draft-8',legacyHeaders:false,keyGenerator:req=>req.user.id}),(req,res)=>{const d=schema(z.object({amount:z.number().positive(),feeMonth:z.string().regex(/^\d{4}-\d{2}$/),receiptDataUrl:z.string().max(6_000_000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/)}),req,res);if(!d)return;const s=myStudent(req.user.id);if(!s)return sendError(res,404,'Student profile not found.','NOT_FOUND');const paymentSetup=db.prepare('SELECT payment_qr_data FROM libraries WHERE id=?').get(s.library_id);if(!paymentSetup?.payment_qr_data)return sendError(res,409,'Your library admin has not added a payment QR yet. Please contact the librarian.','PAYMENT_QR_NOT_CONFIGURED');const due=Math.max(0,Number(s.fee||0)-Number(db.prepare('SELECT amount FROM fee_payments WHERE student_id=? AND fee_month=?').get(s.id,d.feeMonth)?.amount||0));if(due<=0)return sendError(res,409,'This month’s fee is already paid.','FEE_ALREADY_PAID');if(Math.abs(d.amount-due)>0.01)return sendError(res,400,'Upload a screenshot for the full fee amount due.','INVALID_AMOUNT');if(db.prepare("SELECT id FROM fee_payment_submissions WHERE student_id=? AND fee_month=? AND status='pending'").get(s.id,d.feeMonth))return sendError(res,409,'A payment screenshot is already waiting for admin review.','SUBMISSION_PENDING');const submissionId=id();db.prepare('INSERT INTO fee_payment_submissions(id,student_id,library_id,amount,fee_month,receipt_data_url) VALUES(?,?,?,?,?,?)').run(submissionId,s.id,s.library_id,d.amount,d.feeMonth,d.receiptDataUrl);const admin=db.prepare('SELECT admin_id FROM libraries WHERE id=?').get(s.library_id);if(admin)createAlert({recipientId:admin.admin_id,libraryId:s.library_id,kind:'fee_payment_review',title:'Payment screenshot to review',body:`${s.name} submitted a payment screenshot for ₹${Number(d.amount).toLocaleString('en-IN')} (${d.feeMonth}). Review it in Fees & expenses.`,eventKey:`fee-payment-review:${submissionId}`,data:{submissionId,studentId:s.id,studentName:s.name}});res.status(201).json({submissionId,status:'pending'});});
app.patch('/v1/students/me',tokenUser,roles('student'),wrap(async(req,res)=>{const d=schema(z.object({name:z.string().trim().min(2),mobile:z.string().trim().min(8)}),req,res);if(!d)return;try{db.prepare('UPDATE users SET name=?,mobile=? WHERE id=?').run(d.name,d.mobile,req.user.id);}catch{return sendError(res,409,'Mobile number is already in use.','DUPLICATE_ACCOUNT');}await ensureCredential(req.user.id);const s=myStudent(req.user.id);res.json({id:s.id,name:s.name,mobile:s.mobile,seatNumber:s.seat_number,seatShift:s.seat_shift,libraryName:s.libraryName,libraryAddress:s.libraryAddress});}));
app.post('/v1/students/me/pin',tokenUser,roles('student'),wrap(async(req,res)=>{const d=schema(z.object({currentPin:z.string(),nextPin:z.string().min(4)}),req,res);if(!d)return;if(!await bcrypt.compare(d.currentPin,req.user.password_hash))return sendError(res,400,'Current PIN is incorrect.','INVALID_PIN');await writePasswordHash(req.user.id,await bcrypt.hash(d.nextPin,12));res.status(204).end();}));
app.post('/v1/attendance/scan',tokenUser,roles('student'),(req,res)=>{
  const qr=String(req.body?.qrValue||'');const s=myStudent(req.user.id);if(!s?.membership_code)return sendError(res,403,'Student account is not approved yet.','STUDENT_PENDING');
  const match=/^CM-LIBRARY-ENTRY:([\w-]+):([A-Za-z0-9_-]+)$/.exec(qr);if(!match||match[1]!==s.library_id)return sendError(res,400,'This is not a valid attendance QR for your library.','INVALID_QR');
  const digest=createHmac('sha256',secret).update(`library-attendance:${match[1]}`).digest();const signature=Buffer.from(match[2],'base64url');if(signature.length!==digest.length||!timingSafeEqual(signature,digest))return sendError(res,400,'Attendance QR is invalid. Ask your library admin to display its attendance QR.','INVALID_QR');
  autoCheckoutExpiredAttendance({studentId:s.id});const open=db.prepare('SELECT * FROM attendance WHERE student_id=? AND check_out_at IS NULL ORDER BY check_in_at DESC LIMIT 1').get(s.id);const now=new Date().toISOString();
  if(open){db.prepare('UPDATE attendance SET check_out_at=? WHERE id=?').run(now,open.id);const durationSeconds=Math.max(0,Math.floor((Date.parse(now)-Date.parse(open.check_in_at.includes('T')?open.check_in_at:`${open.check_in_at.replace(' ','T')}Z`))/1000));res.json({status:'checked_out',checkInAt:open.check_in_at,checkOutAt:now,durationSeconds,durationMinutes:Math.floor(durationSeconds/60)});return;}
  const attendanceId=id();db.prepare('INSERT INTO attendance(id,student_id,library_id,check_in_at) VALUES(?,?,?,?)').run(attendanceId,s.id,s.library_id,now);
  const month=currentMonth();const payment=db.prepare('SELECT COALESCE(SUM(amount),0) AS total FROM fee_payments WHERE student_id=? AND fee_month=?').get(s.id,month);const amountDue=Math.max(0,Number(s.fee||0)-Number(payment?.total||0));
  if(amountDue>0){const library=db.prepare('SELECT admin_id,name FROM libraries WHERE id=?').get(s.library_id);if(library)createAlert({recipientId:library.admin_id,libraryId:s.library_id,kind:'student_checked_in_fee_due',title:'Unpaid student checked in',body:`${s.name} scanned in${s.seat_number?` for assigned seat ${s.seat_number}`:''}. ${new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(amountDue)} is still due for ${month}.`,eventKey:`fee-due-attendance:${s.id}:${month}:${now.slice(0,10)}`,data:{studentId:s.id,studentName:s.name,seatNumber:s.seat_number,month,amountDue,attendanceId}});}
  res.json({status:'checked_in',checkInAt:now,durationSeconds:0});
});
app.post('/v1/attendance/checkout',tokenUser,roles('student'),(req,res)=>{const s=myStudent(req.user.id);if(!s?.membership_code)return sendError(res,403,'Student account is not approved yet.','STUDENT_PENDING');autoCheckoutExpiredAttendance({studentId:s.id});const open=db.prepare('SELECT * FROM attendance WHERE student_id=? AND library_id=? AND check_out_at IS NULL ORDER BY check_in_at DESC LIMIT 1').get(s.id,s.library_id);if(!open)return sendError(res,409,'Your attendance was already checked out at the automatic time limit.','ATTENDANCE_AUTO_CHECKED_OUT');const now=new Date().toISOString();db.prepare('UPDATE attendance SET check_out_at=? WHERE id=? AND check_out_at IS NULL').run(now,open.id);const checkInAt=open.check_in_at.includes('T')?open.check_in_at:`${open.check_in_at.replace(' ','T')}Z`;const durationSeconds=Math.max(0,Math.floor((Date.parse(now)-Date.parse(checkInAt))/1000));res.json({status:'checked_out',checkInAt,checkOutAt:now,durationSeconds,durationMinutes:Math.floor(durationSeconds/60)});});

const adminLibrary=(userId)=>db.prepare('SELECT * FROM libraries WHERE admin_id=?').get(userId);
app.post('/v1/admin/subscriptions/checkout-order',tokenUser,roles('library_admin'),wrap(async(req,res)=>{
  const d=schema(z.object({planId:z.enum(['basic'])}),req,res);if(!d)return;
  const library=adminLibrary(req.user.id);if(!library)return sendError(res,404,'Library not found.','NOT_FOUND');
  const gateway=razorpayCredentials();if(!gateway)return sendError(res,503,'Online subscriptions are not configured yet.','RAZORPAY_NOT_CONFIGURED');
  const plan=LIBRARY_PLANS[d.planId],today=indiaDate();
  const startsOn=library.expiry_date&&library.expiry_date>=today?addDaysIso(library.expiry_date,1):today;
  const order=await createRazorpayOrder(gateway,{amount:plan.amount,receipt:id().replaceAll('-','').slice(0,32),notes:{libraryId:library.id,planId:d.planId}});
  db.prepare("INSERT INTO library_subscription_orders(id,library_id,plan_id,amount,term_months,starts_on,status) VALUES(?,?,?,?,?,?,'created')").run(order.id,library.id,d.planId,plan.amount,plan.termMonths,startsOn);
  res.status(201).json({applicationId:library.id,orderId:order.id,amount:order.amount,currency:order.currency,keyId:gateway.keyId,plan:plan.name,termMonths:plan.termMonths});
}));
app.get('/v1/admin/alerts',tokenUser,roles('library_admin'),(req,res)=>{const l=adminLibrary(req.user.id);if(!l)return sendError(res,404,'Library not found.','NOT_FOUND');const rows=db.prepare('SELECT id,kind,title,body,data_json AS dataJson,created_at AS createdAt,read_at AS readAt,push_status AS pushStatus FROM user_alerts WHERE recipient_id=? AND library_id=? ORDER BY created_at DESC LIMIT 50').all(req.user.id,l.id);res.json(rows.map(({dataJson,...alert})=>({...alert,data:JSON.parse(dataJson||'{}')})));});
app.post('/v1/admin/data-deletion-requests/:id/complete',tokenUser,roles('library_admin'),(req,res)=>{const d=schema(z.object({confirm:z.literal(true)}),req,res);if(!d)return;const l=adminLibrary(req.user.id);const request=db.prepare("SELECT r.id,r.user_id,s.id AS student_id FROM data_deletion_requests r JOIN students s ON s.user_id=r.user_id WHERE r.id=? AND r.library_id=? AND r.status='pending'").get(req.params.id,l?.id);if(!request)return sendError(res,404,'Pending data deletion request not found.','NOT_FOUND');const tx=db.transaction(()=>{const linkedAlerts=db.prepare('SELECT id,data_json FROM user_alerts WHERE library_id=?').all(l.id).filter(row=>{try{return JSON.parse(row.data_json||'{}').studentId===request.student_id;}catch{return false;}});for(const alert of linkedAlerts)db.prepare('DELETE FROM user_alerts WHERE id=?').run(alert.id);db.prepare('DELETE FROM user_alerts WHERE recipient_id=?').run(request.user_id);db.prepare('DELETE FROM push_devices WHERE user_id=?').run(request.user_id);db.prepare('DELETE FROM refresh_tokens WHERE user_id=?').run(request.user_id);db.prepare('DELETE FROM pin_resets WHERE user_id=?').run(request.user_id);db.prepare('DELETE FROM notices WHERE student_id=?').run(request.student_id);db.prepare('DELETE FROM fee_payment_submissions WHERE student_id=?').run(request.student_id);db.prepare('DELETE FROM attendance WHERE student_id=?').run(request.student_id);db.prepare('DELETE FROM privacy_consents WHERE user_id=?').run(request.user_id);db.prepare("UPDATE students SET seat_number=NULL,seat_shift='full_day',fee=0,status='inactive',membership_code=NULL WHERE id=?").run(request.student_id);db.prepare("UPDATE users SET name='Deleted student',mobile=NULL,username=NULL,password_hash=?,active=0 WHERE id=?").run(bcrypt.hashSync(randomBytes(32).toString('base64url'),12),request.user_id);db.prepare("UPDATE data_deletion_requests SET status='completed',reviewed_at=CURRENT_TIMESTAMP WHERE id=?").run(request.id);db.prepare("UPDATE user_alerts SET title='Data deletion request completed',body='The verified request was completed. Fee payment records needed for financial record-keeping remain linked to an anonymized account.',data_json='{}',read_at=COALESCE(read_at,CURRENT_TIMESTAMP) WHERE event_key=?").run(`data-deletion:${request.id}`);});tx();res.status(204).end();});
app.get('/v1/admin/library',tokenUser,roles('library_admin'),(req,res)=>{const l=adminLibrary(req.user.id);if(!l)return sendError(res,404,'Library not found.','NOT_FOUND');const sub=db.prepare('SELECT plan,amount,starts_on AS startsOn,ends_on AS endsOn,payment_status AS paymentStatus FROM subscriptions WHERE library_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1').get(l.id);res.json({id:l.id,name:l.name,place:l.place,seatCount:l.seat_count,status:l.status,subscription:sub||null});});
app.get('/v1/admin/students/pending',tokenUser,roles('library_admin'),(req,res)=>{const l=adminLibrary(req.user.id);res.json(db.prepare("SELECT s.id,u.name,u.mobile,s.requested_at AS requestedAt FROM students s JOIN users u ON u.id=s.user_id WHERE s.library_id=? AND s.status='pending' ORDER BY s.requested_at").all(l.id));});
app.post('/v1/admin/students/:id/approve',tokenUser,roles('library_admin'),(req,res)=>{const d=schema(z.object({seatNumber:z.number().int().positive(),seatShift:z.enum(['full_day','first_half','second_half']).default('full_day'),fee:z.number().nonnegative().default(0)}),req,res);if(!d)return;const l=adminLibrary(req.user.id);const s=db.prepare("SELECT * FROM students WHERE id=? AND library_id=? AND status='pending'").get(req.params.id,l.id);if(!s)return sendError(res,404,'Pending student not found.','NOT_FOUND');if(d.seatNumber>l.seat_count)return sendError(res,400,'Seat number exceeds this library capacity.','INVALID_SEAT');if(seatShiftTaken(l.id,d.seatNumber,d.seatShift,s.id))return sendError(res,409,'This seat is already assigned for an overlapping time slot.','SEAT_SLOT_TAKEN');const code=randomBytes(18).toString('hex');db.prepare("UPDATE students SET seat_number=?,seat_shift=?,fee=?,status='approved',membership_code=? WHERE id=?").run(d.seatNumber,d.seatShift,d.fee,code,s.id);db.prepare('UPDATE users SET active=1 WHERE id=?').run(s.user_id);res.status(201).json({studentId:s.id,membershipCode:code,qrPayload:`CM-LIBRARY:${s.id}:${code}`,issuedAt:new Date().toISOString(),seatNumber:d.seatNumber,seatShift:d.seatShift});});
app.patch('/v1/admin/students/:id/seat',tokenUser,roles('library_admin'),(req,res)=>{const d=schema(z.object({seatNumber:z.number().int().positive(),seatShift:z.enum(['full_day','first_half','second_half'])}),req,res);if(!d)return;const l=adminLibrary(req.user.id);if(d.seatNumber>l.seat_count)return sendError(res,400,'Seat number exceeds this library capacity.','INVALID_SEAT');const student=db.prepare("SELECT id FROM students WHERE id=? AND library_id=? AND status='approved'").get(req.params.id,l.id);if(!student)return sendError(res,404,'Active library member not found.','NOT_FOUND');if(seatShiftTaken(l.id,d.seatNumber,d.seatShift,student.id))return sendError(res,409,'This seat is already assigned for an overlapping time slot.','SEAT_SLOT_TAKEN');db.prepare('UPDATE students SET seat_number=?,seat_shift=? WHERE id=? AND library_id=?').run(d.seatNumber,d.seatShift,student.id,l.id);res.status(204).end();});
app.post('/v1/admin/students/:id/reject',tokenUser,roles('library_admin'),(req,res)=>{const l=adminLibrary(req.user.id);const s=db.prepare("SELECT * FROM students WHERE id=? AND library_id=? AND status='pending'").get(req.params.id,l.id);if(!s)return sendError(res,404,'Pending student not found.','NOT_FOUND');db.prepare("UPDATE students SET status='rejected' WHERE id=?").run(s.id);res.status(204).end();});
app.get('/v1/admin/attendance/qr',tokenUser,roles('library_admin'),wrap(async(req,res)=>{const l=adminLibrary(req.user.id);const signature=createHmac('sha256',secret).update(`library-attendance:${l.id}`).digest('base64url');const qrPayload=`CM-LIBRARY-ENTRY:${l.id}:${signature}`;res.json({libraryId:l.id,qrPayload,qrDataUrl:await QRCode.toDataURL(qrPayload,{width:280,margin:1,color:{dark:'#35251F',light:'#FFFFFF'}})});}));
app.get('/v1/admin/attendance',tokenUser,roles('library_admin'),(req,res)=>{
  const l=adminLibrary(req.user.id);if(!l)return sendError(res,404,'Library not found.','NOT_FOUND');
  autoCheckoutExpiredAttendance({libraryId:l.id});
  const day=String(req.query.date||indiaDate());if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return sendError(res,400,'Date must use YYYY-MM-DD.','INVALID_DATE');
  const start=new Date(`${day}T00:00:00+05:30`);if(Number.isNaN(start.getTime()))return sendError(res,400,'Enter a valid date.','INVALID_DATE');
  const end=new Date(start.getTime()+24*60*60*1000);const nextDay=new Date(Date.parse(`${day}T00:00:00Z`)+24*60*60*1000).toISOString().slice(0,10);
  res.json(db.prepare(`SELECT a.id,u.name,u.mobile,s.seat_number AS seatNumber,s.seat_shift AS seatShift,CASE WHEN s.seat_shift='full_day' THEN 22 ELSE 12 END AS autoCheckoutHours,a.check_in_at AS checkInAt,a.check_out_at AS checkOutAt,
    CASE WHEN a.check_out_at IS NULL THEN CAST((julianday('now')-julianday(a.check_in_at))*1440 AS INTEGER)
      ELSE CAST((julianday(a.check_out_at)-julianday(a.check_in_at))*1440 AS INTEGER) END AS durationMinutes
    FROM attendance a JOIN students s ON s.id=a.student_id JOIN users u ON u.id=s.user_id
    WHERE a.library_id=? AND ((a.check_in_at>=? AND a.check_in_at<?) OR (a.check_in_at>=? AND a.check_in_at<?)) ORDER BY julianday(a.check_in_at) DESC`).all(l.id,start.toISOString(),end.toISOString(),`${day} 00:00:00`,`${nextDay} 00:00:00`));
});
app.get('/v1/admin/students/:id/attendance',tokenUser,roles('library_admin'),(req,res)=>{
  const l=adminLibrary(req.user.id);if(!l)return sendError(res,404,'Library not found.','NOT_FOUND');
  const student=db.prepare("SELECT id FROM students WHERE id=? AND library_id=?").get(req.params.id,l.id);
  if(!student)return sendError(res,404,'Student not found.','NOT_FOUND');
  autoCheckoutExpiredAttendance({studentId:student.id,libraryId:l.id});
  const daysRaw=Number(req.query.days||30);
  const days=Number.isFinite(daysRaw)?Math.min(90,Math.max(1,Math.floor(daysRaw))):30;
  const since=new Date(Date.now()-days*24*60*60*1000).toISOString();
  res.json(db.prepare(`SELECT a.id,u.name,u.mobile,s.seat_number AS seatNumber,s.seat_shift AS seatShift,CASE WHEN s.seat_shift='full_day' THEN 22 ELSE 12 END AS autoCheckoutHours,a.check_in_at AS checkInAt,a.check_out_at AS checkOutAt,
    CASE WHEN a.check_out_at IS NULL THEN CAST((julianday('now')-julianday(a.check_in_at))*1440 AS INTEGER)
      ELSE CAST((julianday(a.check_out_at)-julianday(a.check_in_at))*1440 AS INTEGER) END AS durationMinutes
    FROM attendance a JOIN students s ON s.id=a.student_id JOIN users u ON u.id=s.user_id
    WHERE a.library_id=? AND a.student_id=? AND a.check_in_at>=?
    ORDER BY julianday(a.check_in_at) DESC`).all(l.id,student.id,since));
});
app.get('/v1/admin/pin-resets',tokenUser,roles('library_admin'),(req,res)=>{const l=adminLibrary(req.user.id);res.json(db.prepare("SELECT p.id,u.name,u.mobile,p.requested_at AS requestedAt FROM pin_resets p JOIN users u ON u.id=p.user_id JOIN students s ON s.user_id=u.id WHERE s.library_id=? AND p.status='pending' ORDER BY p.requested_at").all(l.id));});
app.post('/v1/admin/pin-resets/:id/reset',tokenUser,roles('library_admin'),wrap(async(req,res)=>{const d=schema(z.object({newPin:z.string().min(4)}),req,res);if(!d)return;const l=adminLibrary(req.user.id);const row=db.prepare("SELECT p.id,u.id AS user_id FROM pin_resets p JOIN users u ON u.id=p.user_id JOIN students s ON s.user_id=u.id WHERE p.id=? AND s.library_id=? AND p.status='pending'").get(req.params.id,l.id);if(!row)return sendError(res,404,'PIN reset request not found.','NOT_FOUND');await writePasswordHash(row.user_id,await bcrypt.hash(d.newPin,12));db.prepare("UPDATE pin_resets SET status='completed' WHERE id=?").run(row.id);res.status(204).end();}));
const indiaDate = () => {
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(({type,value})=>[type,value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};
const currentMonth = () => indiaDate().slice(0, 7);
function runExpiredSubscriptionAlerts() {
  const today=indiaDate();
  const expired=db.prepare(`SELECT l.id AS libraryId,l.name AS libraryName,l.place,s.id AS subscriptionId,s.plan,s.ends_on AS endsOn
    FROM libraries l JOIN subscriptions s ON s.library_id=l.id
    WHERE l.status='approved' AND s.id=(SELECT latest.id FROM subscriptions latest WHERE latest.library_id=l.id ORDER BY latest.created_at DESC,latest.rowid DESC LIMIT 1)
      AND s.ends_on<?`).all(today);
  const superAdmins=db.prepare("SELECT id FROM users WHERE role='super_admin' AND active=1").all();
  for(const library of expired)for(const admin of superAdmins)createAlert({recipientId:admin.id,libraryId:library.libraryId,kind:'subscription_expired',title:'Library subscription expired',body:`${library.libraryName} (${library.place}) plan “${library.plan}” ended on ${library.endsOn}. Review or renew it.`,eventKey:`subscription-expired:${library.subscriptionId}:${admin.id}`,data:{libraryId:library.libraryId,subscriptionId:library.subscriptionId,endsOn:library.endsOn}});
}
function runMonthlyFeeAlerts() {
  const month=currentMonth();
  const debtors=db.prepare(`SELECT s.id AS studentId,s.library_id AS libraryId,s.seat_number AS seatNumber,s.fee,u.name AS studentName,l.admin_id AS adminId,l.name AS libraryName,
    COALESCE((SELECT SUM(f.amount) FROM fee_payments f WHERE f.student_id=s.id AND f.fee_month=?),0) AS paidAmount
    FROM students s JOIN users u ON u.id=s.user_id JOIN libraries l ON l.id=s.library_id
    WHERE s.status='approved' AND u.active=1 AND l.status='approved' AND s.fee>0`).all(month);
  for(const student of debtors){const amountDue=Math.max(0,Number(student.fee)-Number(student.paidAmount));if(amountDue<=0)continue;
    createAlert({recipientId:student.adminId,libraryId:student.libraryId,kind:'student_fee_due',title:'Monthly fee unpaid',body:`${student.studentName}${student.seatNumber?` · seat ${student.seatNumber}`:''} has ${new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(amountDue)} due for ${month}.`,eventKey:`student-fee-due:${student.studentId}:${month}`,data:{studentId:student.studentId,studentName:student.studentName,seatNumber:student.seatNumber,month,amountDue}});
  }
}
const billingAlertTimer=setInterval(()=>{runExpiredSubscriptionAlerts();runMonthlyFeeAlerts();},24*60*60*1000);
billingAlertTimer.unref?.();
runExpiredSubscriptionAlerts();
runMonthlyFeeAlerts();
const dashboardFor = (library) => {
  const month = currentMonth();
  const counts = db.prepare(`SELECT
    SUM(CASE WHEN s.status='approved' AND u.active=1 THEN 1 ELSE 0 END) AS activeMembers,
    SUM(CASE WHEN s.status IN ('rejected','removed') THEN 1 ELSE 0 END) AS inactiveMembers,
    SUM(CASE WHEN s.status='pending' THEN 1 ELSE 0 END) AS pendingStudents,
    COUNT(DISTINCT CASE WHEN s.status='approved' AND u.active=1 AND s.seat_number IS NOT NULL THEN s.seat_number END) AS occupiedSeats
    FROM students s JOIN users u ON u.id=s.user_id WHERE s.library_id=?`).get(library.id);
  const revenue = db.prepare("SELECT COALESCE(SUM(amount),0) AS total FROM fee_payments WHERE library_id=? AND fee_month=?").get(library.id, month).total;
  const expensesTotal = db.prepare("SELECT COALESCE(SUM(amount),0) AS total FROM expenses WHERE library_id=? AND strftime('%Y-%m',spent_on)=?").get(library.id, month).total;
  const subscription = db.prepare('SELECT plan,amount,starts_on AS startsOn,ends_on AS endsOn,payment_status AS paymentStatus FROM subscriptions WHERE library_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1').get(library.id);
  const subscriptionStatus=library.subscription_status==='active'&&library.expiry_date&&library.expiry_date<indiaDate()?'expired':library.subscription_status;
  const occupied = Number(counts.occupiedSeats || 0);
  return { libraryId: library.id, publicCode: library.public_code, libraryName: library.name, place: library.place, seatCount: library.seat_count, activeMembers: Number(counts.activeMembers || 0), inactiveMembers: Number(counts.inactiveMembers || 0), pendingStudents: Number(counts.pendingStudents || 0), occupiedSeats: occupied, availableSeats: Math.max(0, library.seat_count - occupied), revenueThisMonth: Number(revenue), expensesThisMonth: Number(expensesTotal), netThisMonth: Number(revenue) - Number(expensesTotal), subscription: subscription || null, subscriptionStatus, expiryDate: library.expiry_date };
};
app.get('/v1/admin/dashboard', tokenUser, roles('library_admin'), (req,res) => { const l=adminLibrary(req.user.id); if(!l)return sendError(res,404,'Library not found.','NOT_FOUND'); res.json(dashboardFor(l)); });
app.get('/v1/admin/students', tokenUser, roles('library_admin'), (req,res) => {
  const l=adminLibrary(req.user.id); const status=String(req.query.status||'active'); const search=String(req.query.search||'').trim().slice(0,80); const month=String(req.query.month||currentMonth());
  const statusWhere={active:"s.status='approved' AND u.active=1",inactive:"s.status IN ('rejected','removed')",pending:"s.status='pending'",all:"s.status IN ('approved','rejected','removed')"}[status]||"s.status='approved' AND u.active=1";
  const sortBy={name:'u.name COLLATE NOCASE',seat:'s.seat_number',mobile:'u.mobile',recent:'s.requested_at'}[String(req.query.sort||'name')]||'u.name COLLATE NOCASE';
  const members=db.prepare(`SELECT s.id,u.name,u.mobile,s.seat_number AS seatNumber,s.seat_shift AS seatShift,s.fee AS monthlyFee,s.status,CASE WHEN s.status='approved' AND u.active=1 THEN 'active' WHEN s.status='pending' THEN 'pending' ELSE 'inactive' END AS memberStatus,CASE WHEN f.id IS NULL THEN 0 ELSE 1 END AS feePaid FROM students s JOIN users u ON u.id=s.user_id LEFT JOIN fee_payments f ON f.student_id=s.id AND f.fee_month=? WHERE s.library_id=? AND ${statusWhere} AND (?='' OR lower(u.name) LIKE lower(?) OR u.mobile LIKE ?) ORDER BY ${sortBy} LIMIT 500`).all(month,l.id,search,`%${search}%`,`%${search}%`);
  res.json(members);
});
app.post('/v1/admin/students', tokenUser, roles('library_admin'), wrap(async(req,res) => {
  const d=schema(z.object({name:z.string().trim().min(2),mobile:z.string().trim().min(8),pin:z.string().min(4),seatNumber:z.number().int().positive(),seatShift:z.enum(['full_day','first_half','second_half']).default('full_day'),fee:z.number().nonnegative().default(0)}),req,res); if(!d)return;
  const l=adminLibrary(req.user.id); if(d.seatNumber>l.seat_count)return sendError(res,400,'Seat number exceeds this library capacity.','INVALID_SEAT');
  if(seatShiftTaken(l.id,d.seatNumber,d.seatShift))return sendError(res,409,'This seat is already assigned for an overlapping time slot.','SEAT_SLOT_TAKEN');
  if(db.prepare('SELECT 1 FROM users WHERE mobile=?').get(d.mobile))return sendError(res,409,'Mobile number is already registered.','DUPLICATE_ACCOUNT');
  const uid=id(),sid=id(),membershipCode=randomBytes(18).toString('hex'),passwordHash=await bcrypt.hash(d.pin,12);
  const tx=db.transaction(()=>{db.prepare("INSERT INTO users(id,role,name,mobile,password_hash,active) VALUES(?,'student',?,?,?,1)").run(uid,d.name,d.mobile,passwordHash);db.prepare("INSERT INTO students(id,user_id,library_id,seat_number,seat_shift,fee,status,membership_code) VALUES(?,?,?,?,?,?,'approved',?)").run(sid,uid,l.id,d.seatNumber,d.seatShift,d.fee,membershipCode);});tx();await ensureCredential(uid);
  const qrPayload=`CM-LIBRARY:${sid}:${membershipCode}`;res.status(201).json({id:sid,studentId:sid,membershipCode,qrPayload,qrDataUrl:await QRCode.toDataURL(qrPayload,{width:200,margin:1,color:{dark:'#35251F',light:'#FFFFFF'}}),issuedAt:new Date().toISOString(),seatNumber:d.seatNumber,seatShift:d.seatShift});
}));
app.post('/v1/admin/students/:id/remove', tokenUser, roles('library_admin'), (req,res) => {
  const l=adminLibrary(req.user.id);if(!l)return sendError(res,404,'Library not found.','NOT_FOUND');
  const student=db.prepare("SELECT s.id,s.user_id FROM students s JOIN users u ON u.id=s.user_id WHERE s.id=? AND s.library_id=? AND s.status='approved' AND u.active=1").get(req.params.id,l.id);
  if(!student)return sendError(res,404,'Active library member not found.','NOT_FOUND');
  const tx=db.transaction(()=>{
    db.prepare("UPDATE students SET status='removed' WHERE id=? AND library_id=? AND status='approved'").run(student.id,l.id);
    db.prepare('UPDATE users SET active=0 WHERE id=?').run(student.user_id);
    db.prepare('UPDATE attendance SET check_out_at=? WHERE student_id=? AND check_out_at IS NULL').run(new Date().toISOString(),student.id);
    db.prepare('UPDATE refresh_tokens SET revoked=1 WHERE user_id=?').run(student.user_id);
  });
  tx();res.status(204).end();
});
async function sendPaymentReceiptWhatsApp({studentId,amount,paidOn,libraryId}){const token=process.env.WHATSAPP_ACCESS_TOKEN,phoneId=process.env.WHATSAPP_PHONE_NUMBER_ID,template=process.env.WHATSAPP_PAYMENT_TEMPLATE_NAME;if(!token||!phoneId||!template)return false;const row=db.prepare('SELECT u.name,u.mobile,l.name AS libraryName FROM students s JOIN users u ON u.id=s.user_id JOIN libraries l ON l.id=s.library_id WHERE s.id=? AND s.library_id=?').get(studentId,libraryId);if(!row)return false;let phone=String(row.mobile||'').replace(/\D/g,'');if(phone.length===10)phone=`91${phone}`;if(phone.length<11||phone.length>15)return false;try{const response=await fetch(`https://graph.facebook.com/${process.env.WHATSAPP_GRAPH_API_VERSION||'v27.0'}/${encodeURIComponent(phoneId)}/messages`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',to:phone,type:'template',template:{name:template,language:{code:process.env.WHATSAPP_TEMPLATE_LANGUAGE||'en'},components:[{type:'body',parameters:[{type:'text',text:row.name},{type:'text',text:`₹${Number(amount).toLocaleString('en-IN')}`},{type:'text',text:paidOn},{type:'text',text:row.libraryName}]}]}}),signal:AbortSignal.timeout(20000)});const payload=await response.json().catch(()=>null);return Boolean(response.ok&&Array.isArray(payload?.messages)&&payload.messages.length);}catch(error){console.error('WhatsApp payment receipt failed:',error.message);return false;}}
app.get('/v1/admin/payment-qr',tokenUser,roles('library_admin'),(req,res)=>{const l=adminLibrary(req.user.id);if(!l)return sendError(res,404,'Library not found.','NOT_FOUND');res.json({paymentQrData:l.payment_qr_data||null});});
app.put('/v1/admin/payment-qr',tokenUser,roles('library_admin'),(req,res)=>{const d=schema(z.object({paymentQrData:z.string().max(5_700_000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/).nullable()}),req,res);if(!d)return;const l=adminLibrary(req.user.id);if(!l)return sendError(res,404,'Library not found.','NOT_FOUND');db.prepare('UPDATE libraries SET payment_qr_data=? WHERE id=?').run(d.paymentQrData,l.id);res.status(204).end();});
app.get('/v1/admin/fees/submissions',tokenUser,roles('library_admin'),(req,res)=>{const l=adminLibrary(req.user.id);if(!l)return sendError(res,404,'Library not found.','NOT_FOUND');const rows=db.prepare("SELECT p.id,p.student_id AS studentId,u.name AS studentName,u.mobile,p.amount,p.fee_month AS feeMonth,p.receipt_data_url AS receiptDataUrl,p.submitted_at AS submittedAt FROM fee_payment_submissions p JOIN students s ON s.id=p.student_id JOIN users u ON u.id=s.user_id WHERE p.library_id=? AND p.status='pending' ORDER BY p.submitted_at").all(l.id);res.json(rows);});
app.post('/v1/admin/fees/submissions/:id/review',tokenUser,roles('library_admin'),async(req,res)=>{const d=schema(z.object({decision:z.enum(['approve','reject'])}),req,res);if(!d)return;const l=adminLibrary(req.user.id);if(!l)return sendError(res,404,'Library not found.','NOT_FOUND');const p=db.prepare("SELECT p.*,s.user_id FROM fee_payment_submissions p JOIN students s ON s.id=p.student_id WHERE p.id=? AND p.library_id=? AND p.status='pending'").get(req.params.id,l.id);if(!p)return sendError(res,404,'Pending payment screenshot not found.','SUBMISSION_NOT_FOUND');const student=db.prepare('SELECT name FROM users WHERE id=?').get(p.user_id);const today=indiaDate();if(d.decision==='approve'){const tx=db.transaction(()=>{const pending=db.prepare("SELECT id FROM fee_payment_submissions WHERE id=? AND library_id=? AND status='pending'").get(p.id,l.id);if(!pending)return false;if(db.prepare('SELECT 1 FROM fee_payments WHERE student_id=? AND fee_month=?').get(p.student_id,p.fee_month))return 'already_paid';db.prepare('INSERT INTO fee_payments(id,student_id,library_id,amount,fee_month,paid_on,note,recorded_by) VALUES(?,?,?,?,?,?,?,?)').run(id(),p.student_id,l.id,p.amount,p.fee_month,today,'Student payment screenshot approved',req.user.id);db.prepare("UPDATE fee_payment_submissions SET status='approved',reviewed_at=CURRENT_TIMESTAMP,reviewed_by=? WHERE id=? AND status='pending'").run(req.user.id,p.id);return true;});const approved=tx();if(approved==='already_paid')return sendError(res,409,'This month’s fee is already recorded.','FEE_ALREADY_RECORDED');if(!approved)return sendError(res,409,'This screenshot was already reviewed.','SUBMISSION_NOT_PENDING');createAlert({recipientId:p.user_id,libraryId:l.id,kind:'student_fee_paid',title:'Fee payment confirmed',body:`Your fee payment of ₹${Number(p.amount).toLocaleString('en-IN')} was confirmed on ${today}.`,eventKey:`fee-payment-confirmed:${p.id}`,data:{studentId:p.student_id,studentName:student?.name}});const sent=await sendPaymentReceiptWhatsApp({studentId:p.student_id,amount:p.amount,paidOn:today,libraryId:l.id});return res.json({status:'approved',whatsappSent:sent});}const tx=db.transaction(()=>db.prepare("UPDATE fee_payment_submissions SET status='rejected',reviewed_at=CURRENT_TIMESTAMP,reviewed_by=? WHERE id=? AND library_id=? AND status='pending'").run(req.user.id,p.id,l.id).changes);if(!tx())return sendError(res,409,'This screenshot was already reviewed.','SUBMISSION_NOT_PENDING');createAlert({recipientId:p.user_id,libraryId:l.id,kind:'fee_payment_rejected',title:'Payment screenshot needs attention',body:'Your library could not confirm this payment screenshot. Please contact the librarian or submit a clearer receipt.',eventKey:`fee-payment-rejected:${p.id}`,data:{studentId:p.student_id}});res.json({status:'rejected'});});
app.post('/v1/admin/fees', tokenUser, roles('library_admin'), wrap(async(req,res) => {
  const d=schema(z.object({studentId:z.string().uuid(),amount:z.number().positive(),feeMonth:z.string().regex(/^\d{4}-\d{2}$/),paidOn:z.string().date().optional(),note:z.string().max(240).default('')}),req,res); if(!d)return;
  const l=adminLibrary(req.user.id);const student=db.prepare("SELECT s.id,s.user_id,u.name FROM students s JOIN users u ON u.id=s.user_id WHERE s.id=? AND s.library_id=? AND s.status='approved'").get(d.studentId,l.id);if(!student)return sendError(res,404,'Active library member not found.','NOT_FOUND');
  if(db.prepare('SELECT 1 FROM fee_payments WHERE student_id=? AND fee_month=?').get(d.studentId,d.feeMonth))return sendError(res,409,'Fee for this month is already recorded for this member.','FEE_ALREADY_RECORDED');
  const paymentId=id();db.prepare('INSERT INTO fee_payments(id,student_id,library_id,amount,fee_month,paid_on,note,recorded_by) VALUES(?,?,?,?,?,?,?,?)').run(paymentId,student.id,l.id,d.amount,d.feeMonth,d.paidOn||new Date().toISOString().slice(0,10),d.note,req.user.id);
  db.prepare(`UPDATE user_alerts SET kind='student_fee_paid',title='Fee payment recorded',body='The fee reminder is resolved because this month’s payment was recorded.',read_at=COALESCE(read_at,CURRENT_TIMESTAMP)
    WHERE library_id=? AND (event_key=? OR event_key LIKE ?)`).run(l.id,`student-fee-due:${student.id}:${d.feeMonth}`,`fee-due-attendance:${student.id}:${d.feeMonth}:%`);
  const paidOn=d.paidOn||indiaDate();db.prepare("UPDATE fee_payment_submissions SET status='rejected',reviewed_at=CURRENT_TIMESTAMP,reviewed_by=? WHERE student_id=? AND fee_month=? AND status='pending'").run(req.user.id,student.id,d.feeMonth);createAlert({recipientId:student.user_id,libraryId:l.id,kind:'student_fee_paid',title:'Fee payment recorded',body:`Your fee payment of ₹${Number(d.amount).toLocaleString('en-IN')} was recorded on ${paidOn}.`,eventKey:`fee-manual-confirmed:${paymentId}`,data:{studentId:student.id,studentName:student.name}});const sent=await sendPaymentReceiptWhatsApp({studentId:student.id,amount:d.amount,paidOn,libraryId:l.id});
  res.status(201).json({id:paymentId,whatsappSent:sent});
}));
app.delete('/v1/admin/fees/:studentId/:feeMonth', tokenUser, roles('library_admin'), (req,res) => {
  const l=adminLibrary(req.user.id);const feeMonth=String(req.params.feeMonth||'');
  if(!/^\d{4}-\d{2}$/.test(feeMonth))return sendError(res,400,'Fee month must use YYYY-MM.','INVALID_MONTH');
  const payment=db.prepare('SELECT id FROM fee_payments WHERE student_id=? AND library_id=? AND fee_month=?').get(req.params.studentId,l.id,feeMonth);
  if(!payment)return sendError(res,404,'No recorded fee exists for this student and month.','FEE_NOT_FOUND');
  db.prepare('DELETE FROM fee_payments WHERE id=? AND library_id=?').run(payment.id,l.id);res.status(204).end();
});
app.get('/v1/admin/fees', tokenUser, roles('library_admin'), (req,res) => { const l=adminLibrary(req.user.id);const month=/^\d{4}-\d{2}$/.test(String(req.query.month||''))?String(req.query.month):currentMonth();res.json(db.prepare("SELECT f.id,u.name AS studentName,u.mobile,s.seat_number AS seatNumber,f.amount,f.fee_month AS feeMonth,f.paid_on AS paidOn,f.note FROM fee_payments f JOIN students s ON s.id=f.student_id JOIN users u ON u.id=s.user_id WHERE f.library_id=? AND f.fee_month=? ORDER BY f.paid_on DESC").all(l.id,month)); });
app.post('/v1/admin/expenses', tokenUser, roles('library_admin'), (req,res) => { const d=schema(z.object({title:z.string().trim().min(2),category:z.string().trim().min(2),amount:z.number().positive(),spentOn:z.string().date().optional(),note:z.string().max(240).default('')}),req,res);if(!d)return;const l=adminLibrary(req.user.id);const expenseId=id();db.prepare('INSERT INTO expenses(id,library_id,title,category,amount,spent_on,note,recorded_by) VALUES(?,?,?,?,?,?,?,?)').run(expenseId,l.id,d.title,d.category,d.amount,d.spentOn||new Date().toISOString().slice(0,10),d.note,req.user.id);res.status(201).json({id:expenseId}); });
app.get('/v1/admin/expenses', tokenUser, roles('library_admin'), (req,res) => { const l=adminLibrary(req.user.id);const month=/^\d{4}-\d{2}$/.test(String(req.query.month||''))?String(req.query.month):currentMonth();res.json(db.prepare("SELECT id,title,category,amount,spent_on AS spentOn,note FROM expenses WHERE library_id=? AND strftime('%Y-%m',spent_on)=? ORDER BY spent_on DESC").all(l.id,month)); });
app.post('/v1/admin/notices', tokenUser, roles('library_admin'), (req,res) => { const d=schema(z.object({title:z.string().trim().min(3).max(80),message:z.string().trim().min(3).max(500)}),req,res);if(!d)return;const l=adminLibrary(req.user.id);const noticeId=id();db.prepare('INSERT INTO notices(id,library_id,title,message) VALUES(?,?,?,?)').run(noticeId,l.id,d.title,d.message);res.status(201).json({id:noticeId}); });
app.post('/v1/admin/notices/fee-due', tokenUser, roles('library_admin'), (req,res) => {
  const l=adminLibrary(req.user.id);if(!l)return sendError(res,404,'Library not found.','NOT_FOUND');
  const d=schema(z.object({feeMonth:z.string().regex(/^\d{4}-\d{2}$/)}),req,res);if(!d)return;
  const debtors=db.prepare(`SELECT s.id,u.name,s.fee-COALESCE(f.amount,0) AS amountDue FROM students s JOIN users u ON u.id=s.user_id LEFT JOIN fee_payments f ON f.student_id=s.id AND f.fee_month=? WHERE s.library_id=? AND s.status='approved' AND u.active=1 AND s.fee>COALESCE(f.amount,0)`).all(d.feeMonth,l.id);
  const insert=db.prepare('INSERT INTO notices(id,library_id,student_id,title,message) VALUES(?,?,?,?,?)');
  const tx=db.transaction(()=>{for(const student of debtors)insert.run(id(),l.id,student.id,'Fee due',`Hi ${student.name}, your fee of ₹${Number(student.amountDue).toLocaleString('en-IN')} is due for ${d.feeMonth}. Please pay at the library desk.`);});tx();
  res.status(201).json({sent:debtors.length,feeMonth:d.feeMonth});
});
app.get('/v1/admin/whatsapp/status',tokenUser,roles('library_admin'),(_req,res)=>{
  res.json({configured:Boolean(process.env.WHATSAPP_ACCESS_TOKEN&&process.env.WHATSAPP_PHONE_NUMBER_ID&&process.env.WHATSAPP_TEMPLATE_NAME),receiptsConfigured:Boolean(process.env.WHATSAPP_ACCESS_TOKEN&&process.env.WHATSAPP_PHONE_NUMBER_ID&&process.env.WHATSAPP_PAYMENT_TEMPLATE_NAME)});
});
app.post('/v1/admin/fees/whatsapp-reminders',tokenUser,roles('library_admin'),wrap(async(req,res)=>{
  const d=schema(z.object({feeMonth:z.string().regex(/^\d{4}-\d{2}$/)}),req,res);if(!d)return;
  const token=process.env.WHATSAPP_ACCESS_TOKEN,phoneId=process.env.WHATSAPP_PHONE_NUMBER_ID,template=process.env.WHATSAPP_TEMPLATE_NAME;
  if(!token||!phoneId||!template)return sendError(res,503,'WhatsApp Business API is not configured. Add its server credentials and approved fee reminder template.','WHATSAPP_NOT_CONFIGURED');
  const library=adminLibrary(req.user.id);if(!library)return sendError(res,404,'Library not found.','NOT_FOUND');
  const debtors=db.prepare(`SELECT s.id,u.name,u.mobile,s.fee-COALESCE(f.amount,0) AS amountDue FROM students s JOIN users u ON u.id=s.user_id LEFT JOIN fee_payments f ON f.student_id=s.id AND f.fee_month=? WHERE s.library_id=? AND s.status='approved' AND u.active=1 AND s.fee>COALESCE(f.amount,0) ORDER BY u.name COLLATE NOCASE`).all(d.feeMonth,library.id);
  let sent=0,failed=0;const language=process.env.WHATSAPP_TEMPLATE_LANGUAGE||'en';const version=process.env.WHATSAPP_GRAPH_API_VERSION||'v27.0';
  for(const student of debtors){
    let phone=String(student.mobile||'').replace(/\D/g,'');if(phone.length===10)phone=`91${phone}`;
    if(phone.length<11||phone.length>15){failed++;continue;}
    try{
      const response=await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(phoneId)}/messages`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',to:phone,type:'template',template:{name:template,language:{code:language},components:[{type:'body',parameters:[{type:'text',text:student.name},{type:'text',text:`₹${Number(student.amountDue).toLocaleString('en-IN')}`},{type:'text',text:d.feeMonth},{type:'text',text:library.name}]}]}}),signal:AbortSignal.timeout(20000)});
      const payload=await response.json().catch(()=>null);if(response.ok&&Array.isArray(payload?.messages)&&payload.messages.length){sent++;}else{failed++;}
    }catch{failed++;}
  }
  res.json({sent,failed,feeMonth:d.feeMonth});
}));
app.get('/v1/admin/assistant', tokenUser, roles('library_admin'), (req,res) => {
  const l=adminLibrary(req.user.id);const stats=dashboardFor(l);const question=String(req.query.question||'').trim().slice(0,240);const q=question.toLowerCase();let answer;
  if(/library\s*(id|code)|\b(id|code)\b/.test(q))answer=`Your library ID is ${stats.publicCode}.`;
  else if(/revenue|income|collection|fee/.test(q))answer=`Fee payments recorded for ${new Date().toLocaleString('en-IN',{month:'long',year:'numeric'})}: ₹${stats.revenueThisMonth.toLocaleString('en-IN')}. Expenses are ₹${stats.expensesThisMonth.toLocaleString('en-IN')}; net recorded amount is ₹${stats.netThisMonth.toLocaleString('en-IN')}.`;
  else if(/seat|vacan|available/.test(q))answer=`${stats.occupiedSeats} of ${stats.seatCount} seats are occupied. ${stats.availableSeats} seats are available.`;
  else if(/inactive/.test(q))answer=`There are ${stats.inactiveMembers} inactive members.`;
  else if(/pending|request|approval/.test(q))answer=`${stats.pendingStudents} student registration requests are waiting for review.`;
  else if(/member|student|active/.test(q))answer=`Your library has ${stats.activeMembers} active members and ${stats.inactiveMembers} inactive members.`;
  else answer=`${stats.libraryName} (${stats.publicCode}) has ${stats.activeMembers} active members, ${stats.availableSeats} available seats, ₹${stats.revenueThisMonth.toLocaleString('en-IN')} fee revenue this month and ${stats.pendingStudents} student requests awaiting review.`;
  res.json({question,answer,source:'Live library records',generatedAt:new Date().toISOString()});
});
app.get('/v1/admin/reports.csv', tokenUser, roles('library_admin'), (req,res) => {
  const l=adminLibrary(req.user.id);const month=/^\d{4}-\d{2}$/.test(String(req.query.month||''))?String(req.query.month):currentMonth();const stats=dashboardFor(l);const fees=db.prepare("SELECT u.name AS member,f.amount,f.fee_month AS month,f.paid_on AS date FROM fee_payments f JOIN students s ON s.id=f.student_id JOIN users u ON u.id=s.user_id WHERE f.library_id=? AND f.fee_month=? ORDER BY f.paid_on").all(l.id,month);const spends=db.prepare("SELECT title AS description,category,amount,spent_on AS date FROM expenses WHERE library_id=? AND strftime('%Y-%m',spent_on)=? ORDER BY spent_on").all(l.id,month);
  const cell=(v)=>`"${String(v??'').replaceAll('"','""')}"`;const rows=[['CM Library report',month],['Library ID',stats.publicCode],['Active members',stats.activeMembers],['Inactive members',stats.inactiveMembers],['Seats occupied',stats.occupiedSeats],['Seats available',stats.availableSeats],['Fee revenue (INR)',stats.revenueThisMonth],['Expenses (INR)',stats.expensesThisMonth],['Net (INR)',stats.netThisMonth],[],['Fee payments'],['Member','Amount (INR)','Month','Date'],...fees.map((x)=>[x.member,x.amount,x.month,x.date]),[],['Expenses'],['Description','Category','Amount (INR)','Date'],...spends.map((x)=>[x.description,x.category,x.amount,x.date])];res.setHeader('Content-Type','text/csv; charset=utf-8');res.setHeader('Content-Disposition',`attachment; filename="${stats.publicCode}-${month}-report.csv"`);res.send(rows.map((row)=>row.map(cell).join(',')).join('\r\n'));
});
app.use('/v1', (_req,res) => sendError(res,404,'API route not found.','NOT_FOUND'));
const webAppIndex = resolve('web-build/index.html');
const sendWebApp = (_req,res) => res.sendFile(webAppIndex);
app.get(['/libraries','/libraries/'], (_req,res) => res.sendFile(resolve('web-build/libraries/index.html')));
app.get(['/about','/about/'], (_req,res) => res.sendFile(resolve('web-build/about/index.html')));
app.get(['/contact','/contact/'], (_req,res) => res.sendFile(resolve('web-build/contact/index.html')));
app.get(['/privacy','/privacy/'], (_req,res) => res.sendFile(resolve('web-build/privacy/index.html')));
app.get('/', (_req,res) => res.sendFile(resolve('web-build/site/index.html')));
app.get('/app', sendWebApp);
app.get('/app/{*splat}', sendWebApp);
app.get('/login', sendWebApp);
app.get('/signup', sendWebApp);
app.get('/reset-password', sendWebApp);
app.get('/{*splat}', (_req,res) => res.sendFile(resolve('web-build/index.html')));
app.use((err,_req,res,_next)=>{if(String(err?.message||'').includes('SEAT_SLOT_TAKEN'))return sendError(res,409,'This seat is already assigned for an overlapping time slot.','SEAT_SLOT_TAKEN');console.error(err);if(err instanceof z.ZodError)return sendError(res,400,err.issues[0]?.message||'Invalid request.','VALIDATION_ERROR');if([400,401,500].includes(err?.statusCode))return sendError(res,err.statusCode,err.message,'RAZORPAY_ORDER_FAILED');return sendError(res,500,'The server could not complete the request.','INTERNAL_ERROR');});

async function bootstrapSuperAdmin(){
  if(db.prepare("SELECT 1 FROM users WHERE role='super_admin' LIMIT 1").get())return;
  const username=process.env.SUPERADMIN_USERNAME||'superadmin';
  const password=process.env.SUPERADMIN_PASSWORD||randomBytes(12).toString('base64url');
  const userId=id();db.prepare("INSERT INTO users(id,role,name,username,password_hash,active) VALUES(?,'super_admin','Super Admin',?,?,1)").run(userId,username,bcrypt.hashSync(password,12));await ensureCredential(userId);
  console.log('\nFIRST SUPER ADMIN LOGIN (save these credentials; password will not be shown again)');console.log(`Username: ${username}`);console.log(`Password: ${password}\n`);
}
await connectCredentialStore();
await bootstrapSuperAdmin();
const host=process.env.API_HOST||process.env.HOST||'0.0.0.0';
const server=app.listen(port,host,()=>console.log(`CM Library API listening on http://${host}:${port}/v1`));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(async()=>{db.close();await mongoClient?.close();process.exit(0);}));
