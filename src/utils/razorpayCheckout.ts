export type RazorpayCheckoutResult = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

type RazorpayCheckout = {
  open: () => void;
  on: (event: string, handler: (event: { error?: { description?: string } }) => void) => void;
};

declare global {
  interface Window { Razorpay?: new (options: Record<string, unknown>) => RazorpayCheckout }
}

export function loadRazorpayCheckout() {
  return new Promise<void>((resolve, reject) => {
    if (typeof window === 'undefined') return reject(new Error('Razorpay checkout is available on the website only.'));
    if (window.Razorpay) return resolve();
    const existing = document.querySelector<HTMLScriptElement>('script[data-razorpay-checkout]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Could not load Razorpay checkout.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.dataset.razorpayCheckout = 'true';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Could not load Razorpay checkout.'));
    document.head.appendChild(script);
  });
}

export function openRazorpayCheckout(options: Record<string, unknown>) {
  return new Promise<RazorpayCheckoutResult>((resolve, reject) => {
    const Checkout = typeof window !== 'undefined' ? window.Razorpay : undefined;
    if (!Checkout) return reject(new Error('Razorpay checkout did not load. Please try again.'));
    const checkout = new Checkout({ ...options, handler: resolve, modal: { ondismiss: () => reject(new Error('Payment was cancelled. You can try again.')) } });
    checkout.on('payment.failed', event => reject(new Error(event.error?.description || 'Payment failed. Please try again.')));
    checkout.open();
  });
}
