import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

const source = await readFile('src/utils/razorpayCheckout.ts', 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;

async function runCheckout(mode) {
  const exports = {};
  class MockCheckout {
    constructor(options) { this.options = options; this.handlers = {}; globalThis.checkout = this; }
    on(event, handler) { this.handlers[event] = handler; }
    open() {
      if (mode === 'success') this.options.handler({ razorpay_order_id: 'order_test', razorpay_payment_id: 'pay_test', razorpay_signature: 'signature' });
      if (mode === 'failure') this.handlers['payment.failed']({ error: { description: 'Card declined' } });
      if (mode === 'cancel') this.options.modal.ondismiss();
    }
  }
  const context = { exports, module: { exports }, window: { Razorpay: MockCheckout }, document: {}, Promise, Error };
  vm.runInNewContext(compiled, context);
  return context.module.exports.openRazorpayCheckout({ key: 'rzp_test', order_id: 'order_test' });
}

const success = await runCheckout('success');
assert.equal(success.razorpay_payment_id, 'pay_test', 'checkout success resolves payment details');
await assert.rejects(runCheckout('failure'), /Card declined/, 'checkout payment.failed event reaches the caller');
await assert.rejects(runCheckout('cancel'), /cancelled/, 'checkout dismissal reaches the caller');

const exports = {};
const context = { exports, module: { exports }, window: {}, document: {}, Promise, Error };
vm.runInNewContext(compiled, context);
await assert.rejects(context.module.exports.openRazorpayCheckout({}), /did not load/, 'missing checkout script is reported');

console.log('Razorpay checkout smoke test passed: successful handler, payment.failed, user dismissal, and missing checkout script.');
