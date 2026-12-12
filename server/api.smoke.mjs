import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createHmac, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve('.');
const temp = await mkdtemp(join(tmpdir(), 'cm-library-api-'));
const port = 41000 + Math.floor(Math.random() * 10000);
const gatewayServer = createServer();
const gatewayOrders = new Map();
const gatewayPayments = new Map();
let gatewayOrderNumber = 0;
let gatewayOrderFailureStatus = 0;
let gatewayPaymentFailureStatus = 0;
let gatewayCaptureFailureStatus = 0;
gatewayServer.on('request', async (req, res) => {
  const chunks=[];for await (const chunk of req)chunks.push(chunk);
  const body=Buffer.concat(chunks).toString('utf8');
  const auth=req.headers.authorization;
  const expectedAuth=`Basic ${Buffer.from('rzp_test_smoke:smoke-key-secret').toString('base64')}`;
  if(auth!==expectedAuth){res.writeHead(401,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{code:'BAD_REQUEST_ERROR',description:'Invalid mock credentials'}}));return;}
  if(req.method==='POST'&&req.url==='/v1/orders'){
    if(gatewayOrderFailureStatus){const status=gatewayOrderFailureStatus;gatewayOrderFailureStatus=0;res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{code:status===401?'BAD_REQUEST_ERROR':'GATEWAY_ERROR',description:'Mock order failure'}}));return;}
    const orderInput=JSON.parse(body);gatewayOrderNumber+=1;const id=`order_test_${String(gatewayOrderNumber).padStart(6,'0')}`;
    const order={id,amount:orderInput.amount,currency:orderInput.currency,status:'created',receipt:orderInput.receipt,notes:orderInput.notes};gatewayOrders.set(id,order);
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(order));return;
  }
  const paymentMatch=req.method==='GET'&&req.url?.match(/^\/v1\/payments\/([^/?]+)/);
  if(paymentMatch){if(gatewayPaymentFailureStatus){const status=gatewayPaymentFailureStatus;gatewayPaymentFailureStatus=0;res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{code:'GATEWAY_ERROR',description:'Mock payment lookup failure'}}));return;}const payment=gatewayPayments.get(decodeURIComponent(paymentMatch[1]));if(!payment){res.writeHead(404,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{code:'NOT_FOUND_ERROR',description:'Mock payment missing'}}));return;}res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(payment));return;}
  const captureMatch=req.method==='POST'&&req.url?.match(/^\/v1\/payments\/([^/?]+)\/capture$/);
  if(captureMatch){if(gatewayCaptureFailureStatus){const status=gatewayCaptureFailureStatus;gatewayCaptureFailureStatus=0;res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{code:status===401?'BAD_REQUEST_ERROR':'GATEWAY_ERROR',description:'Mock capture failure'}}));return;}
    let captureInput={};try{captureInput=JSON.parse(body||'{}');}catch{}
    const id=decodeURIComponent(captureMatch[1]);
    const payment=gatewayPayments.get(id);
    if(!payment){res.writeHead(404,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{code:'NOT_FOUND_ERROR',description:'Mock payment missing'}}));return;}
    const updated={...payment,status:'captured',amount:captureInput.amount??payment.amount,currency:captureInput.currency||payment.currency};
    gatewayPayments.set(id,updated);
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(updated));return;}
  res.writeHead(404,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{code:'NOT_FOUND_ERROR',description:'Mock route missing'}}));
});
await new Promise((resolveListen,reject)=>{gatewayServer.once('error',reject);gatewayServer.listen(0,'127.0.0.1',resolveListen);});
const gatewayOrigin=`http://127.0.0.1:${gatewayServer.address().port}`;
const base = `http://127.0.0.1:${port}/v1`;
const dbPath=join(temp,'test.sqlite');
const paymentKeyId='rzp_test_smoke',paymentKeySecret='smoke-key-secret',webhookSecret='smoke-webhook-secret';
const child = spawn(process.execPath, ['server/index.mjs'], {
  cwd: root,
  env: { ...process.env, NODE_ENV:'test', API_PORT: String(port), DB_PATH: dbPath, RAZORPAY_KEY_ID:paymentKeyId, RAZORPAY_KEY_SECRET:paymentKeySecret, RAZORPAY_WEBHOOK_SECRET:webhookSecret, RAZORPAY_TEST_API_ORIGIN:gatewayOrigin, JWT_SECRET: randomBytes(48).toString('base64url'), SUPERADMIN_USERNAME: 'smoke-root', SUPERADMIN_PASSWORD: 'SmokeTestPass2026!' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverOutput = '';
child.stdout.on('data', (chunk) => { serverOutput += chunk.toString(); });
child.stderr.on('data', (chunk) => { serverOutput += chunk.toString(); });

async function request(path, { method = 'GET', body, token } = {}) {
  const response = await fetch(`${base}/${path}`, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = response.status === 204 ? undefined : response.headers.get('content-type')?.includes('application/json') ? await response.json() : await response.text();
  return { response, data };
}

function sqliteGet(sql, params=[]) {
  const script="import json,sqlite3,sys; c=sqlite3.connect(sys.argv[1]); c.row_factory=sqlite3.Row; r=c.execute(sys.argv[2],json.load(sys.stdin)).fetchone(); print(json.dumps(dict(r) if r else None))";
  const result=spawnSync(process.env.PYTHON||'python',['-c',script,dbPath,sql],{input:JSON.stringify(params),encoding:'utf8',windowsHide:true});
  assert.equal(result.status,0,result.stderr);
  return JSON.parse(result.stdout);
}
const paymentSignature=(orderId,paymentId)=>createHmac('sha256',paymentKeySecret).update(`${orderId}|${paymentId}`).digest('hex');
const webhookSignature=body=>createHmac('sha256',webhookSecret).update(body).digest('hex');
function checkoutDetails(suffix,planId='basic') { return {adminName:`Checkout ${suffix}`,adminMobile:`9123456${String(suffix).padStart(4,'0')}`,adminUsername:`checkout-${suffix}`,adminPassword:'CheckoutPass2026!',libraryName:`Checkout Library ${suffix}`,place:'Indore',seatCount:5,privacyAccepted:true,planId}; }
async function createCheckoutOrder(suffix,planId='basic') { const result=await request('library-applications/checkout-order',{method:'POST',body:checkoutDetails(suffix,planId)});return result; }
async function postWebhook(event,signature=webhookSignature(event)) { return fetch(`${base}/payments/razorpay/webhook`,{method:'POST',headers:{'Content-Type':'application/json','x-razorpay-signature':signature},body:event}); }

try {
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt++) {
    if (child.exitCode !== null) throw new Error(`API exited during startup.\n${serverOutput}`);
    try { const r = await fetch(`${base}/health`); if (r.ok) { ready = true; break; } } catch {}
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  assert.ok(ready, `API did not start.\n${serverOutput}`);
  const appPage = await fetch(`${base.replace('/v1', '')}/`);
  const appHtml = await appPage.text();
  assert.equal(appPage.status, 200, `App root did not serve successfully: ${appHtml}`);
  assert.match(appHtml, /<html/i);

  const superLogin = await request('auth/login', { method: 'POST', body: { identifier: 'smoke-root', pin: 'SmokeTestPass2026!' } });
  assert.equal(superLogin.data.role, 'super_admin');
  const rootToken = superLogin.data.accessToken;
  assert.equal((await request('super-admin/libraries')).response.status, 401, 'super-admin routes require authentication');
  const application = await request('library-applications', { method: 'POST', body: { adminName: 'Smoke Admin', adminMobile: '9100000001', adminUsername: 'smoke-admin', adminPassword: 'SmokeAdminPass2026!', libraryName: 'Smoke Library', place: 'Indore', seatCount: 12, privacyAccepted: true } });
  assert.equal(application.response.status, 201);
  const decision = await request(`super-admin/library-applications/${application.data.applicationId}/review`, { method: 'POST', token: rootToken, body: { decision: 'approve', subscription: { plan: 'Monthly', amount: 499, startsOn: '2026-11-15', endsOn: '2026-12-15', paymentStatus: 'paid' } } });
  assert.equal(decision.response.status, 204);
  const adminLogin = await request('auth/login', { method: 'POST', body: { identifier: 'smoke-admin', pin: 'SmokeAdminPass2026!' } });
  assert.equal(adminLogin.data.role, 'library_admin');
  const adminToken = adminLogin.data.accessToken;
  assert.equal((await request('admin/dashboard', { token: superLogin.data.accessToken })).response.status, 403, 'super-admin cannot access library-admin routes');
  const dashboard = await request('admin/dashboard', { token: adminToken });
  assert.match(dashboard.data.publicCode, /^GL-\d{6}$/);
  const directMember = await request('admin/students', { method: 'POST', token: adminToken, body: { name: 'Direct Member', mobile: '9100000003', pin: '5678', seatNumber: 1, fee: 499 } });
  assert.equal(directMember.response.status, 201);
  assert.equal(directMember.data.seatShift, 'full_day');
  const convertBooking = await request(`admin/students/${directMember.data.studentId}/seat`, { method: 'PATCH', token: adminToken, body: { seatNumber: 1, seatShift: 'first_half' } });
  assert.equal(convertBooking.response.status, 204, 'admin can turn a legacy full-day assignment into a half-day slot');
  const secondHalfMember = await request('admin/students', { method: 'POST', token: adminToken, body: { name: 'Second Half Member', mobile: '9100000004', pin: '5678', seatNumber: 1, seatShift: 'second_half', fee: 249 } });
  assert.equal(secondHalfMember.response.status, 201, 'opposite half-day slots may share a physical seat');
  const conflictingUpdate = await request(`admin/students/${directMember.data.studentId}/seat`, { method: 'PATCH', token: adminToken, body: { seatNumber: 1, seatShift: 'full_day' } });
  assert.equal(conflictingUpdate.response.status, 409, 'an existing booking cannot be expanded over another student');
  const seatSlots = await request('admin/students?status=active&sort=seat', { token: adminToken });
  assert.equal(seatSlots.response.status, 200, JSON.stringify(seatSlots.data));
  assert.ok(Array.isArray(seatSlots.data), JSON.stringify(seatSlots.data));
  assert.deepEqual(seatSlots.data.filter((student) => student.seatNumber === 1).map((student) => student.seatShift).sort(), ['first_half','second_half']);
  const overlappingHalf = await request('admin/students', { method: 'POST', token: adminToken, body: { name: 'Overlapping Member', mobile: '9100000005', pin: '5678', seatNumber: 1, seatShift: 'first_half', fee: 249 } });
  assert.equal(overlappingHalf.response.status, 409, 'same half-day slot cannot be booked twice');
  const conflictingFullDay = await request('admin/students', { method: 'POST', token: adminToken, body: { name: 'Full Day Member', mobile: '9100000006', pin: '5678', seatNumber: 1, seatShift: 'full_day', fee: 499 } });
  assert.equal(conflictingFullDay.response.status, 409, 'full-day booking conflicts with both half-day slots');
  const occupiedDashboard = await request('admin/dashboard', { token: adminToken });
  assert.equal(occupiedDashboard.data.occupiedSeats, 1, 'a seat shared across half-day slots counts as one physical seat');
  const memberList = await request('admin/students?status=active&search=Direct', { token: adminToken });
  assert.equal(memberList.data.length, 1);
  const month = new Date().toISOString().slice(0, 7);
  const feeRecord = await request('admin/fees', { method: 'POST', token: adminToken, body: { studentId: directMember.data.studentId, amount: 499, feeMonth: month } });
  assert.equal(feeRecord.response.status, 201);
  const paidMembers = await request('admin/students?status=active&search=Direct', { token: adminToken });
  assert.equal(paidMembers.data[0].feePaid, 1, 'recorded fee should show as paid');
  const reverseFee = await request(`admin/fees/${directMember.data.studentId}/${month}`, { method: 'DELETE', token: adminToken });
  assert.equal(reverseFee.response.status, 204, 'admin should be able to mark the current month unpaid');
  const unpaidMembers = await request('admin/students?status=active&search=Direct', { token: adminToken });
  assert.equal(unpaidMembers.data[0].feePaid, 0, 'reversed fee should show as unpaid');
  const restoredFee = await request('admin/fees', { method: 'POST', token: adminToken, body: { studentId: directMember.data.studentId, amount: 499, feeMonth: month } });
  assert.equal(restoredFee.response.status, 201, 'admin should be able to record the payment again');
  assert.equal((await request('admin/fees', { method: 'POST', token: adminToken, body: { studentId: directMember.data.studentId, amount: 499, feeMonth: month } })).response.status, 409, 'duplicate monthly fee payments are rejected');
  const expense = await request('admin/expenses', { method: 'POST', token: adminToken, body: { title: 'Electricity', category: 'Utilities', amount: 100 } });
  assert.equal(expense.response.status, 201);
  const reminder = await request('admin/notices', { method: 'POST', token: adminToken, body: { title: 'Quiet hours', message: 'Please keep the reading room quiet.' } });
  assert.equal(reminder.response.status, 201);
  const assistant = await request('admin/assistant?question=What%20is%20my%20library%20ID%3F', { token: adminToken });
  assert.ok(assistant.data.answer.includes(dashboard.data.publicCode));
  const report = await request(`admin/reports.csv?month=${month}`, { token: adminToken });
  assert.ok(report.response.headers.get('content-type').includes('text/csv'));
  assert.match(report.data, /Direct Member/);
  const adminQr = await request('admin/attendance/qr', { token: adminToken });
  assert.match(adminQr.data.qrPayload, /^CM-LIBRARY-ENTRY:[\w-]+:[A-Za-z0-9_-]+$/);
  assert.match(adminQr.data.qrDataUrl, /^data:image\/png;base64,/);
  const sameAdminQr = await request('admin/attendance/qr', { token: adminToken });
  assert.equal(sameAdminQr.data.qrPayload, adminQr.data.qrPayload, 'The library attendance QR remains stable.');
  const studentRequest = await request('students/register', { method: 'POST', body: { name: 'Smoke Student', mobile: '9100000002', pin: '1234', libraryId: application.data.applicationId, privacyAccepted: true, ageConfirmed: true } });
  assert.equal(studentRequest.response.status, 201);
  const pendingLogin = await request('auth/login', { method: 'POST', body: { identifier: '9100000002', pin: '1234' } });
  assert.equal(pendingLogin.response.status, 403);
  const approveStudent = await request(`admin/students/${studentRequest.data.studentId}/approve`, { method: 'POST', token: adminToken, body: { seatNumber: 3, seatShift: 'second_half', fee: 499 } });
  assert.equal(approveStudent.response.status, 201);
  const studentLogin = await request('auth/login', { method: 'POST', body: { identifier: '9100000002', pin: '1234' } });
  assert.equal(studentLogin.data.role, 'student');
  assert.equal(studentLogin.data.account.seatNumber, 3);
  assert.equal(studentLogin.data.account.seatShift, 'second_half');
  const studentToken = studentLogin.data.accessToken;
  assert.equal((await request('admin/dashboard', { token: studentToken })).response.status, 403, 'student cannot access admin routes');
  const scanIn = await request('attendance/scan', { method: 'POST', token: studentToken, body: { qrValue: adminQr.data.qrPayload } });
  assert.equal(scanIn.data.status, 'checked_in');
  assert.ok(scanIn.data.checkInAt);
  const activeAttendance = await request(`students/attendance?month=${new Date().toISOString().slice(0,7)}`, { token: studentToken });
  assert.equal(activeAttendance.data[0].checkOutAt, null);
  assert.ok(activeAttendance.data[0].durationSeconds >= 0);
  const scanOut = await request('attendance/checkout', { method: 'POST', token: studentToken });
  assert.equal(scanOut.data.status, 'checked_out');
  assert.ok(scanOut.data.checkOutAt);
  assert.ok(scanOut.data.durationSeconds >= 0);
  await request('auth/forgot-pin', { method: 'POST', body: { mobile: '9100000002' } });
  const resets = await request('admin/pin-resets', { token: adminToken });
  assert.equal(resets.data.length, 1);
  const reset = await request(`admin/pin-resets/${resets.data[0].id}/reset`, { method: 'POST', token: adminToken, body: { newPin: '4321' } });
  assert.equal(reset.response.status, 204);
  const afterPinReset = await request('auth/login', { method: 'POST', body: { identifier: '9100000002', pin: '4321' } });
  assert.equal(afterPinReset.data.role, 'student');
  const subscriptions = await request('super-admin/subscriptions', { token: rootToken });
  assert.equal(subscriptions.data.length, 1);
  const libraryProfiles = await request('super-admin/libraries', { token: rootToken });
  assert.equal(libraryProfiles.data.length, 1);
  assert.equal(libraryProfiles.data[0].name, 'Smoke Library');
  assert.equal(libraryProfiles.data[0].adminUsername, 'smoke-admin');
  assert.equal(libraryProfiles.data[0].activeMembers, 3);
  assert.equal(libraryProfiles.data[0].occupiedSeats, 2, 'Super Admin occupancy counts physical seats, not student slots');
  assert.equal(libraryProfiles.data[0].revenueThisMonth, 499);
  assert.equal(libraryProfiles.data[0].subscription.amount, 499);
  const superStudents = await request(`super-admin/libraries/${application.data.applicationId}/students`, { token: rootToken });
  assert.equal(superStudents.data.length, 3);
  const feeUpdate = await request(`super-admin/libraries/${application.data.applicationId}/students/${directMember.data.studentId}`, { method: 'PATCH', token: rootToken, body: { monthlyFee: 599 } });
  assert.equal(feeUpdate.response.status, 204);
  const seatUpdate = await request(`super-admin/libraries/${application.data.applicationId}`, { method: 'PATCH', token: rootToken, body: { seatCount: 70 } });
  assert.equal(seatUpdate.response.status, 204);
  const subscriptionUpdate = await request(`super-admin/libraries/${application.data.applicationId}/subscriptions`, { method: 'POST', token: rootToken, body: { plan: 'Premium', amount: 1000, startsOn: '2026-11-15', endsOn: '2026-12-15', paymentStatus: 'paid' } });
  assert.equal(subscriptionUpdate.response.status, 201);
  const updatedLibraryProfiles = await request('super-admin/libraries', { token: rootToken });
  assert.equal(updatedLibraryProfiles.data[0].seatCount, 70);
  assert.equal(updatedLibraryProfiles.data[0].subscription.plan, 'Premium');
  assert.equal(updatedLibraryProfiles.data[0].subscription.amount, 1000);
  const passwordChange = await request('super-admin/me/password', { method: 'POST', token: rootToken, body: { currentPassword: 'SmokeTestPass2026!', nextPassword: 'NextSmokePass2026!' } });
  assert.equal(passwordChange.response.status, 204);
  const changedPasswordLogin = await request('auth/login', { method: 'POST', body: { identifier: 'smoke-root', pin: 'NextSmokePass2026!' } });
  assert.equal(changedPasswordLogin.data.role, 'super_admin');

  // Exercise order creation and payment confirmation against a loopback Razorpay API mock.
  gatewayOrderFailureStatus=401;
  const gatewayUnauthorized=await createCheckoutOrder('401');
  assert.equal(gatewayUnauthorized.response.status,401,'Razorpay authentication failure is surfaced as 401');
  gatewayOrderFailureStatus=500;
  assert.equal((await createCheckoutOrder('500')).response.status,500,'Razorpay server failure is surfaced as 500');
  assert.equal((await createCheckoutOrder('small','basic')).response.status,201,'server uses the configured plan amount');
  const firstPaidOrder=(await createCheckoutOrder('paid')).data;
  assert.equal(firstPaidOrder.amount,100);
  assert.equal(firstPaidOrder.currency,'INR');
  assert.equal(firstPaidOrder.keyId,paymentKeyId);
  assert.ok(!JSON.stringify(firstPaidOrder).includes(paymentKeySecret),'secret is never returned to the browser');
  const paidDetails={applicationId:firstPaidOrder.applicationId,razorpay_order_id:firstPaidOrder.orderId,razorpay_payment_id:'pay_smoke_captured',razorpay_signature:paymentSignature(firstPaidOrder.orderId,'pay_smoke_captured')};
  const unpaidCount=sqliteGet("SELECT COUNT(*) AS n FROM subscriptions WHERE library_id=?",[firstPaidOrder.applicationId]).n;
  gatewayPayments.set(paidDetails.razorpay_payment_id,{id:paidDetails.razorpay_payment_id,order_id:firstPaidOrder.orderId,amount:100,currency:'INR',status:'authorized'});
  gatewayCaptureFailureStatus=500;
  assert.equal((await request('library-subscriptions/verify',{method:'POST',body:paidDetails})).response.status,409,'authorized payment cannot activate subscription when capture fails');
  assert.equal(sqliteGet("SELECT COUNT(*) AS n FROM subscriptions WHERE library_id=?",[firstPaidOrder.applicationId]).n,unpaidCount,'uncaptured payment leaves subscription unchanged');
  gatewayCaptureFailureStatus=0;
  gatewayPayments.set(paidDetails.razorpay_payment_id,{...gatewayPayments.get(paidDetails.razorpay_payment_id),status:'failed'});
  assert.equal((await request('library-subscriptions/verify',{method:'POST',body:paidDetails})).response.status,409,'failed payment cannot activate subscription');
  gatewayPayments.set(paidDetails.razorpay_payment_id,{...gatewayPayments.get(paidDetails.razorpay_payment_id),status:'captured',amount:99});
  assert.equal((await request('library-subscriptions/verify',{method:'POST',body:paidDetails})).response.status,409,'amount mismatch cannot activate subscription');
  gatewayPayments.set(paidDetails.razorpay_payment_id,{...gatewayPayments.get(paidDetails.razorpay_payment_id),amount:100,currency:'USD'});
  assert.equal((await request('library-subscriptions/verify',{method:'POST',body:paidDetails})).response.status,409,'currency mismatch cannot activate subscription');
  gatewayPayments.set(paidDetails.razorpay_payment_id,{...gatewayPayments.get(paidDetails.razorpay_payment_id),currency:'INR',order_id:'order_wrong'});
  assert.equal((await request('library-subscriptions/verify',{method:'POST',body:paidDetails})).response.status,409,'order mismatch cannot activate subscription');
  gatewayPayments.set(paidDetails.razorpay_payment_id,{...gatewayPayments.get(paidDetails.razorpay_payment_id),order_id:firstPaidOrder.orderId});
  assert.equal((await request('library-subscriptions/verify',{method:'POST',body:{...paidDetails,razorpay_signature:'0'.repeat(64)}})).response.status,400,'invalid signature rejected');
  assert.equal((await request('library-subscriptions/verify',{method:'POST',body:{applicationId:firstPaidOrder.applicationId}})).response.status,400,'missing payment fields rejected');
  assert.equal((await request('library-subscriptions/verify',{method:'POST',body:paidDetails})).response.status,200,'captured payment with valid signature activates subscription');
  assert.equal((await request('library-subscriptions/verify',{method:'POST',body:paidDetails})).response.status,200,'same payment verification is idempotent');
  assert.equal((await request('library-subscriptions/verify',{method:'POST',body:{...paidDetails,razorpay_payment_id:'pay_other',razorpay_signature:paymentSignature(firstPaidOrder.orderId,'pay_other')}})).response.status,409,'different payment cannot reuse an already-paid order');
  assert.equal(sqliteGet('SELECT COUNT(*) AS n FROM subscriptions WHERE razorpay_order_id=?',[firstPaidOrder.orderId]).n,1,'one subscription is activated per order');
  const autoCaptureOrder=(await createCheckoutOrder('autocap')).data;
  const autoCaptureDetails={applicationId:autoCaptureOrder.applicationId,razorpay_order_id:autoCaptureOrder.orderId,razorpay_payment_id:'pay_smoke_authorized_capture',razorpay_signature:paymentSignature(autoCaptureOrder.orderId,'pay_smoke_authorized_capture')};
  gatewayPayments.set(autoCaptureDetails.razorpay_payment_id,{id:autoCaptureDetails.razorpay_payment_id,order_id:autoCaptureOrder.orderId,amount:100,currency:'INR',status:'authorized'});
  const autoCaptureVerify=(await request('library-subscriptions/verify',{method:'POST',body:autoCaptureDetails}));
  assert.equal(autoCaptureVerify.response.status,200,'authorized payment is captured automatically and activates subscription');
  assert.equal(autoCaptureVerify.data.status,'paid');
  assert.equal(sqliteGet('SELECT COUNT(*) AS n FROM subscriptions WHERE razorpay_order_id=?',[autoCaptureOrder.orderId]).n,1,'auto-captured subscription activated');
  assert.equal((await request('library-subscriptions/verify',{method:'POST',body:{...paidDetails,razorpay_order_id:'order_unknown_123'}})).response.status,404,'unknown order rejected');

  const webhookOrder=(await createCheckoutOrder('webhook')).data;
  const webhookPayment={id:'pay_webhook_captured',order_id:webhookOrder.orderId,amount:100,currency:'INR',status:'captured'};
  gatewayPayments.set(webhookPayment.id,webhookPayment);
  const webhookEvent=JSON.stringify({event:'payment.captured',payload:{payment:{entity:webhookPayment}}});
  assert.equal((await postWebhook(webhookEvent,'bad-signature')).status,400,'invalid webhook signature rejected');
  assert.equal((await fetch(`${base}/payments/razorpay/webhook`,{method:'POST',headers:{'Content-Type':'text/plain','x-razorpay-signature':webhookSignature(webhookEvent)},body:webhookEvent})).status,400,'webhook without JSON raw-body parser content type is rejected safely');
  const unsignedStatusEvent=JSON.stringify({event:'payment.captured',payload:{payment:{entity:{...webhookPayment,status:'authorized'}}}});
  assert.equal((await postWebhook(unsignedStatusEvent)).status,404,'captured event cannot activate unless payment entity is captured');
  assert.equal((await postWebhook(webhookEvent)).status,200,'raw-body signed captured webhook accepted');
  assert.equal((await postWebhook(webhookEvent)).status,200,'replayed captured webhook is idempotent');
  assert.equal(sqliteGet('SELECT COUNT(*) AS n FROM subscriptions WHERE razorpay_order_id=?',[webhookOrder.orderId]).n,1,'webhook replay does not duplicate subscription');
  const failedOrder=(await createCheckoutOrder('failed')).data;
  const failedWebhook=JSON.stringify({event:'payment.failed',payload:{payment:{entity:{id:'pay_webhook_failed',order_id:failedOrder.orderId,amount:100,currency:'INR',status:'failed'}}}});
  assert.equal((await postWebhook(failedWebhook)).status,200,'signed payment.failed webhook is acknowledged');
  assert.equal(sqliteGet('SELECT COUNT(*) AS n FROM subscriptions WHERE library_id=?',[failedOrder.applicationId]).n,0,'failed webhook does not activate subscription');

  const expired=await request(`super-admin/libraries/${application.data.applicationId}/subscriptions`,{method:'POST',token:rootToken,body:{plan:'Expired',amount:1,startsOn:'2020-01-01',endsOn:'2020-01-31',paymentStatus:'paid'}});
  assert.equal(expired.response.status,201);
  const expiredAdminLogin=await request('auth/login',{method:'POST',body:{identifier:'smoke-admin',pin:'SmokeAdminPass2026!'}});
  assert.equal((await request('admin/students',{token:expiredAdminLogin.data.accessToken})).response.status,403,'expired subscription blocks normal admin operations');
  assert.equal((await request('admin/subscriptions/checkout-order',{method:'POST',token:expiredAdminLogin.data.accessToken,body:{planId:'basic'}})).response.status,201,'expired library retains access to renewal checkout');
  console.log('CM Library API smoke test passed: authentication/authorization, registration, seat overlap, attendance, duplicate fees, subscription expiry and renewal, Razorpay mock order/auth errors, signature and captured-status verification, amount/currency/order validation, retry/failure, raw-body webhook validation, and duplicate activation prevention.');
} catch (error) {
  console.error(error);
  if (serverOutput) console.error(serverOutput);
  process.exitCode = 1;
} finally {
  child.kill('SIGTERM');
  await new Promise((resolveWait) => setTimeout(resolveWait, 200));
  await new Promise((resolveClose) => gatewayServer.close(resolveClose));
  await rm(temp, { recursive: true, force: true });
}
