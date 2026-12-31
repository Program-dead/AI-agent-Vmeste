import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { isAccountLogin, openAccountStore, sessionAgeSeconds } from './account-store.mjs';
import { ConsultationError } from './consultation-store.mjs';
import { HttpError, readBody } from './request-body.mjs';
import {
  readRuntimeConfig, validDemoLogin, validDemoPassword, validRequestHost, validMutationOrigin
} from './runtime-config.mjs';

const runtime = readRuntimeConfig();
const { host, port, demoMode, secureCookies } = runtime;
const root = fileURLToPath(new URL('.', import.meta.url));
// Never open a local/persistent database in demonstration mode.
const demoPdf = demoMode ? await readFile(new URL('demo-education.pdf', import.meta.url)) : null;
const store = await openAccountStore(root, process.env.DATA_DIR, { ephemeral: demoMode, databaseUrl: runtime.databaseUrl });
try {
  if (runtime.demoAdminPassword) {
    await store.administration.ensureDemoAccount('demo-admin', runtime.demoAdminPassword);
  } else if (runtime.databaseUrl) {
    await store.administration.disableDemoAccount();
  }
} catch (error) {
  await store.close();
  throw error;
}
const consultations = store.consultations;
const cookieName = 'cabinet_sid';
const adminCookieName = 'administration_sid';
const maxJsonBytes = 16 * 1024;
const maxPdfBytes = 2 * 1024 * 1024;
const roles = ['client', 'psychologist', 'supervisor'];
const profileFields = { displayName: 80, education: 500, experience: 1000, methods: 1000 };
const roleProfileFields = {
  psychologist: { text: { requests: 1000, additionalTraining: 500 }, prices: ['consultationPrice'] },
  supervisor: { text: { supervisionTraining: 500 }, prices: ['individualPrice', 'groupPrice'] }
};
const uuid = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const uuidValue = new RegExp(`^${uuid}$`);
const catalogRoute = new RegExp(`^/api/catalog/(psychologists|supervisors)(?:/(${uuid}))?$`);
const publicSlotsRoute = new RegExp(`^/api/catalog/psychologists/(${uuid})/slots$`);
const removeSlotRoute = new RegExp(`^/api/slots/(${uuid})$`);
const appointmentActionRoute = new RegExp(`^/api/appointments/(${uuid})/(cancel|complete|pay)$`);
const adminProfileRoute = /^\/api\/admin\/profiles\/([a-z0-9_-]{3,32})(?:\/(pdf|moderation))?$/;
const adminMeetingRoute = new RegExp(`^/api/admin/meetings/(${uuid})(/visibility)?$`);
const adminPayoutRoute = new RegExp(`^/api/admin/appointments/(${uuid})/demo-payout$`);
const moderationActions = ['approve', 'reject', 'remove', 'block', 'unblock'];
const staticFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/admin', ['admin.html', 'text/html; charset=utf-8']],
  ['/admin.js', ['admin.js', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']]
]);


const securityHeaders = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  ...(secureCookies ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
  ...(demoMode ? { 'X-Robots-Tag': 'noindex, nofollow, noarchive' } : {})
};

function reply(response, status, body, contentType, sendBody = true, headers = {}) {
  response.writeHead(status, {
    ...securityHeaders,
    ...headers,
    'Content-Type': contentType,
    'Content-Length': Buffer.byteLength(body)
  });
  response.end(sendBody ? body : undefined);
}

function json(response, status, body, sendBody) {
  reply(response, status, JSON.stringify(body), 'application/json; charset=utf-8', sendBody);
}

function sessionToken(request, name = cookieName) {
  const cookies = request.headers.cookie?.split(';') ?? [];
  const values = cookies
    .map((cookie) => cookie.trim())
    .filter((cookie) => cookie.startsWith(name + '='))
    .map((cookie) => cookie.slice(name.length + 1));
  if (values.length === 1 && /^[A-Za-z0-9_-]{43}$/.test(values[0])) return values[0];
}

function setSessionCookie(response, token, name = cookieName) {
  const maxAge = token ? sessionAgeSeconds : 0;
  const path = name === adminCookieName ? '/api/admin' : '/';
  response.setHeader('Set-Cookie', `${name}=${token ?? ''}; Path=${path}; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secureCookies ? '; Secure' : ''}`);
}

function authorizeMutation(request) {
  if (!validMutationOrigin(request.headersDistinct, runtime, server.address().port)) {
    throw new HttpError(403, 'Запрос должен исходить из кабинета приложения.');
  }
}

function demoHtml(body, admin) {
  const warning = admin
    ? '<strong>Демонстрационный режим.</strong> Не является действующим сервисом психологической помощи; консультации и платежи тестовые. Только вымышленные данные. Вход: demo-admin и отдельно заданный демонстрационный пароль. Все изменения исчезнут после перезапуска.'
    : '<strong>Демонстрационный режим.</strong> Не является действующим сервисом психологической помощи; консультации и платежи тестовые. Не вводите реальные имена, пароли, медицинские или персональные данные. Используйте сгенерированный логин demo- с 12 строчными hex-символами и пароль Demo! с 32 строчными hex-символами. Текст анкет заменяется вымышленными примерами. Разрешён только <a href="/demo-education.pdf" download>демонстрационный PDF</a>. Все изменения исчезнут после перезапуска.';
  const storageNotice = runtime.databaseUrl
    ? ' Демонстрационные данные сохраняются после перезапуска.'
    : ' Все изменения исчезнут после перезапуска.';
  const adminUnavailable = admin && !runtime.demoAdminPassword ? ' Администратор не настроен.' : '';
  return body.toString('utf8').replace('<body>', '<body data-demo-mode="true">')
    .replace('</header>', '</header>\n  <p class="wrap account-hint" role="note">'
      + warning.replace(' Все изменения исчезнут после перезапуска.', '') + storageNotice + adminUnavailable + '</p>')
    .replace('Укажите вымышленные данные и придумайте пароль для этой локальной версии.', 'Используйте только сгенерированные демонстрационные логин и пароль.')
    .replace('Локальная версия. Заявки на супервизии и интервизии демонстрационные.', 'Демонстрационная версия. Все заявки и платежи тестовые.')
    .replace('Локальная версия. Используйте вымышленные данные.', 'Демонстрационная версия. Используйте только вымышленные данные.');
}

function demoProfile(body, account) {
  if (!demoMode) return body;
  const name = account.role === 'psychologist' ? 'Психолог' : 'Супервизор';
  const prices = {};
  for (const field of ['consultationPrice', 'individualPrice', 'groupPrice']) {
    if (Object.hasOwn(body, field)) prices[field] = body[field];
  }
  return {
    ...prices,
    displayName: `Демо-${name} ${account.login.slice(-12)}`,
    education: 'Вымышленное образование (демонстрация)',
    experience: 'Вымышленный опыт (демонстрация)',
    methods: 'Демонстрационные методы работы',
    requests: 'Пример запроса (демонстрация)',
    additionalTraining: 'Вымышленное дополнительное обучение',
    supervisionTraining: 'Вымышленная подготовка супервизора'
  };
}


async function readJson(request) {
  const data = await readBody(request, 'application/json', maxJsonBytes);
  let body;
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
  } catch {
    throw new HttpError(400, 'Ожидались данные в формате JSON.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Ожидался объект JSON.');
  }
  return body;
}

function validateCredentials(login, password) {
  if (!isAccountLogin(login)) {
    throw new HttpError(400, 'Логин должен содержать от 3 до 32 строчных латинских букв, цифр, дефисов или подчёркиваний.');
  }
  if (typeof password !== 'string' || password.length < 10 || password.length > 128 || !password.isWellFormed()) {
    throw new HttpError(400, 'Пароль должен содержать от 10 до 128 символов.');
  }
}

function validateProfile(body, role) {
  const profile = {};
  for (const [field, limit] of Object.entries(profileFields)) {
    const value = typeof body[field] === 'string' ? body[field].trim() : '';
    if (!value || value.length > limit || !value.isWellFormed()) {
      throw new HttpError(400, 'Заполните все поля анкеты и проверьте длину текста.');
    }
    profile[field] = value;
  }

  const { text, prices } = roleProfileFields[role];
  for (const [field, limit] of Object.entries(text)) {
    if (!Object.hasOwn(body, field)) continue;
    const raw = body[field];
    if (typeof raw !== 'string' || !raw.isWellFormed() || raw.trim().length > limit) {
      throw new HttpError(400, 'Проверьте длину текста в дополнительных полях анкеты.');
    }
    profile[field] = raw.trim() || null;
  }
  for (const field of prices) {
    if (!Object.hasOwn(body, field)) continue;
    const value = body[field];
    if (!Number.isInteger(value) || value < 1 || value > 1_000_000) {
      throw new HttpError(400, 'Укажите стоимость целым числом от 1 до 1 000 000 рублей.');
    }
    profile[field] = value;
  }
  return profile;
}

function validateSlotStart(value) {
  const startsAt = typeof value === 'string' ? Date.parse(value) : NaN;
  if (!Number.isFinite(startsAt) || new Date(startsAt).toISOString() !== value) {
    throw new HttpError(400, 'Укажите корректные дату и время в UTC.');
  }
  return startsAt;
}

function validateBooking({ publicId, slotId, expectedPrice }) {
  if (typeof publicId !== 'string' || !uuidValue.test(publicId)
    || typeof slotId !== 'string' || !uuidValue.test(slotId)) {
    throw new HttpError(400, 'Выберите время в анкете психолога.');
  }
  if (expectedPrice !== undefined && (!Number.isInteger(expectedPrice) || expectedPrice < 1 || expectedPrice > 1_000_000)) {
    throw new HttpError(400, 'Проверьте указанную стоимость.');
  }
  return { publicId, slotId, expectedPrice };
}

function validatePdf(data) {
  const text = data.toString('latin1');
  const tailOffset = Math.max(0, text.length - 1024);
  const marker = /(?:\r\n|\n|\r)startxref[\t \r\n]+(\d{1,7})[\t \r\n]+%%EOF[\t \r\n\f\x00]*$/.exec(text.slice(tailOffset));
  const header = /^%PDF-(?:1\.[0-7]|2\.0)(?:\r\n|\n|\r)/.exec(text);
  if (header && marker) {
    const offset = Number(marker[1]);
    const end = tailOffset + marker.index;
    if (offset >= header[0].length && offset < end) {
      const xref = text.slice(offset, end);
      const table = /^xref[\t \r\n]+\d+[\t ]+\d+[\t \r\n]+\d{10}[\t ]+\d{5}[\t ]+[fn][\t \r\n]/.test(xref)
        && /(?:\r\n|\n|\r)trailer[\t \r\n]*<</.test(xref);
      if (table) {
        const objects = text.slice(header[0].length, offset);
        const firstObject = /^[\t ]*\d+[\t ]+\d+[\t ]+obj[\t \r\n]/m.exec(objects);
        if (firstObject && objects.indexOf('endobj', firstObject.index + firstObject[0].length) !== -1) return;
      }
      const stream = /^\d+[\t ]+\d+[\t ]+obj[\t \r\n]+<</.test(xref)
        && /\/Type[\t \r\n]*\/XRef\b/.test(xref)
        && />>[\t \r\n]*stream(?:\r\n|\n|\r)/.test(xref)
        && /endstream[\t \r\n]+endobj[\t \r\n]*$/.test(xref);
      if (stream) return;
    }
  }
  throw new HttpError(400, 'Выберите корректный демонстрационный PDF.');
}

let hashing = 0;
// Global per-process limits don't rely on spoofable forwarding headers.
// Shared demo quotas intentionally favour safety over production availability.
let authWindow = Date.now();
let authAttempts = 0;
let mutationWindow = Date.now();
let mutations = 0;
let demoWrites = 0;
function limitDemoMutation(path) {
  if (!demoMode || path === '/api/logout' || path === '/api/admin/logout') return;
  if (Date.now() - mutationWindow >= 60_000) {
    mutationWindow = Date.now();
    mutations = 0;
  }
  if (mutations >= 120 || demoWrites >= 10_000) {
    throw new HttpError(429, 'Достигнут лимит запросов демонстрации.');
  }
  mutations++;
  demoWrites++;
}

async function withPasswordSlot(operation) {
  if (demoMode) {
    if (Date.now() - authWindow >= 60_000) {
      authWindow = Date.now();
      authAttempts = 0;
    }
    if (authAttempts >= 30) throw new HttpError(429, 'Слишком много попыток входа. Повторите позже.');
    authAttempts++;
  }
  if (hashing >= (demoMode ? 2 : 4)) throw new HttpError(429, 'Слишком много одновременных запросов. Повторите попытку.');
  hashing += 1;
  try {
    return await operation();
  } finally {
    hashing -= 1;
  }
}

async function requireAccount(request, token, allowedRoles) {
  const account = await store.findSession(token);
  if (!account) throw new HttpError(401, 'Войдите в личный кабинет.');
  const logins = request.headersDistinct['x-cabinet-login'];
  if (logins?.length !== 1 || logins[0] !== account.login) {
    throw new HttpError(409, 'Аккаунт в этой вкладке сменился. Откройте кабинет заново.');
  }
  if (allowedRoles && !allowedRoles.includes(account.role)) {
    throw new HttpError(403, 'Действие недоступно для вашей роли.');
  }
  return account;
}

async function requireAdministrator(request, token, confirmLogin = true) {
  const user = await store.administration.findSession(token);
  if (!user || user.role !== 'administrator' || (demoMode && user.login !== 'demo-admin')) {
    throw new HttpError(401, 'Войдите как администратор.');
  }
  const logins = request.headersDistinct['x-cabinet-login'];
  if (confirmLogin && (logins?.length !== 1 || logins[0] !== user.login)) {
    throw new HttpError(409, 'Администратор в этой вкладке сменился. Обновите страницу.');
  }
  return user;
}

function validateMeeting(body) {
  const topic = demoMode ? 'Демонстрационная интервизия' : typeof body.topic === 'string' ? body.topic.trim() : '';
  if (!topic || topic.length > 160 || !topic.isWellFormed() || /[\u0000-\u001f]/u.test(topic)) {
    throw new HttpError(400, 'Укажите тему встречи длиной до 160 символов.');
  }
  const startsAt = validateSlotStart(body.startsAt);
  const { capacity, freeSeats, priceRub } = body;
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000
      || !Number.isInteger(freeSeats) || freeSeats < 0 || freeSeats > capacity) {
    throw new HttpError(400, 'Укажите вместимость от 1 до 1000 и число свободных мест в её пределах.');
  }
  if (!Number.isInteger(priceRub) || priceRub < 0 || priceRub > 1_000_000) {
    throw new HttpError(400, 'Укажите стоимость целым числом от 0 до 1 000 000 рублей.');
  }
  return { topic, startsAt, capacity, freeSeats, priceRub };
}

async function handleAdministration(request, response, method, path) {
  if (demoMode && !runtime.demoAdminPassword) {
    throw new HttpError(401, 'Демонстрационный администратор не настроен.');
  }
  const administration = store.administration;
  const token = sessionToken(request, adminCookieName);
  const read = method === 'GET' || method === 'HEAD';
  if (method === 'POST' && path === '/api/admin/login') {
    const { login, password } = await readJson(request);
    validateCredentials(login, password);
    if (demoMode && (login !== 'demo-admin' || !validDemoPassword(password))) {
      throw new HttpError(401, 'Неверный логин или пароль администратора.');
    }
    const session = await withPasswordSlot(() => administration.authenticate(login, password, token));
    if (!session) throw new HttpError(401, 'Неверный логин или пароль администратора.');
    setSessionCookie(response, session, adminCookieName);
    json(response, 200, { user: (await administration.findSession(session)) });
    return;
  }
  if (read && path === '/api/admin/session') {
    json(response, 200, { user: (await requireAdministrator(request, token, false)) }, method === 'GET');
    return;
  }

  const profileMatch = adminProfileRoute.exec(path);
  const meetingMatch = adminMeetingRoute.exec(path);
  const payoutMatch = adminPayoutRoute.exec(path);
  const overview = read && path === '/api/admin/overview';
  const logout = method === 'POST' && path === '/api/admin/logout';
  const createMeeting = method === 'POST' && path === '/api/admin/meetings';
  if (!profileMatch && !meetingMatch && !payoutMatch && !overview && !logout && !createMeeting) {
    throw new HttpError(404, 'Страница не найдена.');
  }

  const user = await requireAdministrator(request, token);
  if (read && overview) {
    json(response, 200, {
      users: (await administration.users()),
      profiles: (await store.specialists()),
      appointments: (await consultations.administrativeAppointments()),
      meetings: (await administration.meetings())
    }, method === 'GET');
    return;
  }
  if (read && profileMatch) {
    const [, login, action] = profileMatch;
    const account = await store.requireSpecialist(login);
    if (!action) {
      json(response, 200, (await store.specialistDetails(account)), method === 'GET');
      return;
    }
    if (action === 'pdf') {
      const pdf = await store.specialistPdf(account);
      if (!pdf) throw new HttpError(404, 'Демонстрационный PDF не найден.');
      response.setHeader('Content-Disposition', 'attachment; filename="education-demo.pdf"');
      reply(response, 200, Buffer.from(pdf), 'application/octet-stream', method === 'GET', {
        'Content-Security-Policy': "default-src 'none'; sandbox; frame-ancestors 'none'",
        'Cross-Origin-Resource-Policy': 'same-origin'
      });
      return;
    }
  }
  if (method === 'POST' || method === 'PUT') {
    const body = await readJson(request);
    await requireAdministrator(request, token);
    if (logout) {
      await administration.removeSession(token);
      setSessionCookie(response, undefined, adminCookieName);
      json(response, 200, { user: null });
      return;
    }
    if (profileMatch) {
      const [, login, action] = profileMatch;
      const account = await store.requireSpecialist(login);
      if (method === 'PUT' && !action) {
        const profile = validateProfile(demoProfile(body, account), account.role);
        json(response, 200, (await store.saveProfile(account, profile, user.login)));
        return;
      }
      if (method === 'POST' && action === 'moderation') {
        if (!moderationActions.includes(body.action)) throw new HttpError(400, 'Выберите действие с анкетой.');
        json(response, 200, (await store.moderateProfile(account, body.action, user.login)));
        return;
      }
    }
    if (method === 'POST' && payoutMatch) {
      if (Object.keys(body).length) throw new HttpError(400, 'Для тестовой выплаты отправьте пустой объект JSON.');
      json(response, 200, (await consultations.markDemoPayout(payoutMatch[1])));
      return;
    }
    if (createMeeting || (method === 'PUT' && meetingMatch && !meetingMatch[2])) {
      const meeting = await administration.saveMeeting(meetingMatch?.[1], validateMeeting(body));
      json(response, createMeeting ? 201 : 200, { meeting });
      return;
    }
    if (method === 'POST' && meetingMatch?.[2]) {
      if (typeof body.visible !== 'boolean') throw new HttpError(400, 'Укажите видимость встречи.');
      const meeting = await administration.setMeetingVisibility(meetingMatch[1], body.visible);
      json(response, 200, { meeting });
      return;
    }
  }
  throw new HttpError(404, 'Страница не найдена.');
}

async function handle(request, response) {
  if (!validRequestHost(request.headersDistinct, runtime, server.address().port)) {
    throw new HttpError(400, 'Откройте разрешённый адрес приложения.');
  }

  const method = request.method;
  const path = request.url;
  if (path === '/admin' || path === '/admin.js' || path.startsWith('/api/admin/')) {
    response.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  }
  if (method === 'GET' || method === 'HEAD') {
    if (path === '/healthz') {
      json(response, 200, { status: 'ok' }, method === 'GET');
      return;
    }
    if (demoMode && path === '/demo-education.pdf') {
      reply(response, 200, demoPdf, 'application/octet-stream', method === 'GET', {
        'Content-Disposition': 'attachment; filename="demo-education.pdf"'
      });
      return;
    }
    const asset = staticFiles.get(path);
    if (asset) {
      const [name, contentType] = asset;
      let body = await readFile(new URL(name, import.meta.url));
      if (demoMode && contentType.startsWith('text/html')) body = demoHtml(body, path === '/admin');
      reply(response, 200, body, contentType, method === 'GET');
      return;
    }
    if (path === '/api/catalog/groups') {
      json(response, 200, { meetings: (await store.administration.publicMeetings()) }, method === 'GET');
      return;
    }
    const publicSlotsMatch = publicSlotsRoute.exec(path);
    if (publicSlotsMatch) {
      json(response, 200, { slots: (await consultations.publicSlots(publicSlotsMatch[1])) }, method === 'GET');
      return;
    }
    const catalogMatch = catalogRoute.exec(path);
    if (catalogMatch) {
      const [, section, publicId] = catalogMatch;
      const role = section === 'psychologists' ? 'psychologist' : 'supervisor';
      if (publicId) {
        const profile = await store.findCatalogProfile(role, publicId);
        if (!profile) throw new HttpError(404, 'Публичная анкета не найдена.');
        json(response, 200, { profile }, method === 'GET');
      } else {
        json(response, 200, { profiles: (await store.listCatalog(role)) }, method === 'GET');
      }
      return;
    }
  } else {
    authorizeMutation(request);
    limitDemoMutation(path);
  }

  if (path.startsWith('/api/admin/')) {
    await handleAdministration(request, response, method, path);
    return;
  }

  const token = sessionToken(request);
  if (method === 'GET' && path === '/api/session') {
    json(response, 200, (await store.view((await store.findSession(token)))));
    return;
  }
  if (method === 'POST' && (path === '/api/register' || path === '/api/login')) {
    const { login, password, role } = await readJson(request);
    validateCredentials(login, password);
    const register = path === '/api/register';
    if (demoMode && (!validDemoLogin(login) || !validDemoPassword(password))) {
      throw new HttpError(400, 'Используйте вымышленные демонстрационные логин и пароль указанного формата.');
    }
    if (register && !roles.includes(role)) throw new HttpError(400, 'Выберите доступную роль.');
    const session = await withPasswordSlot(() => register
      ? store.register(login, password, role, token, demoMode ? 500 : undefined)
      : store.authenticate(login, password, token));
    if (!session) {
      if (register) throw new HttpError(409, 'Этот логин уже занят.');
      throw new HttpError(401, 'Неверный логин или пароль.');
    }
    setSessionCookie(response, session.token);
    json(response, register ? 201 : 200, (await store.view(session.account)));
    return;
  }
  if (path === '/api/slots') {
    const allowed = ['psychologist'];
    if (method === 'GET') {
      const account = await requireAccount(request, token, allowed);
      json(response, 200, { slots: (await consultations.slots(account)) });
      return;
    }
    if (method === 'POST') {
      await requireAccount(request, token, allowed);
      const { startsAt } = await readJson(request);
      const account = await requireAccount(request, token, allowed);
      const slot = await consultations.addSlot(account, validateSlotStart(startsAt));
      json(response, 201, { slot });
      return;
    }
  }
  const removeSlotMatch = method === 'DELETE' && removeSlotRoute.exec(path);
  if (removeSlotMatch) {
    const account = await requireAccount(request, token, ['psychologist']);
    await consultations.removeSlot(account, removeSlotMatch[1]);
    json(response, 200, {});
    return;
  }
  const includeFinance = path === '/api/appointments?finance=demo';
  if (method === 'GET' && (path === '/api/appointments' || includeFinance)) {
    const account = await requireAccount(request, token, ['psychologist', 'client']);
    json(response, 200, { appointments: (await consultations.appointments(account, includeFinance)) });
    return;
  }
  if (method === 'POST' && path === '/api/appointments') {
    const allowed = ['client'];
    await requireAccount(request, token, allowed);
    const body = await readJson(request);
    const account = await requireAccount(request, token, allowed);
    const appointment = await consultations.book(account, validateBooking(body));
    json(response, 201, { appointment });
    return;
  }
  const appointmentActionMatch = method === 'POST' && appointmentActionRoute.exec(path);
  if (appointmentActionMatch) {
    const [, id, action] = appointmentActionMatch;
    const allowed = action === 'cancel' ? ['psychologist', 'client']
      : action === 'pay' ? ['client'] : ['psychologist'];
    await requireAccount(request, token, allowed);
    const body = await readJson(request);
    const account = await requireAccount(request, token, allowed);
    if (action === 'pay') {
      if (Object.keys(body).length) throw new HttpError(400, 'Для тестовой оплаты отправьте пустой объект JSON.');
      json(response, 200, { payment: (await consultations.pay(account, id)) });
      return;
    }
    const appointment = await consultations.changeAppointment(account, id, action);
    json(response, 200, { appointment });
    return;
  }
  if (method === 'POST' && path === '/api/logout') {
    await requireAccount(request, token);
    await readJson(request);
    await requireAccount(request, token);
    await store.removeSession(token);
    setSessionCookie(response);
    json(response, 200, { user: null });
    return;
  }
  if (method === 'PUT' && path === '/api/profile') {
    const allowed = ['psychologist', 'supervisor'];
    await requireAccount(request, token, allowed);
    const body = await readJson(request);
    const account = await requireAccount(request, token, allowed);
    const profile = validateProfile(demoProfile(body, account), account.role);
    json(response, 200, (await store.saveProfile(account, profile)));
    return;
  }
  if (method === 'PUT' && path === '/api/education') {
    const allowed = ['psychologist'];
    await requireAccount(request, token, allowed);
    const pdf = await readBody(request, 'application/pdf', demoMode ? demoPdf.length : maxPdfBytes);
    if (demoMode && !pdf.equals(demoPdf)) {
      throw new HttpError(400, 'В деморежиме разрешён только предоставленный демонстрационный PDF.');
    }
    validatePdf(pdf);
    const account = await requireAccount(request, token, allowed);
    json(response, 200, (await store.saveEducation(account, pdf)));
    return;
  }
  throw new HttpError(404, 'Страница не найдена.');
}

const server = createServer({ headersTimeout: 10_000, requestTimeout: 30_000 }, (request, response) => {
  handle(request, response).catch((error) => {
    if (response.destroyed) return;
    if (!request.complete) {
      response.setHeader('Connection', 'close');
      request.resume();
    }
    if (error instanceof HttpError || error instanceof ConsultationError) {
      json(response, error.status, { error: error.message }, request.method !== 'HEAD');
      return;
    }
    console.error('Ошибка обработки запроса:', demoMode ? error.name : error.message);
    json(response, 500, { error: 'Ошибка сервера.' }, request.method !== 'HEAD');
  });
});

server.on('error', (error) => {
  console.error('Не удалось запустить сервер:', error.message);
  store.close();
  process.exitCode = 1;
});
server.listen(port, host, () => {
  console.log(`Давай вместе: http://${host}:${server.address().port}`);
  if (runtime.publicOrigin) console.log(`Публичный адрес: ${runtime.publicOrigin}`);
  if (demoMode) console.log(runtime.databaseUrl
    ? 'Деморежим: PostgreSQL, только вымышленные данные.'
    : 'Деморежим: SQLite в памяти, только вымышленные данные.');
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => store.close()));
}
