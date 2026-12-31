import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const root = fileURLToPath(new URL('.', import.meta.url));
const run = promisify(execFile);
const appointments = '/api/appointments';
const catalog = '/api/catalog/psychologists';
const duration = 50 * 60 * 1000;

async function stopServer(server) {
  if (server.pid && server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
  }
}

test('Этап 5: локальный учёт тестовых оплат, возвратов, начислений и выплат', { timeout: 60_000 }, async t => {
  const directory = await mkdtemp(join(root, '.test-data-stage5-'));
  const env = { ...process.env, DATA_DIR: directory, PORT: '0' };
  const servers = [];
  t.after(async () => {
    await Promise.all(servers.map(stopServer));
    const actual = await realpath(directory);
    assert.equal(dirname(actual), await realpath(root));
    assert.match(basename(actual), /^\.test-data-stage5-/);
    await rm(actual, { recursive: true });
  });

  async function launch() {
    const server = spawn(process.execPath, ['server.mjs'], { cwd: root, env });
    servers.push(server);
    let output = '';
    let startupError;
    server.on('error', error => { startupError = error; });
    for (const stream of [server.stdout, server.stderr]) {
      stream.setEncoding('utf8').on('data', chunk => { output += chunk; });
    }
    for (let attempt = 0; attempt < 120; attempt += 1) {
      if (startupError) throw startupError;
      const match = output.match(/Давай вместе: (http:\/\/127\.0\.0\.1:[1-9]\d*)\r?\n/);
      if (match) return { server, origin: match[1] };
      if (server.exitCode !== null) break;
      await delay(50);
    }
    throw new Error('Тестовый сервер не запустился: ' + output);
  }

  let { server, origin } = await launch();
  const operator = (...args) => run(process.execPath, ['operator.mjs', ...args], { cwd: root, env, timeout: 8000 });
  function sql(operation) {
    const db = new DatabaseSync(join(directory, 'accounts.sqlite'), { timeout: 5000 });
    try { return operation(db); } finally { db.close(); }
  }

  async function api(path, { method = 'GET', account, body, status = 200, base = origin, protectedChange = true, login = account?.login } = {}) {
    const headers = {};
    if (account) {
      headers.Cookie = account.cookie;
      headers['X-Cabinet-Login'] = login;
    }
    if (method !== 'GET' && protectedChange) {
      headers.Origin = base;
      headers['X-Requested-With'] = 'local-cabinet';
    }
    const pdf = Buffer.isBuffer(body);
    if (body !== undefined) headers['Content-Type'] = pdf ? 'application/pdf' : 'application/json';
    const response = await fetch(base + path, {
      method, headers, body: body === undefined || pdf ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    const data = await response.json();
    assert.ok([status].flat().includes(response.status), method + ' ' + path + ' → ' + response.status + ' ' + JSON.stringify(data));
    if (response.status >= 400) assert.deepEqual(Object.keys(data), ['error']);
    return { data, status: response.status, cookie: response.headers.get('set-cookie')?.split(';', 1)[0] };
  }

  async function register(login, role) {
    const { cookie } = await api('/api/register', {
      method: 'POST', body: { login, role, password: 'Stage5-synthetic-123' }, status: 201,
    });
    assert.ok(cookie);
    return { login, cookie };
  }

  const client = await register('s5_client', 'client');
  const outsider = await register('s5_outsider', 'client');
  const psychologist = await register('s5_psychologist', 'psychologist');
  const otherPsychologist = await register('s5_other_psychologist', 'psychologist');
  const supervisor = await register('s5_supervisor', 'supervisor');
  const profile = { displayName: 'Учебная анкета', education: 'Демонстрационное образование',
    experience: 'Демонстрационный опыт', methods: 'Учебные методы', requests: 'Учебные темы' };
  const price = async consultationPrice => {
    await api('/api/profile', { method: 'PUT', account: psychologist, body: { ...profile, consultationPrice } });
    await operator('publish', psychologist.login);
  };
  await api('/api/education', { method: 'PUT', account: psychologist, body: await readFile(join(root, 'demo-education.pdf')) });
  await price(1500);
  const [{ publicId }] = (await api(catalog)).data.profiles;
  const { data: { slots: initialSlots } } = await api(catalog + '/' + publicId + '/slots');
  assert.deepEqual(initialSlots, []);
  const tomorrow = Date.now() + 24 * 60 * 60 * 1000;
  async function book(index) {
    const startsAt = new Date(tomorrow + index * duration).toISOString();
    const { data: { slot } } = await api('/api/slots', { method: 'POST', account: psychologist, body: { startsAt }, status: 201 });
    const { data: { appointment } } = await api(appointments, { method: 'POST', account: client, body: { publicId, slotId: slot.id }, status: 201 });
    return { ...appointment, slotId: slot.id };
  }

  const paymentFirst = await book(0);
  const completionFirst = await book(1);
  const future = await book(2);
  const racing = await book(3);
  await price(2000);
  const unsupported = await book(4);
  const list = async (account, status = 200) =>
    (await api(appointments + '?finance=demo', { account, status })).data.appointments;
  const item = async (account, { id }) => (await list(account)).find(appointment => appointment.id === id);
  const action = ({ id }, name, account, options = {}) =>
    api(appointments + '/' + id + '/' + name, { method: 'POST', account, body: {}, ...options });
  const pay = (appointment, options) => action(appointment, 'pay', client, options);
  const payout = ({ id }) => operator('demo-payout', id);
  const ledger = ({ id }) => sql(db => db.prepare(
    'SELECT p.*, a.accrued_at, a.paid_out_at FROM demo_payments p LEFT JOIN demo_accruals a USING (appointment_id) WHERE p.appointment_id = ?'
  ).get(id));
  function finishTime({ slotId }, index) {
    const start = Date.now() - (index + 2) * duration;
    assert.equal(sql(db => db.prepare('UPDATE consultation_slots SET starts_at = ?, ends_at = ? WHERE id = ?')
      .run(start, start + duration, slotId).changes), 1);
  }

  // Имитируем базу этапа 4 с уже сохранёнными записями.
  const beforeMigration = (await api(appointments, { account: client })).data;
  await stopServer(server);
  sql(db => db.exec('DROP TABLE demo_accruals; DROP TABLE demo_payments;'));
  ({ origin } = await launch());
  const secondOrigin = (await launch()).origin;
  assert.deepEqual((await api(appointments, { account: client })).data, beforeMigration);
  const migratedProfile = (await api(catalog)).data.profiles.find(row => row.publicId === publicId);
  assert.equal(migratedProfile.consultationPrice, 2000);
  assert.equal((await item(client, paymentFirst)).payment.status, 'awaiting_payment');

  await list(undefined, 401);
  await list(supervisor, 403);
  assert.deepEqual(await list(outsider), []);
  assert.deepEqual(await list(otherPsychologist), []);
  await action(paymentFirst, 'pay', undefined, { status: 401 });
  await action(paymentFirst, 'pay', outsider, { status: 404 });
  await action(paymentFirst, 'pay', psychologist, { status: 403 });
  await action(paymentFirst, 'pay', supervisor, { status: 403 });
  await pay(paymentFirst, { protectedChange: false, status: 403 });
  await pay(paymentFirst, { login: outsider.login, status: 409 });
  await pay(paymentFirst, { body: { amountRub: 1 }, status: 400 });
  assert.equal(ledger(paymentFirst), undefined);
  assert.equal((await item(client, unsupported)).payment.status, 'tariff_not_configured');
  assert.equal((await pay(unsupported, { status: 409 })).data.error, 'Тариф оплаты ещё не настроен');
  assert.equal(ledger(unsupported), undefined);

  const firstPayments = await Promise.all([pay(paymentFirst), pay(paymentFirst, { base: secondOrigin })]);
  const { payment } = firstPayments[0].data;
  assert.deepEqual(firstPayments[1].data, firstPayments[0].data);
  assert.deepEqual(payment, { mode: 'demo', currency: 'RUB', status: 'paid', amountRub: 1500, paidAt: payment.paidAt });
  const { amount_rub, reward_rub, commission_rub, accrued_at } = ledger(paymentFirst);
  assert.deepEqual([amount_rub, reward_rub, commission_rub, accrued_at], [1500, 1000, 500, null]);
  assert.throws(() => sql(db => db.prepare('UPDATE demo_payments SET reward_rub = 900, commission_rub = 600 WHERE appointment_id = ?')
    .run(paymentFirst.id)), /immutable/i);
  assert.equal((await item(client, paymentFirst)).status, 'booked');
  assert.equal((await item(psychologist, paymentFirst)).payment, undefined);
  assert.equal((await item(psychologist, paymentFirst)).accrual, undefined);
  await assert.rejects(payout(paymentFirst), /начисленное вознаграждение/);
  finishTime(paymentFirst, 0);
  await action(paymentFirst, 'complete', otherPsychologist, { status: 404 });
  await action(paymentFirst, 'complete', psychologist);
  assert.equal((await item(client, paymentFirst)).accrual, undefined);
  assert.equal((await item(psychologist, paymentFirst)).accrual.status, 'accrued');
  assert.equal((await item(psychologist, paymentFirst)).accrual.amountRub, 1000);

  finishTime(completionFirst, 1);
  await action(completionFirst, 'complete', psychologist);
  assert.equal((await item(client, completionFirst)).status, 'completed');
  assert.equal((await item(client, completionFirst)).payment.status, 'awaiting_payment');
  assert.equal(ledger(completionFirst), undefined);
  sql(db => db.exec("CREATE TRIGGER test_fail_accrual BEFORE INSERT ON demo_accruals BEGIN SELECT RAISE(ABORT, 'fixture'); END"));
  await pay(completionFirst, { status: 500 });
  assert.equal(ledger(completionFirst), undefined);
  assert.equal((await item(client, completionFirst)).status, 'completed');
  sql(db => db.exec('DROP TRIGGER test_fail_accrual'));
  const latePayments = await Promise.all([pay(completionFirst), pay(completionFirst, { base: secondOrigin })]);
  assert.deepEqual(latePayments[0].data, latePayments[1].data);
  assert.ok(ledger(completionFirst).accrued_at);
  assert.equal((await item(psychologist, completionFirst)).accrual.amountRub, 1000);

  await pay(future);
  sql(db => db.exec("CREATE TRIGGER test_fail_refund BEFORE UPDATE OF refunded_at ON demo_payments BEGIN SELECT RAISE(ABORT, 'fixture'); END"));
  await action(future, 'cancel', psychologist, { status: 500 });
  const unaltered = await item(client, future);
  assert.equal(unaltered.status, 'booked');
  assert.equal(unaltered.payment.status, 'paid');
  sql(db => db.exec('DROP TRIGGER test_fail_refund'));
  await action(future, 'cancel', psychologist);
  const cancelled = await item(client, future);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.payment.status, 'refunded');
  assert.equal(cancelled.payment.amountRub, 1500);
  assert.ok(cancelled.payment.refundedAt >= cancelled.payment.paidAt);
  assert.ok((await api(catalog + '/' + publicId + '/slots')).data.slots.some(slot => slot.id === future.slotId));
  await action(future, 'cancel', client, { status: 409 });
  await pay(future, { status: 409 });
  await assert.rejects(payout(future), /начисленное вознаграждение/);
  assert.deepEqual(await item(client, future), cancelled);
  assert.equal(ledger(future).accrued_at, null);

  await Promise.all([pay(racing, { status: [200, 409], base: secondOrigin }), action(racing, 'cancel', client)]);
  const raceResult = await item(client, racing);
  assert.equal(raceResult.status, 'cancelled');
  assert.equal(raceResult.payment?.status, ledger(racing) ? 'refunded' : undefined);
  assert.ok(!ledger(racing)?.accrued_at);

  const payouts = await Promise.all([payout(paymentFirst), payout(paymentFirst)]);
  assert.equal(payouts.filter(result => /Деморежим\. Тестовая выплата отмечена · 1000 ₽/.test(result.stdout)).length, 1);
  assert.equal(payouts.filter(result => /Деморежим\. Тестовая выплата уже отмечена · 1000 ₽/.test(result.stdout)).length, 1);
  const { accrual } = await item(psychologist, paymentFirst);
  assert.equal(accrual.status, 'paid_out');
  assert.ok(accrual.paidOutAt >= accrual.accruedAt);
  const marked = ledger(paymentFirst);
  await action(paymentFirst, 'cancel', client, { status: 409 });
  await action(paymentFirst, 'demo-payout', psychologist, { status: 404 });
  assert.deepEqual(ledger(paymentFirst), marked);
  assert.equal(sql(db => db.prepare('SELECT count(*) AS total FROM demo_accruals').get().total), 2);
  assert.deepEqual(sql(db => db.prepare('PRAGMA foreign_key_check').all()), []);
});
