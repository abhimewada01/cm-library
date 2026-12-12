import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import net from 'node:net';
import { parse as parseDotenv } from 'dotenv';

async function portIsAvailable(port) {
  return new Promise((resolvePort) => {
    const probe = net.createServer();
    probe.once('error', () => resolvePort(false));
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolvePort(true)));
  });
}

const requestedWebPort = Number(process.env.WEB_PORT || 8084);
let webPort = requestedWebPort;
if (!(await portIsAvailable(webPort))) {
  do { webPort += 1; } while (webPort < requestedWebPort + 20 && !(await portIsAvailable(webPort)));
  if (!(await portIsAvailable(webPort))) {
    console.error(`No available website preview port found near ${requestedWebPort}. Set WEB_PORT to a free port and retry.`);
    process.exit(1);
  }
  console.log(`Website port ${requestedWebPort} is already in use; using ${webPort} instead.`);
}

const previewDir = process.env.LOCAL_PREVIEW_DIR || join(tmpdir(), 'cm-library-local-preview');
mkdirSync(previewDir, { recursive: true });
const emptyEnvPath = join(previewDir, 'empty.env');
writeFileSync(emptyEnvPath, '', { flag: 'w' });
let localConfig = {};
try { localConfig = parseDotenv(readFileSync(resolve('.env'))); } catch {}
const localKeyId = (process.env.RAZORPAY_KEY_ID || localConfig.RAZORPAY_KEY_ID || '').trim();
const localKeySecret = process.env.RAZORPAY_KEY_SECRET || localConfig.RAZORPAY_KEY_SECRET || '';
const localWebhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || localConfig.RAZORPAY_WEBHOOK_SECRET || '';
const hasTestRazorpayKey = localKeyId.startsWith('rzp_test_') && Boolean(localKeySecret.trim());
const previewEnv = {
  ...process.env,
  DOTENV_CONFIG_PATH: emptyEnvPath,
  HOST: process.env.HOST || '127.0.0.1',
  WEB_PORT: String(webPort),
  API_HOST: process.env.API_HOST || '0.0.0.0',
  DB_PATH: process.env.DB_PATH || join(previewDir, 'library.sqlite'),
  RAZORPAY_KEY_ID: hasTestRazorpayKey ? localKeyId : '',
  RAZORPAY_KEY_SECRET: hasTestRazorpayKey ? localKeySecret : '',
  RAZORPAY_WEBHOOK_SECRET: hasTestRazorpayKey ? localWebhookSecret : '',
  MONGODB_URI: '',
  JWT_SECRET: process.env.JWT_SECRET || 'local-preview-only-secret-keep-out-of-production-123456',
  SUPERADMIN_USERNAME: process.env.SUPERADMIN_USERNAME || 'local-preview-admin',
  SUPERADMIN_PASSWORD: process.env.SUPERADMIN_PASSWORD || 'LocalPreviewOnly-Access-2026!',
};

const services = [
  ['CM Library API', ['server/index.mjs']],
  ['CM Library website', ['server/web-preview.mjs']],
];
const apiPort = Number(previewEnv.API_PORT || 4000);

const children = [];
for (const [label, args] of services) {
  const child = spawn(process.execPath, args, {
    stdio: 'inherit',
    env: previewEnv,
    cwd: resolve('.'),
    windowsHide: true,
  });
  children.push({ label, child });
  child.on('error', (error) => console.error(`${label} could not start: ${error.message}`));
  child.on('exit', (code) => {
    if (code && code !== 0) console.error(`${label} exited with code ${code}.`);
    for (const entry of children) {
      if (entry.child !== child && entry.child.exitCode === null) entry.child.kill();
    }
  });
}

writeFileSync(join(previewDir, 'local-preview.pid'), String(process.pid));
console.log(`Starting local preview services (API port ${apiPort}, website port ${webPort}).`);
console.log(`Open http://127.0.0.1:${webPort}/login`);
console.log('Keep this terminal open. Press Ctrl+C to stop both services.');
console.log(hasTestRazorpayKey ? 'Razorpay test mode is configured for this local preview.' : 'Razorpay is disabled locally until test-mode credentials are configured.');

await Promise.all(children.map(({ child }) => new Promise((resolveExit) => {
  if (child.exitCode !== null) return resolveExit(child.exitCode);
  child.once('exit', resolveExit);
})));
