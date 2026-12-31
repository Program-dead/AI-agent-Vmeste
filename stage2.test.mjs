import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const root = fileURLToPath(new URL('.', import.meta.url));
const password = 'Synthetic-demo-123';
const baseProfile = {
  displayName: 'Первый демо-психолог',
  education: 'Демонстрационное образование',
  experience: 'Демонстрационный опыт',
  methods: 'Демонстрационный подход',
};
const profile = {
  ...baseProfile,
  requests: 'Демонстрационные запросы',
  additionalTraining: 'Демонстрационный курс',
  consultationPrice: 1500,
};

function examplePdf() {
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R >>',
    '<< /Length 0 >>\nstream\nendstream',
  ];
  for (const [index, object] of objects.entries()) {
    offsets.push(pdf.length);
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
  }
  const xrefOffset = pdf.length;
  pdf += 'xref\n0 ' + offsets.length + '\n0000000000 65535 f \n';
  for (const offset of offsets.slice(1)) {
    pdf += String(offset).padStart(10, '0') + ' 00000 n \n';
  }
  pdf += 'trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\n';
  pdf += 'startxref\n' + xrefOffset + '\n%%EOF\n';
  return Buffer.from(pdf);
}

async function stopServer(server) {
  if (server && server.exitCode === null && server.signalCode === null && server.pid) {
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
  }
}

async function startServer(dataDirectory) {
  let startupError;
  let stdout = '';
  let stderr = '';
  const server = spawn(process.execPath, ['server.mjs'], {
    cwd: root,
    env: { ...process.env, PORT: '0', DATA_DIR: dataDirectory },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.on('error', error => { startupError = error; });
  server.stdout.setEncoding('utf8');
  server.stdout.on('data', chunk => { stdout += chunk; });
  server.stderr.on('data', chunk => { stderr += chunk; });
  try {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (startupError) throw startupError;
      if (server.exitCode !== null) break;
      const announced = stdout.match(/^Давай вместе: (http:\/\/127\.0\.0\.1:[1-9]\d*)\r?\n/m);
      if (announced) return { server, origin: announced[1] };
      await delay(50);
    }
    throw new Error('Тестовый сервер не запустился:\n' + stdout + stderr);
  } catch (error) {
    await stopServer(server);
    throw error;
  }
}

function apiFor(origin, sessionOwners) {
  return async function api(path, options = {}) {
    const { method = 'GET', body, cookie, status = 200, protection = true,
      originHeader = origin, contentType = 'application/json',
      cabinetLogin = sessionOwners.get(cookie) } = options;
    const headers = {};
    if (method !== 'GET') {
      if (protection) headers['X-Requested-With'] = 'local-cabinet';
      if (originHeader) headers.Origin = originHeader;
      if (body !== undefined) headers['Content-Type'] = contentType;
    }
    if (cookie) headers.Cookie = cookie;
    if (cabinetLogin && (method === 'PUT' || path === '/api/logout')) {
      headers['X-Cabinet-Login'] = cabinetLogin;
    }
    const response = await fetch(origin + path, {
      method,
      headers,
      body: contentType === 'application/json' && body !== undefined ? JSON.stringify(body) : body,
      signal: AbortSignal.timeout(6000),
    }).catch(error => {
      const bytes = typeof body === 'string' ? Buffer.byteLength(body) : Buffer.isBuffer(body) ? body.length : undefined;
      const detail = bytes === undefined ? '' : ` (${bytes} bytes)`;
      throw new Error(`${method} ${path}${detail}: ${error.message}`, { cause: error });
    });
    const data = await response.json();
    assert.equal(response.status, status, method + ' ' + path + ' → ' + JSON.stringify(data));
    if (status >= 400) assert.equal(typeof data.error, 'string');
    return { data, cookie: response.headers.get('set-cookie') };
  };
}

function sessionCookie(response, sessionOwners) {
  assert.match(response.cookie, /(?:^|;\s*)HttpOnly(?:;|$)/i);
  assert.match(response.cookie, /(?:^|;\s*)SameSite=Strict(?:;|$)/i);
  assert.match(response.cookie, /(?:^|;\s*)Path=\/(?:;|$)/i);
  const cookie = response.cookie.split(';', 1)[0];
  sessionOwners.set(cookie, response.data.user.login);
  return cookie;
}

function element() {
  const events = new Map();
  const button = {};
  return {
    children: [],
    selectedIndex: 0,
    classList: { toggle() {} },
    addEventListener(name, listener) { events.set(name, listener); },
    fire(name) { return events.get(name)?.({ preventDefault() {} }); },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; this.selectedIndex = 0; },
    focus() { this.focused = true; },
    showModal() { this.open = true; },
    close() { this.open = false; this.fire('close'); },
    setAttribute() {},
    removeAttribute() {},
    querySelector() { return button; },
    reset() {
      for (const field of Object.values(this.elements)) {
        field.value = '';
        field.files = [];
      }
    },
  };
}

function scriptPage(html, source, protocol, fetchPage) {
  const nodes = new Map([['.skip-link', element()], ['.close', element()]]);
  for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) nodes.set('#' + id, element());
  const get = selector => {
    assert.ok(nodes.has(selector), 'Элемент отсутствует в HTML: ' + selector);
    return nodes.get(selector);
  };
  const nav = ['#psychologists', '#supervisors', '#groups', '#account'].map(hash => ({ ...element(), hash }));
  const forms = {
    'catalog-search': ['query'],
    'request-form': ['format', 'name', 'email'],
    'auth-form': ['login', 'password', 'role'],
    'profile-form': [...Object.keys(profile), 'supervisionTraining', 'individualPrice', 'groupPrice'],
    'education-form': ['pdf'],
  };
  for (const [id, names] of Object.entries(forms)) {
    get('#' + id).elements = Object.fromEntries(names.map(name => [name, { ...element(), value: '', files: [] }]));
  }
  const profileForm = get('#profile-form');
  const fieldsetByName = {
    requests: 'psychologist-fields',
    additionalTraining: 'psychologist-fields',
    consultationPrice: 'psychologist-fields',
    supervisionTraining: 'supervisor-fields',
    individualPrice: 'supervisor-fields',
    groupPrice: 'supervisor-fields',
  };
  for (const [name, input] of Object.entries(profileForm.elements)) {
    input.name = name;
    input.type = /Price$/.test(name) ? 'number' : 'text';
    input.required = name !== 'additionalTraining';
    input.matches = selector => {
      assert.equal(selector, ':disabled');
      return input.disabled || (fieldsetByName[name] && get('#' + fieldsetByName[name]).disabled);
    };
    Object.defineProperties(input, {
      value: {
        get() { return this.inputValue ?? ''; },
        set(value) { this.inputValue = String(value); },
      },
      valueAsNumber: { get() { return this.value === '' ? NaN : Number(this.value); } },
    });
  }
  profileForm.querySelectorAll = () => Object.values(profileForm.elements);
  const cards = get('#cards');
  cards.replaceChildren = (...children) => {
    cards.children = children.flatMap(child => child.isFragment ? child.children : [child]);
  };
  get('#account-title').textContent = 'Личный кабинет';
  const window = { ...element(), scrollTo() {} };
  const location = { protocol, hash: '' };
  const document = {
    ...element(), querySelector: get, querySelectorAll: () => nav,
    createElement: element,
    createDocumentFragment: () => ({ ...element(), isFragment: true }),
    visibilityState: 'visible',
  };
  function Option(label, value) { Object.assign(this, { label, value }); }
  runInNewContext(source, { document, window, location, fetch: fetchPage, Option, AbortController }, { filename: 'app.js' });
  return { get, route(hash) { location.hash = hash; window.fire('hashchange'); } };
}

async function until(condition, message) {
  for (let attempt = 0; attempt < 160; attempt += 1) {
    if (condition()) return;
    await delay(25);
  }
  assert.fail(message);
}

test('Этап 2 на отдельной SQLite-базе', { timeout: 45_000 }, async t => {
  const dataDirectory = await mkdtemp(join(root, '.test-data-'));
  let server;
  t.after(async () => {
    await stopServer(server);
    const actualDirectory = await realpath(dataDirectory);
    assert.equal(dirname(actualDirectory), await realpath(root));
    assert.match(basename(actualDirectory), /^\.test-data-/);
    await rm(actualDirectory, { recursive: true });
  });
  let origin;
  ({ server, origin } = await startServer(dataDirectory));
  const sessionOwners = new Map();
  const rememberCookie = response => sessionCookie(response, sessionOwners);
  let api = apiFor(origin, sessionOwners);
  const register = (login, role, status = 201, extra = {}) => api('/api/register', {
    method: 'POST', body: { login, role, password }, status, ...extra,
  });
  const login = (account, status = 200, override = password, extra = {}) => api('/api/login', {
    method: 'POST', body: { login: account, password: override }, status, ...extra,
  });
  const save = (cookie, body, status = 200, extra = {}) => api('/api/profile', {
    method: 'PUT', cookie, body, status, ...extra,
  });
  const upload = (cookie, body, status = 200, extra = {}) => api('/api/education', {
    method: 'PUT', cookie, body, status, contentType: 'application/pdf', ...extra,
  });
  const session = cookie => api('/api/session', { cookie });
  let psychologist, secondPsychologist, client, supervisor;

  await t.test('Регистрация, вход, выход и ограничения гостя и клиента', async () => {
    assert.deepEqual((await session()).data, { user: null });
    await save(undefined, profile, 401);
    await upload(undefined, examplePdf(), 401);
    await register('demo_client', 'client', 403, { protection: false });
    await register('demo_client', 'client', 403, { originHeader: null });
    await register('demo_client', 'client', 403, { originHeader: origin.replace('127.0.0.1', 'localhost') });
    await register('demo_other', 'unknown', 400);
    await register('bad login', 'client', 400);
    const response = await register('demo_client', 'client');
    client = rememberCookie(response);
    assert.deepEqual(response.data.user, { login: 'demo_client', role: 'client' });
    assert.equal(response.data.status, 'client');
    assert.equal(response.data.profile, null);
    await register('demo_client', 'client', 409);
    await save(client, profile, 403);
    await upload(client, examplePdf(), 403);
    await login('demo_client', 401, 'Synthetic-wrong-123');
    await login('demo_client', 403, password, { protection: false });
    const loggedIn = rememberCookie(await login('demo_client', 200, password, { cookie: client }));
    assert.notEqual(loggedIn, client);
    await api('/api/logout', { method: 'POST', cookie: loggedIn, body: {}, protection: false, status: 403 });
    assert.equal((await session(loggedIn)).data.user.login, 'demo_client');
    const loggedOut = await api('/api/logout', { method: 'POST', cookie: loggedIn, body: {} });
    assert.deepEqual(loggedOut.data, { user: null });
    assert.deepEqual((await session(loggedIn)).data, { user: null });
    await save(loggedIn, profile, 401);
    client = rememberCookie(await login('demo_client'));
  });

  await t.test('Анкеты, приватный PDF и изоляция трёх ролей и двух психологов', async () => {
    psychologist = rememberCookie(await register('demo_psy', 'psychologist'));
    secondPsychologist = rememberCookie(await register('demo_psy2', 'psychologist'));
    supervisor = rememberCookie(await register('demo_supervisor', 'supervisor'));
    assert.equal((await session(psychologist)).data.status, 'draft');
    await save(psychologist, { ...profile, displayName: '' }, 400);
    await save(psychologist, { ...profile, displayName: 'a'.repeat(81) }, 400);
    const firstSave = await save(psychologist, profile);
    assert.deepEqual(firstSave.data.profile, profile);
    assert.equal(firstSave.data.status, 'draft');
    assert.equal(firstSave.data.educationUploaded, false);
    await upload(psychologist, examplePdf(), 415, { contentType: 'text/plain' });
    await upload(psychologist, Buffer.from('not a PDF'), 400);
    await upload(psychologist, Buffer.alloc(2 * 1024 * 1024 + 1), 413);
    assert.equal((await session(psychologist)).data.educationUploaded, false);
    const shippedDemo = await readFile(join(root, 'demo-education.pdf'));
    const uploaded = await upload(psychologist, shippedDemo);
    assert.equal(uploaded.data.status, 'awaiting_review');
    assert.equal(uploaded.data.educationUploaded, true);
    assert.deepEqual(Object.keys(uploaded.data).sort(), ['educationUploaded', 'profile', 'status', 'user']);
    assert.equal((await session(secondPsychologist)).data.educationUploaded, false);
    assert.equal((await session(secondPsychologist)).data.profile, null);
    const uploadedFirst = await upload(secondPsychologist, examplePdf());
    assert.equal(uploadedFirst.data.status, 'draft');
    const otherProfile = { ...profile, displayName: 'Второй демо-психолог' };
    assert.deepEqual((await save(secondPsychologist, otherProfile)).data.profile, otherProfile);
    assert.equal((await session(secondPsychologist)).data.status, 'awaiting_review');
    assert.deepEqual((await session(psychologist)).data.profile, profile);
    await upload(supervisor, examplePdf(), 403);
    const supervisorProfile = {
      ...baseProfile,
      displayName: 'Демо-супервизор',
      supervisionTraining: 'Демонстрационная подготовка супервизора',
      individualPrice: 2500,
      groupPrice: 1200,
    };
    const supervisorSave = await save(supervisor, supervisorProfile);
    assert.deepEqual(supervisorSave.data.user, { login: 'demo_supervisor', role: 'supervisor' });
    assert.deepEqual(supervisorSave.data.profile, supervisorProfile);
    assert.equal(supervisorSave.data.status, 'awaiting_review');
    assert.equal(supervisorSave.data.educationUploaded, false);
    const clientAccount = (await session(client)).data;
    assert.deepEqual(clientAccount.user, { login: 'demo_client', role: 'client' });
    assert.equal(clientAccount.profile, null);
    assert.equal(clientAccount.educationUploaded, false);
    const privateSource = await fetch(origin + '/server.mjs');
    assert.equal(privateSource.status, 404);
    await privateSource.arrayBuffer();
    const localDemo = await fetch(origin + '/demo-education.pdf');
    assert.equal(localDemo.status, 404);
    await localDemo.arrayBuffer();
    const privateFile = await fetch(origin + '/api/education', { headers: { Cookie: psychologist } });
    assert.ok([404, 405].includes(privateFile.status));
    await privateFile.arrayBuffer();
  });

  await t.test('Действия вкладки первого аккаунта отклоняются после входа во второй', async () => {
    const first = rememberCookie(await register('demo_tab_first', 'psychologist'));
    const other = rememberCookie(await register('demo_tab_second', 'psychologist'));
    const otherProfile = { ...profile, displayName: 'Анкета второй вкладки' };
    await save(other, otherProfile);
    const current = rememberCookie(await login('demo_tab_second', 200, password, { cookie: first }));
    for (const cabinetLogin of ['demo_tab_first', null]) {
      const options = { cabinetLogin };
      const rejectedSave = await save(current, profile, 409, options);
      const rejectedUpload = await upload(current, examplePdf(), 409, options);
      const rejectedLogout = await api('/api/logout', {
        method: 'POST', cookie: current, body: {}, status: 409, ...options,
      });
      assert.equal(rejectedSave.cookie, null);
      assert.equal(rejectedUpload.cookie, null);
      assert.equal(rejectedLogout.cookie, null);
    }
    const state = (await session(current)).data;
    assert.deepEqual(state.user, { login: 'demo_tab_second', role: 'psychologist' });
    assert.deepEqual(state.profile, otherProfile);
    assert.equal(state.educationUploaded, false);
    await api('/api/logout', {
      method: 'POST', body: {}, cabinetLogin: 'demo_tab_first', status: 401,
    });
  });

  await t.test('Сохранение SQLite-профилей и статусов после перезапуска', async () => {
    await stopServer(server);
    ({ server, origin } = await startServer(dataDirectory));
    api = apiFor(origin, sessionOwners);
    const first = rememberCookie(await login('demo_psy'));
    const second = rememberCookie(await login('demo_psy2'));
    const supervisorAgain = rememberCookie(await login('demo_supervisor'));
    const clientAgain = rememberCookie(await login('demo_client'));
    assert.deepEqual((await session(first)).data.profile, profile);
    assert.equal((await session(first)).data.educationUploaded, true);
    assert.equal((await session(first)).data.status, 'awaiting_review');
    assert.equal((await session(second)).data.profile.displayName, 'Второй демо-психолог');
    assert.equal((await session(supervisorAgain)).data.profile.displayName, 'Демо-супервизор');
    assert.equal((await session(clientAgain)).data.status, 'client');
    assert.deepEqual((await session('unknown=synthetic')).data, { user: null });
  });

  await t.test('Каталоги, пробная заявка, открытие файлом и кабинет в документном стенде', async () => {
    const response = await fetch(origin + '/');
    assert.equal(response.status, 200);
    const html = await response.text();
    for (const route of ['psychologists', 'supervisors', 'groups', 'account']) {
      assert.ok(html.includes('href="#' + route + '"'), 'Ссылка на #' + route);
    }
    assert.match(html, /id="request-form"/);
    const scripts = await fetch(origin + '/app.js');
    assert.equal(scripts.status, 200);
    const source = await scripts.text();
    assert.match(source, /renderCard/);
    const styles = await fetch(origin + '/styles.css');
    assert.equal(styles.status, 200);
    await styles.text();

    const file = scriptPage(html, source, 'file:', () => assert.fail('API недоступен при открытии файлом'));
    file.route('#account');
    assert.equal(file.get('#account-file-guide').hidden, false);
    file.route('#psychologists');
    assert.equal(file.get('#account').hidden, true);
    assert.equal(file.get('#catalog-demo').hidden, false);
    assert.ok(file.get('#cards').children.length >= 2);
    file.route('#supervisors');
    assert.equal(file.get('#catalog-demo').hidden, false);
    assert.ok(file.get('#cards').children.length >= 2);
    const card = file.get('#cards').children[0];
    card.children.at(-1).fire('click');
    assert.equal(file.get('#request').open, true);
    assert.equal(file.get('#format-field').hidden, false);
    file.get('#request-form').fire('submit');
    assert.equal(file.get('#confirmation').hidden, false);
    assert.equal(file.get('#confirmation').focused, true);
    file.route('#account');
    assert.equal(file.get('#request').open, false);

    let cookie;
    const page = scriptPage(html, source, 'http:', async (path, request = { method: 'GET' }) => {
      const headers = { ...request.headers, ...(cookie ? { Cookie: cookie } : {}) };
      if (request.method !== 'GET') headers.Origin = origin;
      const response = await fetch(origin + path, { ...request, headers });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';', 1)[0];
      return response;
    });
    for (const [hash, name, empty] of [
      ['#psychologists', 'Психологи', 'Пока нет опубликованных анкет психологов.'],
      ['#supervisors', 'Супервизоры', 'Пока нет опубликованных анкет супервизоров.'],
    ]) {
      page.route(hash);
      assert.equal(page.get('#catalog-title').textContent, name);
      assert.equal(page.get('#catalog').hidden, false);
      assert.equal(page.get('#catalog-demo').hidden, true);
      await until(() => page.get('#catalog-feedback').textContent === empty, 'Пустое состояние каталога не показано');
      assert.equal(page.get('#cards').children.length, 0);
    }
    page.route('#groups');
    assert.equal(page.get('#catalog-title').textContent, 'Интервизии');
    assert.equal(page.get('#catalog').hidden, false);
    assert.equal(page.get('#catalog-demo').hidden, true);
    await until(() => page.get('#catalog-feedback').textContent === 'Пока нет опубликованных интервизий.',
      'Пустое состояние серверного каталога интервизий не показано');
    assert.equal(page.get('#cards').children.length, 0);
    page.route('#account');
    await until(() => page.get('#account-auth').hidden === false, 'Форма входа не показана');
    const auth = page.get('#auth-form');
    page.get('#auth-toggle').fire('click');
    auth.elements.login.value = 'demo_ui_psy';
    auth.elements.password.value = password;
    auth.elements.role.value = 'psychologist';
    auth.fire('submit');
    await until(() => page.get('#dashboard-title').textContent === 'Кабинет психолога', 'Кабинет психолога не открылся');
    const fields = page.get('#profile-form').elements;
    for (const [name, value] of Object.entries(profile)) fields[name].value = String(value);
    page.get('#profile-form').fire('submit');
    await until(() => page.get('#profile-feedback').textContent === 'Анкета сохранена.', 'Анкета из UI не сохранена');
    const pdf = new File([await readFile(join(root, 'demo-education.pdf'))], 'demo-education.pdf', {
      type: 'application/pdf',
    });
    page.get('#education-form').elements.pdf.files = [pdf];
    page.get('#education-form').fire('submit');
    await until(() => page.get('#education-feedback').textContent === 'Демонстрационный PDF сохранён.', 'PDF из UI не сохранён');
    assert.match(page.get('#profile-status').textContent, /ожидает проверки/i);
    page.get('#account-logout').fire('click');
    await until(() => page.get('#account-auth').hidden === false, 'Выход из UI не завершён');
    auth.elements.login.value = 'demo_ui_psy';
    auth.elements.password.value = password;
    auth.fire('submit');
    await until(() => page.get('#account-login').textContent === 'demo_ui_psy', 'Повторный вход из UI не завершён');

    cookie = rememberCookie(await register('demo_ui_other', 'psychologist', 201, { cookie }));
    const secondProfile = { ...profile, displayName: 'Данные другой вкладки' };
    await save(cookie, secondProfile);
    fields.displayName.value = 'Черновик первого аккаунта';
    page.get('#education-form').elements.pdf.files = [pdf];
    page.get('#profile-form').fire('submit');
    await until(() => page.get('#account-login').textContent === 'demo_ui_other', 'Старая вкладка не обновила сессию');
    assert.equal(fields.displayName.value, secondProfile.displayName);
    assert.equal(page.get('#education-form').elements.pdf.files.length, 0);
    const account = (await session(cookie)).data;
    assert.deepEqual(account.profile, secondProfile);
    assert.equal(account.educationUploaded, false);
  });
});
