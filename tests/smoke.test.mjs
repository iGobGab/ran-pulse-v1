import assert from 'assert/strict';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_DIR = path.resolve(__dirname, '..');
const PORT = 3094;
const BASE = `http://127.0.0.1:${PORT}`;

async function waitForHealth(timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/api/v1/health`);
      if (res.ok) return;
    } catch {
      // wait
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server did not respond on ${BASE}/api/v1/health within ${timeoutMs}ms`);
}

async function req(urlPath, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

const server = spawn(process.execPath, ['./node_modules/tsx/dist/cli.mjs', 'server.ts', '--prod'], {
  cwd: PROJECT_DIR,
  env: {
    ...process.env,
    PORT: String(PORT),
    NODE_ENV: 'production',
    ENABLE_DEMO_LOGIN: 'false',
    ALLOW_HEADER_ACTOR: 'false',
    ADMIN_INITIAL_PASSWORD: 'ci-strong-password',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let logs = '';
server.stdout.on('data', (d) => (logs += d.toString()));
server.stderr.on('data', (d) => (logs += d.toString()));

try {
  await waitForHealth();

  // 1. Healthcheck
  const health = await req('/api/v1/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.status, 'ok');

  // 2. Hardened production auth: /auth/config reports demoLoginEnabled=false & /auth/identities requires token
  const cfg = await req('/api/v1/auth/config');
  assert.equal(cfg.status, 200);
  assert.equal(cfg.json.demoLoginEnabled, false);

  const unauthIds = await req('/api/v1/auth/identities');
  assert.equal(unauthIds.status, 401);

  // 3. Login with ADMIN_INITIAL_PASSWORD
  const login = await req('/api/v1/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'ci-strong-password' },
  });
  assert.equal(login.status, 200);
  assert.ok(login.json.token);
  const adminToken = login.json.token;

  // 4. Site Locations server-side pagination + validation preview
  const sitesPage = await req('/api/v1/site-locations?page=1&pageSize=10', { token: adminToken });
  assert.equal(sitesPage.status, 200);
  assert.ok(sitesPage.json.pagination.total >= 8);

  const preview = await req('/api/v1/site-locations/preview', {
    method: 'POST',
    token: adminToken,
    body: {
      rows: [
        { LOCATION_ID: '100001', SITE_CODE: 'SDABA', SYSTEM: '4G1800', LATITUDE_WGS84: '13.7284' },
        { LOCATION_ID: '', SITE_CODE: 'BAD01', SYSTEM: '4G1800', LATITUDE_WGS84: '999' },
      ],
    },
  });
  assert.equal(preview.status, 200);
  assert.equal(preview.json.updateCount, 1);
  assert.equal(preview.json.invalidCount, 1);

  // 5. Admin Mode & RBAC enforcement
  const testMode = await req('/api/v1/admin/mode', {
    method: 'PUT',
    token: adminToken,
    body: { mode: 'TEST' },
  });
  assert.equal(testMode.status, 200);
  assert.equal(testMode.json.mode, 'TEST');

  const backLive = await req('/api/v1/admin/mode', {
    method: 'PUT',
    token: adminToken,
    body: { mode: 'LIVE' },
  });
  assert.equal(backLive.status, 200);

  console.log('ALL PRODUCTION SMOKE TESTS PASSED (5/5)');
} catch (err) {
  console.error('SMOKE TEST FAILED:', err);
  console.error('\n--- Server Logs ---\n' + logs);
  process.exit(1);
} finally {
  server.kill();
}
