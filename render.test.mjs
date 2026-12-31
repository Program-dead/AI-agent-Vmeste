import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { request } from 'node:http';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { openAccountStore } from './account-store.mjs';
import { readRuntimeConfig, requestAddress, validDemoLogin, validDemoPassword, validRequestHost, validMutationOrigin } from './runtime-config.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const publicOrigin = 'https://vmeste-test.onrender.com';
const publicHost = new URL(publicOrigin).host;
const password = 'Demo!0123456789abcdef0123456789abcdef';
const adminPassword = 'Demo!abcdef0123456789abcdef0123456789';
const login = 'demo-0123456789ab';
const cloud = { RENDER: 'true', DEMO_MODE: 'true', PUBLIC_ORIGIN: publicOrigin, DEMO_ADMIN_PASSWORD: adminPassword };

function environment(overrides = {}) {
  const env = { ...process.env };
  for (const key of ['RENDER', 'RENDER_EXTERNAL_URL', 'PUBLIC_ORIGIN', 'HOST', 'DEMO_MODE', 'DEMO_ADMIN_PASSWORD', 'DATA_DIR', 'PORT']) delete env[key];
  return { ...env, PORT: '0', ...overrides };
}

async function stopServer(server) {
  if (server && server.exitCode === null && server.signalCode === null && server.pid) {
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
  }
}

async function startServer(t, settings, expectedHost) {
  const server = spawn(process.execPath, ['server.mjs'], {
    cwd: root,
    env: environment(settings),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => stopServer(server));
  let output = '';
  let startupError;
  server.on('error', error => { startupError = error; });
  for (const stream of [server.stdout, server.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', chunk => { output += chunk; });
  }
  for (let attempt = 0; attempt < 200; attempt++) {
    if (startupError) throw startupError;
    if (server.exitCode !== null) break;
    const address = output.match(/^Давай вместе: http:\/\/([^:]+):([1-9]\d*)\r?\n/m);
    if (address) {
      assert.equal(address[1], expectedHost, output);
      return { server, port: Number(address[2]) };
    }
    await delay(50);
  }
  throw new Error('Тестовый сервер не запустился:\n' + output);
}

function apiFor(port, host, origin) {
  return (path, { method = 'GET', body, headers = {}, status = 200, raw = false } = {}) => new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    const mutation = method !== 'GET' && method !== 'HEAD';
    const req = request({
      hostname: '127.0.0.1', port, path, method, timeout: 8000,
      headers: {
        Host: host,
        ...(mutation && { Origin: origin, 'X-Requested-With': 'local-cabinet' }),
        ...(payload && { 'Content-Type': Buffer.isBuffer(body) ? 'application/pdf' : 'application/json', 'Content-Length': payload.length }),
        ...headers,
      },
    }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        try {
          const bytes = Buffer.concat(chunks);
          const data = raw || !bytes.length ? bytes : JSON.parse(bytes.toString());
          const matches = Array.isArray(status) ? status.includes(response.statusCode) : response.statusCode === status;
          assert.ok(matches, `${method} ${path}: expected ${status}, got ${response.statusCode}: ${bytes.toString().slice(0, 1000)}`);
          resolve({ data, headers: response.headers });
        } catch (error) { reject(error); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('HTTP request timed out')));
    req.on('error', reject);
    req.end(payload);
  });
}

function cookieFrom(response, name, path, secure, expired = false) {
  const cookies = response.headers['set-cookie'];
  assert.equal(cookies?.length, 1);
  const [cookie, ...attributes] = cookies[0].split(';').map(part => part.trim());
  assert.match(cookie, expired ? new RegExp(`^${name}=$`) : new RegExp(`^${name}=[A-Za-z0-9_-]{43}$`));
  assert.ok(attributes.includes(`Path=${path}`));
  assert.ok(attributes.includes('HttpOnly'));
  assert.ok(attributes.includes('SameSite=Strict'));
  assert.equal(attributes.includes('Secure'), secure);
  assert.ok(attributes.includes(`Max-Age=${expired ? 0 : 43200}`));
  assert.ok(!attributes.some(attribute => /^Domain=/i.test(attribute)));
  return cookie;
}

test('Конфигурация Render и точные проверки заголовков (без сети)', () => {
  const local = readRuntimeConfig({});
  assert.equal(local.host, '127.0.0.1');
  assert.equal(local.port, 3000);
  assert.equal(local.demoMode, false);
  assert.equal(local.publicOrigin, null);
  assert.equal(local.secureCookies, false);
  assert.deepEqual(requestAddress(local, 34567), { host: '127.0.0.1:34567', origin: 'http://127.0.0.1:34567' });
  const render = readRuntimeConfig({ ...cloud, PORT: '10000' });
  assert.equal(render.host, '0.0.0.0');
  assert.equal(render.port, 10000);
  assert.equal(render.demoMode, true);
  assert.equal(render.publicOrigin, publicOrigin);
  assert.equal(render.secureCookies, true);
  assert.equal(render.demoAdminPassword, adminPassword);
  assert.deepEqual(requestAddress(render, 10000), { host: publicHost, origin: publicOrigin });
  assert.equal(readRuntimeConfig({ RENDER: 'true', DEMO_MODE: 'true', RENDER_EXTERNAL_URL: publicOrigin }).publicOrigin, publicOrigin);
  for (const bad of [
    { ...cloud, DEMO_MODE: 'false' }, { ...cloud, PUBLIC_ORIGIN: 'http://' + publicHost },
    { ...cloud, PUBLIC_ORIGIN: publicOrigin + '/app' }, { ...cloud, PUBLIC_ORIGIN: publicOrigin + '?foo=bar' },
    { ...cloud, DATA_DIR: '.local-data' }, { ...cloud, DEMO_ADMIN_PASSWORD: 'unsafe' },
    { ...cloud, PORT: '-1' }, { ...cloud, PORT: '65536' }, { ...cloud, PORT: '1.5' },
  ]) assert.throws(() => readRuntimeConfig(bad));
  const headers = { host: [publicHost], origin: [publicOrigin], 'x-requested-with': ['local-cabinet'] };
  assert.equal(validRequestHost(headers, render, 10000), true);
  assert.equal(validMutationOrigin(headers, render, 10000), true);
  for (const badHost of [undefined, ['attacker.test'], [publicHost, publicHost], [`127.0.0.1:10000`]]) {
    assert.equal(validRequestHost({ ...headers, host: badHost, 'x-forwarded-host': [publicHost] }, render, 10000), false);
  }
  for (const badOrigin of [undefined, [publicOrigin, publicOrigin], ['https://attacker.test'], ['http://' + publicHost], [publicOrigin + '.attacker.test']]) {
    assert.equal(validMutationOrigin({ ...headers, origin: badOrigin, 'x-forwarded-proto': ['https'] }, render, 10000), false);
  }
  assert.equal(validMutationOrigin({ ...headers, 'x-requested-with': ['local-cabinet', 'local-cabinet'] }, render, 10000), false);
  assert.equal(validDemoLogin(login), true);
  assert.equal(validDemoLogin('demo-admin'), false);
  assert.equal(validDemoLogin('real-name'), false);
  assert.equal(validDemoPassword(password), true);
  assert.equal(validDemoPassword('Normal-password-123'), false);
});

test('SQLite деморежима изолирована в памяти и удаляется при закрытии (без сети)', async () => {
  await assert.rejects(() => openAccountStore(root, '.local-data', { ephemeral: true }), /DATA_DIR/);
  await assert.rejects(() => openAccountStore(root, undefined, { ephemeral: true, existingOnly: true }), /existingOnly/);
  const first = await openAccountStore(root, undefined, { ephemeral: true });
  let token;
  try {
    const session = await first.register(login, password, 'client');
    token = session.token;
    assert.equal((await first.findSession(token)).login, login);
  } finally { await first.close(); }
  const second = await openAccountStore(root, undefined, { ephemeral: true });
  try {
    assert.equal(await second.findSession(token), undefined);
    assert.equal(await second.authenticate(login, password), undefined);
    assert.ok(await second.register(login, password, 'client'));
  } finally { await second.close(); }
});

test('Публичный запуск без DEMO_MODE или без HTTPS-адреса запрещён до запуска сервера', () => {
  for (const [settings, expected] of [
    [{ ...cloud, DEMO_MODE: 'false' }, /DEMO_MODE/],
    [{ ...cloud, PUBLIC_ORIGIN: 'http://vmeste-test.onrender.com' }, /PUBLIC_ORIGIN|HTTPS/i],
    [{ ...cloud, PUBLIC_ORIGIN: '' }, /PUBLIC_ORIGIN|RENDER_EXTERNAL_URL|HTTPS/i],
    [{ ...cloud, DATA_DIR: '.local-data' }, /DATA_DIR/],
  ]) {
    const outcome = spawnSync(process.execPath, ['server.mjs'], {
      cwd: root, env: environment(settings), encoding: 'utf8', timeout: 6000,
    });
    assert.ifError(outcome.error);
    assert.notEqual(outcome.status, 0);
    assert.match(outcome.stderr + outcome.stdout, expected);
    assert.doesNotMatch(outcome.stdout, /Давай вместе: http:\/\//);
  }
});

test('Render: точный Host и Origin, защищённые cookies, безопасные демонстрационные данные', async t => {
  const { port, server } = await startServer(t, cloud, '0.0.0.0');
  const api = apiFor(port, publicHost, publicOrigin);
  await api('/healthz', { raw: true });
  await api('/healthz', { headers: { Host: 'attacker.example' }, status: 400 });
  await api('/healthz', { method: 'HEAD', raw: true });
  const home = await api('/', { raw: true });
  assert.match(home.data.toString('utf8'), /Демонстрационный режим/);
  assert.match(home.headers['strict-transport-security'], /max-age=31536000/);
  assert.match(home.headers['x-robots-tag'], /noindex/);
  await api('/api/session', { headers: { Host: 'attacker.example', 'X-Forwarded-Host': publicHost }, status: 400 });
  await api('/api/session', { headers: { Host: `127.0.0.1:${port}`, 'X-Forwarded-Host': publicHost }, status: 400 });
  const registration = { login, password, role: 'psychologist' };
  for (const headers of [
    { Origin: 'https://attacker.example' },
    { Origin: 'http://' + publicHost, 'X-Forwarded-Proto': 'https' },
    { Origin: 'https://' + publicHost + '.attacker.example' },
    { Origin: 'null' },
    { 'X-Requested-With': 'wrong-marker' },
  ]) await api('/api/register', { method: 'POST', body: registration, headers, status: 403 });
  await api('/api/register', { method: 'POST', body: { ...registration, login: 'some-person' }, status: [400, 403] });
  await api('/api/register', { method: 'POST', body: { ...registration, password: 'Normal-password-123' }, status: [400, 403] });
  const registered = await api('/api/register', { method: 'POST', body: registration, status: 201 });
  const cookie = cookieFrom(registered, 'cabinet_sid', '/', true);
  assert.equal(registered.data.user.login, login);
  assert.equal((await api('/api/session', { headers: { Cookie: cookie } })).data.user.login, login);
  assert.equal((await api('/api/session', { headers: { Cookie: `${cookie}; ${cookie}` } })).data.user, null);
  await api('/api/admin/overview', { headers: { Cookie: cookie, 'X-Cabinet-Login': login }, status: 401 });

  const accountHeaders = { Cookie: cookie, 'X-Cabinet-Login': login };
  const profile = {
    displayName: 'PRIVATE_SENTINEL_NAME', education: 'PRIVATE_SENTINEL_EDUCATION', experience: 'PRIVATE_SENTINEL_EXPERIENCE',
    methods: 'PRIVATE_SENTINEL_METHODS', requests: 'PRIVATE_SENTINEL_REQUESTS', additionalTraining: 'PRIVATE_SENTINEL_TRAINING', consultationPrice: 1500,
  };
  const saved = await api('/api/profile', { method: 'PUT', body: profile, headers: accountHeaders });
  assert.doesNotMatch(JSON.stringify(saved.data), /PRIVATE_SENTINEL/);
  assert.doesNotMatch(JSON.stringify((await api('/api/session', { headers: accountHeaders })).data), /PRIVATE_SENTINEL/);
  const document = await readFile(join(root, 'demo-education.pdf'));
  const downloaded = await api('/demo-education.pdf', { raw: true });
  assert.deepEqual(downloaded.data, document);
  // Valid-looking but non-identical PDF with a marker must never be accepted.
  const altered = Buffer.from(document.toString('latin1').replace('DEMO / SAMPLE', 'OTHER / FILE!'), 'latin1');
  assert.equal(altered.length, document.length);
  assert.notDeepEqual(altered, document);
  await api('/api/education', { method: 'PUT', body: altered, headers: accountHeaders, status: [400, 403, 422] });
  const educated = await api('/api/education', { method: 'PUT', body: document, headers: accountHeaders });
  assert.equal(educated.data.educationUploaded, true);

  const loggedIn = await api('/api/login', { method: 'POST', body: { login, password }, headers: { Cookie: cookie } });
  const freshCookie = cookieFrom(loggedIn, 'cabinet_sid', '/', true);
  assert.notEqual(freshCookie, cookie);
  assert.equal((await api('/api/session', { headers: { Cookie: cookie } })).data.user, null);
  const logout = await api('/api/logout', { method: 'POST', body: {}, headers: { Cookie: freshCookie, 'X-Cabinet-Login': login } });
  cookieFrom(logout, 'cabinet_sid', '/', true, true);
  assert.equal((await api('/api/session', { headers: { Cookie: freshCookie } })).data.user, null);

  const administrator = await api('/api/admin/login', { method: 'POST', body: { login: 'demo-admin', password: adminPassword } });
  const adminCookie = cookieFrom(administrator, 'administration_sid', '/api/admin', true);
  const adminHeaders = { Cookie: adminCookie, 'X-Cabinet-Login': 'demo-admin' };
  assert.equal((await api('/api/session', { headers: { Cookie: adminCookie } })).data.user, null);
  const meeting = await api('/api/admin/meetings', {
    method: 'POST', headers: adminHeaders, status: 201,
    body: { topic: 'PRIVATE_SENTINEL_MEETING', startsAt: new Date(Date.now() + 86400000).toISOString(), capacity: 10, freeSeats: 10, priceRub: 0 },
  });
  assert.doesNotMatch(JSON.stringify(meeting.data), /PRIVATE_SENTINEL/);
  const adminOverview = await api('/api/admin/overview', { headers: adminHeaders });
  assert.doesNotMatch(JSON.stringify(adminOverview.data), /PRIVATE_SENTINEL/);
  cookieFrom(await api('/api/admin/logout', { method: 'POST', body: {}, headers: adminHeaders }), 'administration_sid', '/api/admin', true, true);
  await api('/api/admin/overview', { headers: adminHeaders, status: 401 });

  // Free demonstration mode starts fresh after a restart. No prior accounts or cookies survive.
  await stopServer(server);
  const restarted = await startServer(t, cloud, '0.0.0.0');
  const freshApi = apiFor(restarted.port, publicHost, publicOrigin);
  await freshApi('/api/login', { method: 'POST', body: { login, password }, status: 401 });
  await freshApi('/api/register', { method: 'POST', body: registration, status: 201 });
});

test('Локальный запуск остаётся совместимым: loopback, обычные логины и сессии по HTTP', async t => {
  const directory = await mkdtemp(join(root, '.test-data-render-'));
  let server;
  t.after(async () => { await stopServer(server); await rm(directory, { recursive: true, force: true }); });
  const started = await startServer(t, { DATA_DIR: directory }, '127.0.0.1');
  server = started.server;
  const host = `127.0.0.1:${started.port}`;
  const api = apiFor(started.port, host, `http://${host}`);
  await api('/', { raw: true });
  await api('/api/register', { method: 'POST', body: { login: 'local-user', password: 'Local-password-123', role: 'client' }, headers: { Origin: publicOrigin }, status: 403 });
  const registered = await api('/api/register', { method: 'POST', body: { login: 'local-user', password: 'Local-password-123', role: 'client' }, headers: { 'X-Forwarded-Proto': 'https' }, status: 201 });
  const cookie = cookieFrom(registered, 'cabinet_sid', '/', false);
  assert.equal((await api('/api/session', { headers: { Cookie: cookie } })).data.user.login, 'local-user');
});
