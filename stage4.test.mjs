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
const duration = 50 * 60 * 1000;
const catalog = '/api/catalog/psychologists';
const slots = '/api/slots';
const appointments = '/api/appointments';
const profile = {
  displayName: 'Учебная анкета',
  education: 'Демонстрационное образование',
  experience: 'Демонстрационный опыт',
  methods: 'Учебные методы',
  requests: 'Учебные темы',
  consultationPrice: 2200,
};

async function stopServer(server) {
  if (server.pid && server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
  }
}

async function startServer(env, servers) {
  const server = spawn(process.execPath, ['server.mjs'], { cwd: root, env });
  servers.push(server);
  let output = '';
  let startupError;
  server.on('error', error => { startupError = error; });
  for (const stream of [server.stdout, server.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', chunk => { output += chunk; });
  }
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (startupError) throw startupError;
    if (server.exitCode !== null) break;
    const match = output.match(/Давай вместе: (http:\/\/127\.0\.0\.1:[1-9]\d*)\r?\n/);
    if (match) return { server, origin: match[1] };
    await delay(50);
  }
  throw new Error('Тестовый сервер не запустился:\n' + output);
}

test('Этап 4: слоты и жизненный цикл консультации на отдельной SQLite-базе', { timeout: 60_000 }, async t => {
  const directory = await mkdtemp(join(root, '.test-data-stage4-'));
  const env = { ...process.env, PORT: '0', DATA_DIR: directory };
  const servers = [];
  t.after(async () => {
    await Promise.all(servers.map(stopServer));
    const actualDirectory = await realpath(directory);
    assert.equal(dirname(actualDirectory), await realpath(root));
    assert.match(basename(actualDirectory), /^\.test-data-stage4-/);
    await rm(actualDirectory, { recursive: true });
  });

  const launch = () => startServer(env, servers);

  let { origin, server } = await launch();
  const secondOrigin = (await launch()).origin;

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
      method,
      headers,
      body: body === undefined || pdf ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(6000),
    });
    const data = await response.json();
    const expected = Array.isArray(status) ? status : [status];
    assert.ok(expected.includes(response.status), method + ' ' + path + ' → ' + response.status + ' ' + JSON.stringify(data));
    if (response.status >= 400) assert.deepEqual(Object.keys(data), ['error']);
    return { data, status: response.status, cookie: response.headers.get('set-cookie')?.split(';', 1)[0] };
  }

  async function register(login, role) {
    const { cookie } = await api('/api/register', {
      method: 'POST', body: { login, role, password: 'Stage4-synthetic-123' }, status: 201,
    });
    assert.ok(cookie);
    return { login, cookie };
  }

  const owner = await register('s4_owner', 'psychologist');
  const outsider = await register('s4_outsider', 'psychologist');
  const clientA = await register('s4_client_a', 'client');
  const clientB = await register('s4_client_b', 'client');
  const supervisor = await register('s4_supervisor', 'supervisor');
  const updateProfile = body => api('/api/profile', { method: 'PUT', account: owner, body });
  const operator = action => run(process.execPath, ['operator.mjs', action, owner.login], { cwd: root, env, timeout: 7000 });
  await updateProfile(profile);
  await api('/api/education', { method: 'PUT', account: owner, body: await readFile(join(root, 'demo-education.pdf')) });
  await operator('publish');
  const [{ publicId }] = (await api(catalog)).data.profiles;
  const publicSlots = catalog + '/' + publicId + '/slots';
  const instant = Date.now() + 24 * 60 * 60 * 1000;
  const iso = milliseconds => new Date(milliseconds).toISOString();
  const add = (time, options = {}) => api(slots, { method: 'POST', account: owner, body: { startsAt: iso(time) }, status: 201, ...options });
  const remove = (slot, options = {}) => api(slots + '/' + slot.id, { method: 'DELETE', account: owner, ...options });
  const book = (slot, account, options = {}) => api(appointments, { method: 'POST', account, body: { publicId, slotId: slot.id }, status: 201, ...options });
  const change = (appointment, action, account, status = 200) =>
    api(appointments + '/' + appointment.id + '/' + action, { method: 'POST', account, body: {}, status });
  const list = async account => (await api(appointments, { account })).data.appointments;

  assert.deepEqual((await api(publicSlots)).data, { slots: [] });
  await api(slots, { status: 401 });
  await api(appointments, { account: supervisor, status: 403 });
  await add(instant, { account: clientA, status: 403 });
  await add(instant, { protectedChange: false, status: 403 });
  await add(instant, { login: outsider.login, status: 409 });
  await add(Date.now() - duration, { status: 400 });

  const additions = await Promise.all([
    add(instant, { status: [201, 409] }),
    add(instant, { base: secondOrigin, status: [201, 409] }),
  ]);
  assert.deepEqual(additions.map(result => result.status).sort(), [201, 409]);
  const slot = additions.find(result => result.status === 201).data.slot;
  assert.deepEqual(slot, { id: slot.id, startsAt: iso(instant), endsAt: iso(instant + duration) });
  await add(instant + duration - 1000, { status: 409 });
  const spare = (await add(instant + duration)).data.slot;
  await remove(spare, { account: outsider, status: 404 });
  assert.deepEqual((await api(publicSlots)).data.slots, [slot, spare]);
  await remove(spare);
  assert.deepEqual((await api(publicSlots)).data.slots, [slot]);

  await book(slot, undefined, { status: 401 });
  await book(slot, owner, { status: 403 });
  await book(slot, clientA, { protectedChange: false, status: 403 });
  const candidates = [clientA, clientB];
  const bookings = await Promise.all(candidates.map((account, index) =>
    book(slot, account, { base: index ? secondOrigin : origin, status: [201, 409] })));
  assert.deepEqual(bookings.map(result => result.status).sort(), [201, 409]);
  const winnerIndex = bookings.findIndex(result => result.status === 201);
  const winner = candidates[winnerIndex];
  const otherClient = candidates[1 - winnerIndex];
  const { appointment } = bookings[winnerIndex].data;
  assert.deepEqual(appointment, {
    id: appointment.id, startsAt: slot.startsAt, endsAt: slot.endsAt,
    psychologistName: profile.displayName, priceRub: 2200, status: 'booked',
  });
  assert.deepEqual(await list(owner), [appointment]);
  assert.deepEqual(await list(winner), [appointment]);
  assert.deepEqual(await list(otherClient), []);
  assert.deepEqual(await list(outsider), []);
  assert.deepEqual((await api(publicSlots)).data.slots, []);
  await change(appointment, 'cancel', otherClient, 404);
  await change(appointment, 'complete', outsider, 404);
  await change(appointment, 'complete', winner, 403);
  await change(appointment, 'complete', owner, 409);
  await remove(slot, { status: 404 });

  const replacement = (await add(instant + duration)).data.slot;
  await operator('unpublish');
  await api(publicSlots, { status: 404 });
  await book(replacement, winner, { base: secondOrigin, status: 404 });
  assert.deepEqual(await list(owner), [appointment]);
  assert.deepEqual(await list(winner), [appointment]);
  await updateProfile({ ...profile, consultationPrice: 3200 });
  await operator('publish');
  assert.equal((await list(winner))[0].priceRub, 2200);

  const firstCancellation = (await change(appointment, 'cancel', winner)).data.appointment;
  assert.equal(firstCancellation.status, 'cancelled');
  await change(appointment, 'cancel', winner, 409);
  assert.deepEqual((await api(publicSlots)).data.slots, [slot, replacement]);
  await book(slot, winner, { body: { publicId, slotId: slot.id, expectedPrice: 2200 }, status: 409 });
  const rebooked = (await book(slot, winner)).data.appointment;
  assert.notEqual(rebooked.id, appointment.id);
  assert.equal(rebooked.priceRub, 3200);
  assert.equal((await change(rebooked, 'cancel', owner)).data.appointment.status, 'cancelled');
  const finalBooking = (await book(slot, winner)).data.appointment;

  const startPast = Date.now() - 2 * duration;
  const database = new DatabaseSync(join(directory, 'accounts.sqlite'));
  try {
    assert.equal(database.prepare('UPDATE consultation_slots SET starts_at = ?, ends_at = ? WHERE id = ?')
      .run(startPast, startPast + duration, slot.id).changes, 1);
  } finally {
    database.close();
  }
  await change(finalBooking, 'cancel', owner, 409);
  assert.equal((await change(finalBooking, 'complete', owner)).data.appointment.status, 'completed');
  await change(finalBooking, 'complete', owner, 409);
  await book(slot, otherClient, { status: 409 });

  await stopServer(server);
  ({ origin, server } = await launch());
  const persisted = await list(winner);
  assert.equal(persisted.length, 3);
  assert.equal(persisted.find(item => item.id === appointment.id).priceRub, 2200);
  assert.equal(persisted.find(item => item.id === finalBooking.id).status, 'completed');
  assert.deepEqual(await list(owner), persisted);
});

