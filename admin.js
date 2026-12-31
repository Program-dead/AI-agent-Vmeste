const byId = id => document.getElementById(id);
const cloudDemo = document.body?.dataset?.demoMode === 'true';
const loginForm = byId('admin-login');
const workspace = byId('admin-workspace');
const profileSelect = byId('admin-profile-select');
const profileDetail = byId('admin-profile-detail');
const feedback = byId('admin-feedback');
const profileFeedback = byId('admin-profile-feedback');
const financeFeedback = byId('admin-finance-feedback');
const meetingFeedback = byId('admin-meeting-feedback');
const roles = { psychologist: 'Психолог', supervisor: 'Супервизор', client: 'Клиент', administrator: 'Администратор' };
const profileStatuses = {
  draft: 'Черновик', awaiting_review: 'Ожидает проверки', published: 'Опубликована',
  rejected: 'Отклонена', removed: 'Снята с публикации', blocked: 'Заблокирована',
};
const moderation = {
  approve: 'Одобрить и опубликовать', reject: 'Отклонить', remove: 'Снять с публикации',
  block: 'Заблокировать', unblock: 'Разблокировать',
};
const events = {
  approve: 'Опубликована', reject: 'Отклонена', remove: 'Снята с публикации', block: 'Заблокирована',
  unblock: 'Разблокирована', unpublish: 'Снята с публикации', edit: 'Отредактирована',
};
const commonFields = [
  ['displayName', 'Имя в каталоге', 80], ['education', 'Образование', 500],
  ['experience', 'Опыт', 1000], ['methods', 'Методы или направления работы', 1000],
];
const profileFields = {
  psychologist: [
    ['requests', 'Запросы', 1000], ['additionalTraining', 'Дополнительное обучение', 500, true],
    ['consultationPrice', 'Стоимость консультации, ₽', 0],
  ],
  supervisor: [
    ['supervisionTraining', 'Подготовка по супервизии', 500],
    ['individualPrice', 'Индивидуальная супервизия, ₽', 0], ['groupPrice', 'Групповая супервизия, ₽', 0],
  ],
};
const appointments = { booked: 'Запланирована', cancelled: 'Отменена', completed: 'Состоялась' };
const payments = {
  awaiting_payment: 'Ожидает тестовой оплаты', tariff_not_configured: 'Тариф оплаты ещё не настроен',
  paid: 'Тестовая оплата', refunded: 'Тестовая оплата и возврат',
};
const moscowTime = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Moscow',
});
const moscowInput = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  timeZone: 'Europe/Moscow',
});
const rubles = new Intl.NumberFormat('ru-RU');
const money = amount => rubles.format(amount) + ' ₽';
const time = date => moscowTime.format(new Date(date)) + ' МСК';
const updates = 'BroadcastChannel' in window ? new BroadcastChannel('administration-updates') : null;
let login;
let busy = false;

function node(tag, value) {
  const element = document.createElement(tag);
  if (value !== undefined) element.textContent = value;
  return element;
}

function button(label, handle, primary = false) {
  const element = node('button', label);
  element.type = handle ? 'button' : 'submit';
  element.className = 'button' + (primary ? '' : ' button-secondary');
  if (handle) element.addEventListener('click', handle);
  return element;
}

function formField(name, title, type, value, options = {}) {
  const element = node('label', title);
  const control = node(type === 'textarea' ? 'textarea' : 'input');
  if (type !== 'textarea') control.type = type;
  control.name = name;
  control.required = !options.optional;
  if (options.maxLength) control.maxLength = options.maxLength;
  if (type === 'number') {
    control.min = options.min;
    control.max = options.max;
    control.step = 1;
    control.inputMode = 'numeric';
  }
  control.value = value ?? '';
  if (cloudDemo && (type === 'text' || type === 'textarea')) {
    control.readOnly = true;
    control.value = value || (name === 'topic' ? 'Демонстрационная интервизия' : 'Демонстрационные сведения');
    control.defaultValue = control.value;
  }
  element.append(control);
  return element;
}

function list(element, rows, empty) {
  element.replaceChildren(...(rows.length ? rows : [node('li', empty)]));
}

function showFeedback(element, message = '', error = false) {
  element.textContent = message;
  element.classList.toggle('is-error', error);
}

async function request(path, { method = 'GET', body, download } = {}) {
  const headers = { Accept: download ? 'application/octet-stream' : 'application/json' };
  if (login) headers['X-Cabinet-Login'] = login;
  if (method !== 'GET') {
    headers['X-Requested-With'] = 'local-cabinet';
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch('/api/admin/' + path, { method, headers, body: JSON.stringify(body), cache: 'no-store' })
    .catch(() => { throw new Error(cloudDemo ? 'Сервер демонстрации недоступен.' : 'Локальный сервер недоступен.'); });
  if (download && response.ok) return response.blob();
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const error = new Error(result?.error || 'Сервер не ответил на запрос.');
    error.status = response.status;
    throw error;
  }
  return result;
}

function showLogin() {
  login = undefined;
  workspace.hidden = true;
  loginForm.hidden = false;
  byId('admin-identity').textContent = '';
  for (const id of ['admin-users', 'admin-profile-select', 'admin-profile-detail', 'admin-appointments', 'admin-meetings']) {
    byId(id).replaceChildren();
  }
  for (const element of [profileFeedback, financeFeedback, meetingFeedback]) showFeedback(element);
}

async function run(element, operation) {
  if (busy) return;
  busy = true;
  const controls = [...document.querySelectorAll('button:not(:disabled), select:not(:disabled)')];
  for (const control of controls) control.disabled = true;
  showFeedback(element);
  try {
    await operation();
  } catch (error) {
    if (login && error.status === 401) {
      showLogin();
      showFeedback(feedback, error.message, true);
    } else {
      showFeedback(element, error.message, true);
    }
  } finally {
    for (const control of controls) control.disabled = false;
    busy = false;
  }
}

async function showProfile() {
  profileDetail.replaceChildren();
  if (!profileSelect.value) return;
  const path = 'profiles/' + encodeURIComponent(profileSelect.value);
  const detail = await request(path);
  const specialist = detail.user;
  const status = node('p', profileStatuses[detail.status]);
  status.className = 'account-profile-status';
  profileDetail.append(status);

  if (specialist.role === 'psychologist') {
    const metadata = detail.educationDocument;
    profileDetail.append(node('p', metadata ? `Демонстрационный PDF · ${rubles.format(metadata.sizeBytes)} байт` : 'PDF ещё не загружен.'));
    if (metadata) {
      profileDetail.append(button('Скачать PDF', () => run(profileFeedback, async () => {
        const pdf = await request(path + '/pdf', { download: true });
        const link = node('a');
        link.href = URL.createObjectURL(pdf);
        link.download = 'education-demo.pdf';
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      })));
    }
  }

  const actions = node('div');
  actions.className = 'account-actions';
  const available = detail.status === 'blocked' ? ['unblock'] : [
    ...(detail.status === 'published' ? ['remove'] : detail.status !== 'draft' ? ['approve'] : []),
    ...(detail.status !== 'rejected' ? ['reject'] : []),
    'block',
  ];
  for (const action of available) {
    actions.append(button(moderation[action], () => run(profileFeedback, async () => {
      const result = await request(path + '/moderation', { method: 'POST', body: { action } });
      updates?.postMessage('profiles');
      updateProfileOption(result);
      await showProfile();
      showFeedback(profileFeedback, 'Статус анкеты обновлён.');
    }), action === 'approve'));
  }
  profileDetail.append(actions);
  if (available.includes('approve')) {
    const hint = node('p', 'Перед публикацией проверьте анкету и документ. Уберите контакты и личные сведения из публичных полей.');
    hint.className = 'account-hint';
    profileDetail.append(hint);
  }

  const editor = node('details');
  editor.className = 'admin-subsection';
  editor.append(node('summary', 'Редактировать анкету'));
  const form = node('form');
  form.method = 'post';
  for (const [name, title, length, optional] of [...commonFields, ...profileFields[specialist.role]]) {
    const type = length === 0 ? 'number' : length <= 80 ? 'text' : 'textarea';
    form.append(formField(name, title, type, detail.profile?.[name], { min: 1, max: 1_000_000, maxLength: length, optional }));
  }
  const formFeedback = node('p');
  formFeedback.className = 'account-feedback';
  formFeedback.setAttribute('role', 'status');
  form.append(button('Сохранить анкету', undefined, true), formFeedback);
  form.addEventListener('submit', event => {
    event.preventDefault();
    run(formFeedback, async () => {
      const fields = [...form.elements].filter(input => input.name);
      const body = Object.fromEntries(fields.map(input => [input.name, input.type === 'number' ? input.valueAsNumber : input.value]));
      const result = await request(path, { method: 'PUT', body });
      updates?.postMessage('profiles');
      updateProfileOption(result);
      await showProfile();
      showFeedback(profileFeedback, 'Анкета сохранена.');
    });
  });
  editor.append(form);
  profileDetail.append(editor);

  if (detail.history.length) {
    const history = node('details');
    history.className = 'admin-subsection';
    const items = node('ul');
    items.className = 'consultation-list';
    list(items, detail.history.map(event => node('li',
      `${time(event.changedAt)} · ${events[event.action]} · ${event.operator ?? 'Локальная CLI'}`)));
    history.append(node('summary', 'История модерации'), items);
    profileDetail.append(history);
  }
}

function profileLabel({ login, role, displayName, status }) {
  const name = displayName ? `${displayName} (${login})` : login;
  return `${roles[role]} · ${name} · ${profileStatuses[status]}`;
}

function updateProfileOption(result) {
  const option = profileSelect.selectedOptions[0];
  option.textContent = profileLabel({ ...result.user, displayName: result.profile?.displayName, status: result.status });
}

function renderAppointments(rows) {
  list(byId('admin-appointments'), rows.map(row => {
    const item = node('li');
    item.append(
      node('strong', `${time(row.startsAt)} · ${appointments[row.status]} · ${money(row.priceRub)}`),
      node('p', `Психолог ${row.psychologistName} (${row.psychologistLogin}), клиент ${row.clientLogin}`)
    );
    if (row.payment) {
      const { amountRub, paidAt, refundedAt, status } = row.payment;
      const payment = paidAt ? `${money(amountRub)} · Оплачено ${time(paidAt)}` : '';
      const refund = refundedAt ? ` · Возвращено ${money(amountRub)} · ${time(refundedAt)}` : '';
      item.append(node('p', [payments[status], payment].filter(Boolean).join(' · ') + refund));
    }
    if (row.accrual) {
      const { amountRub, accruedAt, paidOutAt } = row.accrual;
      item.append(node('p', `Комиссия ${money(row.commissionRub)} · Начисление ${money(amountRub)} · ${time(accruedAt)}`));
      if (paidOutAt) {
        item.append(node('p', `Тестовая выплата ${money(amountRub)} · ${time(paidOutAt)}`));
      } else {
        item.append(button('Отметить тестовую выплату', () => run(financeFeedback, async () => {
          const result = await request(`appointments/${row.id}/demo-payout`, { method: 'POST', body: {} });
          renderAppointments((await request('overview')).appointments);
          showFeedback(financeFeedback, result.changed ? 'Тестовая выплата отмечена.' : 'Тестовая выплата уже была отмечена.');
        })));
      }
    }
    return item;
  }), 'Записей пока нет.');
}

function dateFormValue(date) {
  const parts = Object.fromEntries(moscowInput.formatToParts(new Date(date)).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function meetingForm(meeting) {
  const form = node('form');
  form.method = 'post';
  const path = meeting ? 'meetings/' + meeting.id : 'meetings';
  const fields = [
    formField('topic', 'Тема', 'text', meeting?.topic, { maxLength: 160 }),
    formField('startsAt', 'Дата и время (МСК)', 'datetime-local', meeting && dateFormValue(meeting.startsAt)),
    formField('capacity', 'Вместимость', 'number', meeting?.capacity, { min: 1, max: 1000 }),
    formField('freeSeats', 'Свободные места', 'number', meeting?.freeSeats, { min: 0, max: 1000 }),
    formField('priceRub', 'Стоимость, ₽', 'number', meeting?.priceRub ?? 0, { min: 0, max: 1_000_000 }),
  ];
  const actions = node('div');
  actions.className = 'account-actions';
  actions.append(button(meeting ? 'Сохранить' : 'Создать черновик', undefined, true));
  const formFeedback = node('p');
  formFeedback.className = 'account-feedback';
  formFeedback.setAttribute('role', 'status');
  if (meeting) {
    actions.append(button(meeting.visible ? 'Скрыть' : 'Опубликовать', () => run(formFeedback, async () => {
      await request(path + '/visibility', { method: 'POST', body: { visible: !meeting.visible } });
      updates?.postMessage('groups');
      renderMeetings((await request('overview')).meetings);
      showFeedback(meetingFeedback, meeting.visible ? 'Встреча скрыта.' : 'Встреча опубликована.');
    })));
  }
  form.append(...fields, actions, formFeedback);
  form.addEventListener('submit', event => {
    event.preventDefault();
    run(formFeedback, async () => {
      const { topic, startsAt, capacity, freeSeats, priceRub } = form.elements;
      const date = new Date(startsAt.value + '+03:00');
      if (!Number.isFinite(date.getTime())) throw new Error('Укажите корректные дату и время по Москве.');
      await request(path, {
        method: meeting ? 'PUT' : 'POST',
        body: { topic: topic.value, startsAt: date.toISOString(), capacity: capacity.valueAsNumber,
          freeSeats: freeSeats.valueAsNumber, priceRub: priceRub.valueAsNumber },
      });
      if (meeting?.visible) updates?.postMessage('groups');
      if (!meeting) form.reset();
      renderMeetings((await request('overview')).meetings);
      showFeedback(meetingFeedback, meeting ? 'Встреча сохранена.' : 'Черновик встречи создан.');
    });
  });
  return form;
}

function renderMeetings(rows) {
  list(byId('admin-meetings'), rows.map(meeting => {
    const item = node('li');
    const details = node('details');
    const visibility = meeting.visible ? 'Опубликована' : 'Скрыта';
    details.append(node('summary', `${meeting.topic} · ${time(meeting.startsAt)} · ${visibility}`), meetingForm(meeting));
    item.append(details);
    return item;
  }), 'Встреч пока нет.');
}

async function loadOverview() {
  const data = await request('overview');
  list(byId('admin-users'), data.users.map(user => node('li', `${user.login} · ${roles[user.role]}`)), 'Аккаунтов пока нет.');
  const selected = profileSelect.value;
  profileSelect.replaceChildren(
    new Option(data.profiles.length ? 'Выберите анкету' : 'Анкет пока нет', ''),
    ...data.profiles.map(profile => new Option(profileLabel(profile), profile.login))
  );
  if (data.profiles.some(profile => profile.login === selected)) profileSelect.value = selected;
  renderAppointments(data.appointments);
  renderMeetings(data.meetings);
  await showProfile();
}

async function openWorkspace(user) {
  login = user.login;
  byId('admin-identity').textContent = user.login;
  loginForm.hidden = true;
  workspace.hidden = false;
  await loadOverview();
}

if (cloudDemo) {
  loginForm.elements.login.value = 'demo-admin';
  loginForm.elements.login.readOnly = true;
  loginForm.elements.password.pattern = 'Demo![a-f0-9]{32}';
}
byId('admin-meeting-create').append(meetingForm());
loginForm.addEventListener('submit', event => {
  event.preventDefault();
  run(feedback, async () => {
    const { login, password } = loginForm.elements;
    const body = { login: login.value.trim(), password: password.value };
    password.value = '';
    const data = await request('login', { method: 'POST', body });
    loginForm.reset();
    if (cloudDemo) loginForm.elements.login.value = 'demo-admin';
    await openWorkspace(data.user);
  });
});
byId('admin-refresh').addEventListener('click', () => run(feedback, loadOverview));
byId('admin-logout').addEventListener('click', () => run(feedback, async () => {
  await request('logout', { method: 'POST', body: {} });
  showLogin();
}));
profileSelect.addEventListener('change', () => run(profileFeedback, showProfile));

run(feedback, async () => {
  let data;
  try {
    data = await request('session');
  } catch (error) {
    showLogin();
    if (error.status !== 401) throw error;
    return;
  }
  await openWorkspace(data.user);
});
