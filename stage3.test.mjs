import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, scryptSync } from 'node:crypto';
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
const password = 'Synthetic-demo-123';
const legacyToken = Buffer.alloc(32, 183).toString('base64url');
const legacyProfile = {
  displayName: 'Вымышленная Полина',
  education: 'Демонстрационная программа по психологии',
  experience: 'Демонстрационный опыт практики',
  methods: 'Когнитивно-поведенческий подход',
};
const psychologist = {
  login: 'synthetic_psychologist',
  cookie: 'cabinet_sid=' + legacyToken,
  profile: {
    ...legacyProfile,
    requests: 'Тревога и изменения в жизни',
    additionalTraining: 'Демонстрационный дополнительный курс',
    consultationPrice: 1500,
  },
};
const supervisor = {
  login: 'synthetic_supervisor',
  profile: {
    ...legacyProfile,
    displayName: 'Вымышленный Григорий',
    methods: 'Поддержка начинающих специалистов',
    supervisionTraining: 'Демонстрационная подготовка супервизора',
    individualPrice: 2400,
    groupPrice: 900,
  },
};
const clientLogin = 'synthetic_client';
const psychologists = '/api/catalog/psychologists';
const supervisors = '/api/catalog/supervisors';
const publicUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const failedCommand = error => Number.isInteger(error.code) && error.code !== 0;

function seedStage2(file, pdf) {
  const database = new DatabaseSync(file);
  try {
    // Schema used by stage 2 before catalog migrations. Keep this fixture independent of the current store.
    database.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE accounts (
        id INTEGER PRIMARY KEY,
        login TEXT NOT NULL UNIQUE,
        role TEXT NOT NULL CHECK (role IN ('client', 'psychologist', 'supervisor')),
        salt BLOB NOT NULL,
        password_key BLOB NOT NULL
      ) STRICT;
      CREATE TABLE sessions (
        token_digest BLOB PRIMARY KEY NOT NULL,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX sessions_expiry ON sessions(expires_at);
      CREATE TABLE profiles (
        account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
        display_name TEXT NOT NULL,
        education TEXT NOT NULL,
        experience TEXT NOT NULL,
        methods TEXT NOT NULL
      ) STRICT;
      CREATE TABLE education_documents (
        account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
        pdf BLOB NOT NULL CHECK (length(pdf) BETWEEN 1 AND 2097152)
      ) STRICT;
    `);
    const salt = Buffer.alloc(16, 29);
    const key = scryptSync(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
    const insertAccount = database.prepare('INSERT INTO accounts VALUES (?, ?, ?, ?, ?)');
    insertAccount.run(19, psychologist.login, 'psychologist', salt, key);
    insertAccount.run(43, supervisor.login, 'supervisor', salt, key);
    insertAccount.run(63, clientLogin, 'client', salt, key);
    const insertProfile = database.prepare('INSERT INTO profiles VALUES (?, ?, ?, ?, ?)');
    insertProfile.run(19, ...Object.values(legacyProfile));
    insertProfile.run(43, supervisor.profile.displayName, legacyProfile.education, legacyProfile.experience, supervisor.profile.methods);
    database.prepare('INSERT INTO education_documents VALUES (19, ?)').run(pdf);
    database.prepare('INSERT INTO sessions VALUES (?, 19, ?)')
      .run(createHash('sha256').update(legacyToken).digest(), Date.now() + 60 * 60 * 1000);
  } finally {
    database.close();
  }
}

async function stopServer(server) {
  if (server?.pid && server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
  }
}

async function startServer(env) {
  let startupError;
  let output = '';
  const server = spawn(process.execPath, ['server.mjs'], { cwd: root, env });
  server.on('error', error => { startupError = error; });
  for (const stream of [server.stdout, server.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', chunk => { output += chunk; });
  }
  try {
    for (let attempt = 0; attempt < 120; attempt += 1) {
      if (startupError) throw startupError;
      if (server.exitCode !== null) break;
      const announced = output.match(/Давай вместе: (http:\/\/127\.0\.0\.1:[1-9]\d*)\r?\n/);
      if (announced) return { server, origin: announced[1] };
      await delay(50);
    }
    throw new Error('Тестовый сервер не запустился:\n' + output);
  } catch (error) {
    await stopServer(server);
    throw error;
  }
}

test('Каталоги, миграция и публикация на отдельной SQLite-базе', { timeout: 60_000 }, async t => {
  const directory = await mkdtemp(join(root, '.test-data-stage3-'));
  const file = join(directory, 'accounts.sqlite');
  const env = { ...process.env, PORT: '0', DATA_DIR: directory };
  let server, origin;
  t.after(async () => {
    await stopServer(server);
    const actualDirectory = await realpath(directory);
    assert.equal(dirname(actualDirectory), await realpath(root));
    assert.match(basename(actualDirectory), /^\.test-data-stage3-/);
    await rm(actualDirectory, { recursive: true });
  });
  const pdf = await readFile(join(root, 'demo-education.pdf'));
  const replacementPdf = Buffer.concat([pdf, Buffer.from('\r\n')]);
  seedStage2(file, pdf);
  ({ server, origin } = await startServer(env));

  async function api(path, { method = 'GET', account, body, status = 200, pdfUpload = false } = {}) {
    const headers = {};
    if (account) {
      headers.Cookie = account.cookie;
      headers['X-Cabinet-Login'] = account.login;
    }
    if (method !== 'GET') {
      headers.Origin = origin;
      headers['X-Requested-With'] = 'local-cabinet';
    }
    if (body !== undefined) headers['Content-Type'] = pdfUpload ? 'application/pdf' : 'application/json';
    const response = await fetch(origin + path, {
      method,
      headers,
      body: body === undefined || pdfUpload ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(6000),
    });
    const data = await response.json();
    assert.equal(response.status, status, method + ' ' + path + ' → ' + JSON.stringify(data));
    if (status >= 400) assert.equal(typeof data.error, 'string');
    return { data, cookie: response.headers.get('set-cookie')?.split(';', 1)[0] };
  }

  const view = async account => (await api('/api/session', { account })).data;
  const save = async (account, body, status) => (await api('/api/profile', { method: 'PUT', account, body, status })).data;
  const upload = async (account, body, status) => (await api('/api/education', {
    method: 'PUT', account, body, status, pdfUpload: true,
  })).data;
  const operator = (action, login) => run(process.execPath, ['operator.mjs', action, login], { cwd: root, env, timeout: 7000 });
  const list = async path => (await api(path)).data;
  const detail = async (path, id, status) => (await api(path + '/' + id, { status })).data;

  function readPdf() {
    const database = new DatabaseSync(file, { readOnly: true });
    try {
      return Buffer.from(database.prepare('SELECT pdf FROM education_documents WHERE account_id = 19').get().pdf);
    } finally {
      database.close();
    }
  }

  let psychologistId, supervisorId;

  await t.test('Миграция сохраняет сессию, учётные записи, поля и исходный PDF без публикации', async () => {
    assert.deepEqual(await list(psychologists), { profiles: [] });
    assert.deepEqual(await list(supervisors), { profiles: [] });
    const migrated = await view(psychologist);
    assert.deepEqual(migrated.user, { login: psychologist.login, role: 'psychologist' });
    assert.deepEqual(migrated.profile, legacyProfile);
    assert.equal(migrated.educationUploaded, true);
    assert.equal(migrated.status, 'draft');
    assert.deepEqual(readPdf(), pdf);
    assert.equal((await save(psychologist, legacyProfile)).status, 'draft');
    await assert.rejects(operator('publish', psychologist.login), failedCommand);
    await assert.rejects(operator('publish', supervisor.login), failedCommand);
    await assert.rejects(operator('publish', clientLogin), failedCommand);
    await assert.rejects(operator('publish', 'synthetic_missing'), failedCommand);
    for (const [login, role] of [[psychologist.login, 'psychologist'], [supervisor.login, 'supervisor'], [clientLogin, 'client']]) {
      const result = await api('/api/login', { method: 'POST', body: { login, password } });
      assert.deepEqual(result.data.user, { login, role });
      assert.ok(result.cookie);
      if (role === 'supervisor') {
        supervisor.cookie = result.cookie;
        assert.deepEqual(result.data.profile, {
          ...legacyProfile,
          displayName: supervisor.profile.displayName,
          methods: supervisor.profile.methods,
        });
        assert.equal(result.data.status, 'draft');
      }
      if (role === 'client') await save({ login, cookie: result.cookie }, psychologist.profile, 403);
    }
    await upload(supervisor, pdf, 403);
    await api('/api/admin/publish', {
      method: 'POST', account: psychologist, body: { login: psychologist.login }, status: 404,
    });
    const privateAsset = await fetch(origin + '/operator.mjs');
    assert.equal(privateAsset.status, 404);
    await privateAsset.arrayBuffer();
  });

  await t.test('Только оператор открывает заполненные анкеты, каталог и карточка выдают разрешённые поля', async () => {
    for (const consultationPrice of [0, -1, 1500.5, '1500', 1000001]) {
      await save(psychologist, { ...psychologist.profile, consultationPrice }, 400);
    }
    assert.equal((await save(psychologist, psychologist.profile)).status, 'awaiting_review');
    assert.equal((await save(supervisor, supervisor.profile)).status, 'awaiting_review');
    assert.deepEqual(await list(psychologists), { profiles: [] });
    assert.deepEqual(await list(supervisors), { profiles: [] });

    const newlyRegistered = await api('/api/register', {
      method: 'POST', body: { login: 'synthetic_no_pdf', password, role: 'psychologist' }, status: 201,
    });
    const withoutPdf = { login: 'synthetic_no_pdf', cookie: newlyRegistered.cookie };
    assert.equal((await save(withoutPdf, psychologist.profile)).status, 'draft');
    await assert.rejects(operator('publish', withoutPdf.login), failedCommand);

    await operator('publish', psychologist.login);
    await operator('publish', supervisor.login);
    assert.equal((await view(psychologist)).status, 'published');
    assert.equal((await view(supervisor)).status, 'published');
    psychologistId = (await list(psychologists)).profiles[0]?.publicId;
    supervisorId = (await list(supervisors)).profiles[0]?.publicId;
    assert.match(psychologistId, publicUuid);
    assert.match(supervisorId, publicUuid);
    assert.notEqual(psychologistId, supervisorId);
    assert.deepEqual(await list(psychologists), { profiles: [{
      publicId: psychologistId,
      displayName: psychologist.profile.displayName,
      methods: psychologist.profile.methods,
      consultationPrice: psychologist.profile.consultationPrice,
    }] });
    assert.deepEqual(await list(supervisors), { profiles: [{
      publicId: supervisorId,
      displayName: supervisor.profile.displayName,
      methods: supervisor.profile.methods,
      individualPrice: supervisor.profile.individualPrice,
      groupPrice: supervisor.profile.groupPrice,
    }] });
    assert.deepEqual(await detail(psychologists, psychologistId), { profile: { publicId: psychologistId, ...psychologist.profile } });
    assert.deepEqual(await detail(supervisors, supervisorId), { profile: { publicId: supervisorId, ...supervisor.profile } });
    assert.deepEqual((await api(psychologists, { account: supervisor })).data, await list(psychologists));
    await detail(psychologists, supervisorId, 404);
    await detail(supervisors, psychologistId, 404);
    await detail(psychologists, psychologist.login, 404);
    await detail(psychologists, '19', 404);
  });

  await t.test('Эквивалентное сохранение оставляет публикацию, существенное снимает её', async () => {
    const same = { ...legacyProfile, displayName: '  ' + legacyProfile.displayName + '  ' };
    const unchanged = await save(psychologist, same);
    assert.equal(unchanged.status, 'published');
    assert.deepEqual(unchanged.profile, psychologist.profile);
    const edited = { ...psychologist.profile, consultationPrice: 1800 };
    assert.equal((await save(psychologist, edited)).status, 'awaiting_review');
    assert.deepEqual(await list(psychologists), { profiles: [] });
    await detail(psychologists, psychologistId, 404);
    assert.deepEqual(await detail(supervisors, supervisorId), { profile: { publicId: supervisorId, ...supervisor.profile } });
    await operator('publish', psychologist.login);
    assert.deepEqual(await detail(psychologists, psychologistId), { profile: { publicId: psychologistId, ...edited } });
    assert.equal((await save(supervisor, { ...supervisor.profile, groupPrice: 1100 })).status, 'awaiting_review');
    await detail(supervisors, supervisorId, 404);
    await operator('publish', supervisor.login);
    assert.equal((await detail(supervisors, supervisorId)).profile.groupPrice, 1100);
    await operator('unpublish', supervisor.login);
    assert.equal((await view(supervisor)).status, 'awaiting_review');
    assert.deepEqual(await list(supervisors), { profiles: [] });
    await detail(supervisors, supervisorId, 404);
  });

  await t.test('Ошибка записи откатывает изменения, новый PDF снимает анкету с публикации', async () => {
    const database = new DatabaseSync(file);
    try {
      // Force one real SQLite write to fail without depending on the new publication schema.
      database.exec(`
        CREATE TRIGGER reject_test_pdf_update BEFORE UPDATE OF pdf ON education_documents
        WHEN OLD.account_id = 19 BEGIN
          SELECT RAISE(ABORT, 'stage3 forced PDF update failure');
        END;
      `);
      await upload(psychologist, replacementPdf, 500);
      assert.deepEqual(readPdf(), pdf);
      assert.equal((await view(psychologist)).status, 'published');
      assert.equal((await detail(psychologists, psychologistId)).profile.consultationPrice, 1800);
    } finally {
      try {
        database.exec('DROP TRIGGER IF EXISTS reject_test_pdf_update');
      } finally {
        database.close();
      }
    }
    await upload(psychologist, Buffer.from('not a PDF'), 400);
    assert.equal((await view(psychologist)).status, 'published');
    assert.equal((await upload(psychologist, replacementPdf)).status, 'awaiting_review');
    assert.deepEqual(readPdf(), replacementPdf);
    assert.deepEqual(await list(psychologists), { profiles: [] });
    await detail(psychologists, psychologistId, 404);
    await operator('publish', psychologist.login);

    await stopServer(server);
    ({ server, origin } = await startServer(env));
    assert.equal((await view(psychologist)).status, 'published');
    assert.equal((await detail(psychologists, psychologistId)).profile.consultationPrice, 1800);
    assert.deepEqual(await list(supervisors), { profiles: [] });
    assert.deepEqual(readPdf(), replacementPdf);
  });

  await t.test('Одновременные редактирование и публикация дают согласованное состояние', async () => {
    await operator('unpublish', psychologist.login);
    const updated = { ...psychologist.profile, consultationPrice: 1900 };
    await Promise.all([save(psychologist, updated), operator('publish', psychologist.login)]);
    const state = await view(psychologist);
    assert.deepEqual(state.profile, updated);
    if (state.status === 'published') {
      assert.deepEqual(await detail(psychologists, psychologistId), { profile: { publicId: psychologistId, ...updated } });
    } else {
      assert.equal(state.status, 'awaiting_review');
      assert.deepEqual(await list(psychologists), { profiles: [] });
      await detail(psychologists, psychologistId, 404);
    }
  });
});
