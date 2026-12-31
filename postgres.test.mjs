import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { openAccountStore } from './account-store.mjs';
import { readRuntimeConfig } from './runtime-config.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const databaseUrl = process.env.TEST_POSTGRES_URL;
if (databaseUrl) {
  let url;
  try { url = new URL(databaseUrl); }
  catch { throw new Error('Некорректная переменная TEST_POSTGRES_URL.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.search || url.hash ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      !/^\/davai_demo_tests(?:_[a-z0-9]+)?$/.test(url.pathname)) {
    throw new Error('Для интеграционных тестов нужна выделенная локальная база davai_demo_tests.');
  }
  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString: databaseUrl });
  let existing;
  try {
    await client.connect();
    const result = await client.query(`
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind IN ('r', 'p', 'f', 'v', 'm', 'S')
        AND n.nspname NOT IN ('pg_catalog', 'information_schema')
        AND n.nspname NOT LIKE 'pg_%'
      LIMIT 1
    `);
    existing = result.rowCount !== 0;
  } catch {
    throw new Error('Не удалось проверить тестовую PostgreSQL.');
  } finally { await client.end(); }
  if (existing) throw new Error('Для повторного прогона создайте новую пустую тестовую PostgreSQL.');
}
const password = () => 'Demo!' + randomBytes(16).toString('hex');
const login = () => 'demo-' + randomBytes(6).toString('hex');

async function serve(adminPassword) {
  const env = { ...process.env, DEMO_MODE: 'true', DATABASE_URL: databaseUrl, PORT: '0' };
  for (const key of ['DATA_DIR', 'DEMO_ADMIN_PASSWORD', 'HOST', 'PUBLIC_ORIGIN', 'RENDER', 'RENDER_EXTERNAL_URL']) {
    delete env[key];
  }
  if (adminPassword) env.DEMO_ADMIN_PASSWORD = adminPassword;
  const child = spawn(process.execPath, ['server.mjs'], { cwd: root, env });
  const exited = once(child, 'exit');
  let diagnostics = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { diagnostics += chunk; });
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
  };
  try {
    const url = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Таймаут запуска HTTP')), 12000);
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('exit', () => { clearTimeout(timer); reject(new Error(diagnostics || 'Сервер остановился')); });
      let output = '';
      child.stdout.setEncoding('utf8').on('data', chunk => {
        output += chunk;
        const found = output.match(/Давай вместе: (http:\/\/127\.0\.0\.1:[0-9]+)/);
        if (found) {
          clearTimeout(timer);
          resolve(found[1]);
        }
      });
    });
    return { url, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

test('DATABASE_URL разрешена только в деморежиме, пароль не появляется в сообщении об ошибке', () => {
  const secret = 'postgresql://test:secret-example@db.example.test/demo?sslmode=disable';
  assert.throws(() => readRuntimeConfig({ DATABASE_URL: secret }), /деморежиме/);
  const config = readRuntimeConfig({ DEMO_MODE: 'true', DATABASE_URL: secret });
  assert.equal(new URL(config.databaseUrl).searchParams.get('sslmode'), 'verify-full');
  assert.throws(() => readRuntimeConfig({ DEMO_MODE: 'true',
    DATABASE_URL: 'postgresql://test@localhost/demo?host=remote.example.test' }), /неподдерживаемые/);
  assert.throws(() => readRuntimeConfig({ DEMO_MODE: 'true', DATABASE_URL: 'secret-example' }),
    error => !error.message.includes('secret-example'));
});

test('HTTP-демосервер сохраняет аккаунт и сессию между процессами',
  { skip: !databaseUrl, timeout: 50000 }, async () => {
    const user = { login: login(), password: password() };
    const demoAdmin = { login: 'demo-admin', password: password() };
    let cookie;
    let adminCookie;
    let service = await serve(demoAdmin.password);
    function adminLogin() {
      return fetch(service.url + '/api/admin/login', {
        method: 'POST',
        headers: {
          'content-type': 'application/json', 'x-requested-with': 'local-cabinet', origin: service.url,
        },
        body: JSON.stringify(demoAdmin),
      });
    }
    try {
      const health = await fetch(service.url + '/healthz');
      assert.equal(health.status, 200);
      const response = await fetch(service.url + '/api/register', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-requested-with': 'local-cabinet',
          origin: service.url,
        },
        body: JSON.stringify({ ...user, role: 'client' }),
      });
      assert.equal(response.status, 201);
      cookie = response.headers.get('set-cookie').split(';', 1)[0];
      const admin = await adminLogin();
      assert.equal(admin.status, 200);
      adminCookie = admin.headers.get('set-cookie').split(';', 1)[0];
    } finally {
      await service.stop();
    }
    service = await serve();
    try {
      const response = await fetch(service.url + '/api/session', { headers: { cookie } });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).user.login, user.login);
      assert.equal((await adminLogin()).status, 401);
      const adminResponse = await fetch(service.url + '/api/admin/session', {
        headers: { cookie: adminCookie },
      });
      assert.equal(adminResponse.status, 401);
    } finally {
      await service.stop();
    }
  });

test('PostgreSQL: запуск, модерация, конкуренция, возврат и сохранение после повторного открытия',
  { skip: !databaseUrl, timeout: 60000 }, async () => {
    const options = { ephemeral: true, databaseUrl };
    let first = await openAccountStore(root, undefined, options);
    let second;
    let reopened;
    const adminPassword = password();
    const adminLogin = 'integration-' + randomBytes(6).toString('hex');
    try {
      second = await openAccountStore(root, undefined, options);
      await first.administration.ensureDemoAccount(adminLogin, adminPassword);
      const admin = await first.administration.authenticate(adminLogin, adminPassword);
      assert.ok(admin);
      const psychologist = await first.register(login(), password(), 'psychologist');
      const clientPassword = password();
      const client = await first.register(login(), clientPassword, 'client');
      const other = await second.register(login(), password(), 'client');
      const displayName = 'Модульный тест ' + psychologist.account.login;
      const profile = { displayName, education: 'Демо', experience: 'Демо', methods: 'Демо',
        requests: 'Демо', consultationPrice: 1500 };
      await first.saveProfile(psychologist.account, profile);
      const pdf = await readFile(new URL('./demo-education.pdf', import.meta.url));
      await first.saveEducation(psychologist.account, pdf);
      await first.moderateProfile(psychologist.account, 'approve', adminLogin);
      const { publicId } = (await second.listCatalog('psychologist')).find(row => row.displayName === displayName);
      const { id: slotId } = await first.consultations.addSlot(psychologist.account, Date.now() + 86400000);
      const entry = { publicId, slotId, expectedPrice: 1500 };
      const results = await Promise.allSettled([
        first.consultations.book(client.account, entry),
        second.consultations.book(other.account, entry),
      ]);
      assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
      assert.equal(results.find(result => result.status === 'rejected').reason.status, 409);
      const winner = results[0].status === 'fulfilled' ? client.account : other.account;
      const { id } = results.find(result => result.status === 'fulfilled').value;
      const pay = await Promise.all([first.consultations.pay(winner, id), second.consultations.pay(winner, id)]);
      assert.deepEqual(pay[0], pay[1]);
      assert.equal(pay[0].amountRub, 1500);
      await second.consultations.changeAppointment(winner, id, 'cancel');
      assert.equal((await first.consultations.appointments(winner, true))[0].payment.status, 'refunded');
      await first.close();
      first = undefined;
      await second.close();
      second = undefined;

      reopened = await openAccountStore(root, undefined, options);
      await reopened.administration.ensureDemoAccount(adminLogin, adminPassword);
      assert.equal((await reopened.administration.findSession(admin)).login, adminLogin);
      assert.ok(await reopened.authenticate(client.account.login, clientPassword));
      assert.equal((await reopened.findCatalogProfile('psychologist', publicId)).displayName, displayName);
      assert.deepEqual(Buffer.from(await reopened.specialistPdf(psychologist.account)), pdf);
      assert.equal((await reopened.consultations.appointments(winner, true))[0].payment.status, 'refunded');
      const replacement = password();
      await reopened.administration.ensureDemoAccount(adminLogin, replacement);
      assert.equal(await reopened.administration.findSession(admin), null);
      assert.ok(await reopened.administration.authenticate(adminLogin, replacement));
    } finally {
      await first?.close();
      await second?.close();
      await reopened?.close();
    }
  });
