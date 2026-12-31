const catalogs = {
  psychologists: {
    title: 'Психологи',
    profileTitle: 'Анкета психолога',
    roleLabel: 'Психолог',
    emptyMessage: 'Пока нет опубликованных анкет психологов.',
    description: 'Познакомьтесь со специалистами и выберите, с кем хотите начать.',
    action: 'Оставить заявку',
    entries: [
      {
        title: 'Анна Соколова', initials: 'АС', summary: 'Психолог-консультант',
        prices: [['Консультация', '1 500 ₽ за 50 минут']],
        details: [
          ['Образование', 'Высшее психологическое'],
          ['Дополнительное обучение', 'Курс по работе с тревогой'],
          ['Метод', 'Когнитивно-поведенческий подход'],
          ['Опыт', '1 год практики'],
          ['Запросы', 'Самооценка, отношения и перемены в жизни'],
        ],
      },
      {
        title: 'Мария Леонова', initials: 'МЛ', summary: 'Психолог-консультант',
        prices: [['Консультация', '1 000 ₽ за 50 минут']],
        details: [
          ['Образование', 'Переподготовка по психологическому консультированию'],
          ['Дополнительное обучение', 'Курс по навыкам психологического консультирования'],
          ['Метод', 'Клиент-центрированный подход'],
          ['Опыт', '6 месяцев практики под супервизией'],
          ['Запросы', 'Самоподдержка, границы и трудности общения'],
        ],
      },
    ],
  },
  supervisors: {
    title: 'Супервизоры',
    profileTitle: 'Анкета супервизора',
    roleLabel: 'Супервизор',
    emptyMessage: 'Пока нет опубликованных анкет супервизоров.',
    description: 'Обсудите рабочие вопросы и получите поддержку в профессиональной практике.',
    action: 'Оставить заявку',
    entries: [
      {
        title: 'Елена Волкова', initials: 'ЕВ', summary: 'Психолог, супервизор',
        prices: [['Индивидуально', '2 500 ₽'], ['В группе', '1 200 ₽']],
        details: [
          ['Образование и квалификация', 'Высшее психологическое, психолог-консультант'],
          ['Подготовка по супервизии', 'Программа подготовки супервизоров'],
          ['Опыт', '8 лет консультирования'],
          ['Направления', 'Начало частной практики и профессиональные границы'],
        ],
      },
      {
        title: 'Ирина Белова', initials: 'ИБ', summary: 'Психолог, супервизор',
        prices: [['Индивидуально', '3 000 ₽'], ['В группе', '1 500 ₽']],
        details: [
          ['Образование и квалификация', 'Высшее психологическое, психолог-консультант'],
          ['Подготовка по супервизии', 'Программа по групповой супервизии'],
          ['Опыт', '10 лет консультирования'],
          ['Направления', 'Работа с отношениями и разбор сложных случаев'],
        ],
      },
    ],
  },
  groups: {
    title: 'Интервизии',
    description: 'Встречайтесь с коллегами, чтобы разбирать случаи и делиться опытом.',
    action: 'Демонстрационная заявка',
    emptyMessage: 'Пока нет опубликованных интервизий.',
    entries: [
      {
        title: 'Первые клиенты', summary: 'Обсуждаем трудности в начале частной практики.',
        prices: [['Участие', 'Бесплатно']],
        details: [['Дата и время', '14 февраля 2027, 19:00 МСК'], ['Формат', 'Онлайн'], ['Свободные места', '4']],
      },
      {
        title: 'Границы в практике', summary: 'Обсуждаем договорённости, отмены и завершение работы.',
        prices: [['Участие', '700 ₽ за встречу']],
        details: [['Дата и время', '21 февраля 2027, 18:30 МСК'], ['Формат', 'Онлайн'], ['Свободные места', '3']],
      },
    ],
  },
};

const dialog = document.querySelector('#request');
const form = document.querySelector('#request-form');
const confirmation = document.querySelector('#confirmation');
const requestDetails = document.querySelector('#request-details');
const formatField = document.querySelector('#format-field');
const format = form.elements.format;
const catalog = document.querySelector('#catalog');
const cards = document.querySelector('#cards');
const catalogTitle = document.querySelector('#catalog-title');
const catalogBack = document.querySelector('#catalog-back');
const catalogDescription = document.querySelector('#catalog-description');
const catalogDemo = document.querySelector('#catalog-demo');
const catalogSearch = document.querySelector('#catalog-search');
const catalogQuery = catalogSearch.elements.query;
const catalogFeedback = document.querySelector('#catalog-feedback');
const catalogRetry = document.querySelector('#catalog-retry');
const publicProfile = document.querySelector('#public-profile');
const account = document.querySelector('#account');
const accountTitle = document.querySelector('#account-title');
const fileGuide = document.querySelector('#account-file-guide');
const accountLoading = document.querySelector('#account-loading');
const accountRetry = document.querySelector('#account-retry');
const accountAuth = document.querySelector('#account-auth');
const authTitle = document.querySelector('#auth-title');
const authForm = document.querySelector('#auth-form');
const authSubmit = document.querySelector('#auth-submit');
const authToggle = document.querySelector('#auth-toggle');
const authFeedback = document.querySelector('#auth-feedback');
const dashboard = document.querySelector('#account-dashboard');
const dashboardTitle = document.querySelector('#dashboard-title');
const logoutButton = document.querySelector('#account-logout');
const logoutFeedback = document.querySelector('#logout-feedback');
const profileForm = document.querySelector('#profile-form');
const profileFeedback = document.querySelector('#profile-feedback');
const educationForm = document.querySelector('#education-form');
const educationFeedback = document.querySelector('#education-feedback');
const specialistFields = {
  psychologist: document.querySelector('#psychologist-fields'),
  supervisor: document.querySelector('#supervisor-fields'),
};
const consultationPanels = document.querySelector('#consultation-panels');
const schedulePanel = document.querySelector('#schedule-panel');
const appointmentList = document.querySelector('#appointment-list');
const slotList = document.querySelector('#slot-list');
const slotForm = document.querySelector('#slot-form');
const slotStart = document.querySelector('#slot-start');
const appointmentsFeedback = document.querySelector('#appointments-feedback');
const slotsFeedback = document.querySelector('#slots-feedback');
const appointmentsRefresh = document.querySelector('#appointments-refresh');
const bookingSignIn = document.querySelector('#booking-sign-in');
const bookingSelection = document.querySelector('#booking-selection');
const bookingDetails = document.querySelector('#booking-selection-details');
const bookingConfirm = document.querySelector('#booking-confirm');
const bookingBack = document.querySelector('#booking-back');
const moscowTime = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Moscow',
});
const appointmentStatusLabels = {
  booked: 'Запланирована', cancelled: 'Отменена', completed: 'Состоялась',
};
const rubles = new Intl.NumberFormat('ru-RU');
const searchQueries = new Map();
let catalogRequest;
let displayedCatalog;
const administrationUpdates = 'BroadcastChannel' in window ? new BroadcastChannel('administration-updates') : null;
const profileFields = [...profileForm.querySelectorAll('input, textarea')];
const dashboardTitles = {
  client: 'Кабинет клиента',
  psychologist: 'Кабинет психолога',
  supervisor: 'Кабинет супервизора',
};
const accountButtons = [
  authSubmit, authToggle, logoutButton,
  profileForm.querySelector('button'), educationForm.querySelector('button'),
  slotForm.querySelector('button'), bookingConfirm, appointmentsRefresh,
];
let sessionReady = false;
let sessionLoading = false;
let accountPending = false;
let refreshAfterAction = false;
const cloudDemo = document.body?.dataset?.demoMode === 'true';
let demoCredentialsButton;
let registering = false;
let activeLogin = null;
let activeRole;
let bookingChoice;
let consultationRequest;
const consultationButtons = new Set();

function openRequest(entry, action) {
  form.reset();
  if (cloudDemo) {
    form.elements.name.value = 'Демо-пользователь';
    form.elements.email.value = 'demo@example.invalid';
  }
  form.hidden = false;
  confirmation.hidden = true;
  document.querySelector('#request-title').textContent = action;
  formatField.hidden = entry.prices.length === 1;
  format.disabled = formatField.hidden;
  format.replaceChildren(...entry.prices.map(([label, price], index) => new Option(`${label} · ${price}`, index)));
  const updateDetails = () => {
    const [label, price] = entry.prices[format.selectedIndex];
    requestDetails.textContent = `${entry.title} · ${label} · ${price}`;
  };
  format.onchange = updateDetails;
  updateDetails();
  dialog.showModal();
}

function renderList(items, className) {
  const list = document.createElement('dl');
  list.className = className;
  for (const [label, value] of items) {
    const row = document.createElement('div');
    const term = document.createElement('dt');
    const description = document.createElement('dd');
    term.textContent = label;
    description.textContent = value;
    row.append(term, description);
    list.append(row);
  }
  return list;
}

function renderCard(entry, action, { href, detail = false } = {}) {
  const card = document.createElement('article');
  card.className = 'card';
  if (entry.initials) {
    const portrait = document.createElement('div');
    portrait.className = 'portrait';
    portrait.setAttribute('aria-hidden', 'true');
    portrait.textContent = entry.initials;
    card.append(portrait);
  }
  if (!detail) {
    const title = document.createElement('h2');
    title.textContent = entry.title;
    card.append(title);
  }
  const summary = document.createElement('p');
  summary.className = 'card-summary';
  if (entry.summary) {
    summary.textContent = entry.summary;
    card.append(summary);
  }
  if (entry.details?.length) card.append(renderList(entry.details, 'card-details'));
  card.append(renderList(entry.prices, 'price'));
  if (!action) return card;
  const button = document.createElement(href ? 'a' : 'button');
  button.className = 'button';
  button.textContent = action;
  button.setAttribute('aria-label', `${action} — ${entry.title}`);
  if (href) {
    button.href = href;
  } else {
    button.type = 'button';
    button.addEventListener('click', () => openRequest(entry, action));
  }
  card.append(button);
  return card;
}

function toCatalogEntry(profile, route, detail) {
  const psychologist = route === 'psychologists';
  const prices = psychologist
    ? [['Консультация', profile.consultationPrice]]
    : [['Индивидуально', profile.individualPrice], ['В группе', profile.groupPrice]];
  const entry = {
    title: profile.displayName,
    initials: profile.displayName.split(/\s+/u).slice(0, 2).map(word => Array.from(word)[0]).join('').toLocaleUpperCase('ru'),
    summary: detail ? catalogs[route].roleLabel : profile.methods,
    prices: prices.map(([label, price]) => [label, `${rubles.format(price)} ₽`]),
  };
  if (detail) {
    entry.details = psychologist ? [
      ['Образование', profile.education],
      ['Дополнительное обучение', profile.additionalTraining],
      ['Методы работы', profile.methods],
      ['Опыт работы', profile.experience],
      ['Запросы', profile.requests],
    ] : [
      ['Образование и квалификация', profile.education],
      ['Подготовка по супервизии', profile.supervisionTraining],
      ['Опыт работы', profile.experience],
      ['Направления супервизии', profile.methods],
    ];
    entry.details = entry.details.filter(([, value]) => value);
  }
  return entry;
}

function renderCatalogResults() {
  if (!displayedCatalog) return;
  const { route, profiles } = displayedCatalog;
  const terms = catalogQuery.value.trim().toLocaleLowerCase('ru').split(/\s+/u).filter(Boolean);
  const found = profiles.filter(profile => {
    const searchable = `${profile.displayName} ${profile.methods}`.toLocaleLowerCase('ru');
    return terms.every(term => searchable.includes(term));
  });
  const fragment = document.createDocumentFragment();
  for (const profile of found) {
    fragment.append(renderCard(toCatalogEntry(profile, route, false), 'Открыть анкету', {
      href: `#${route}/${encodeURIComponent(profile.publicId)}`,
    }));
  }
  cards.replaceChildren(fragment);
  showFeedback(catalogFeedback, found.length ? '' : 'По этому запросу ничего не найдено.');
}

function consultationTime({ startsAt, endsAt }) {
  return `${moscowTime.formatRange(new Date(startsAt), new Date(endsAt))} МСК`;
}

function renderConsultationList(container, rows, emptyMessage, renderRow) {
  if (!rows.length) {
    const message = document.createElement('p');
    message.className = 'account-hint';
    message.textContent = emptyMessage;
    container.replaceChildren(message);
    return;
  }
  const list = document.createElement('ul');
  list.className = 'consultation-list';
  for (const row of rows) {
    const item = document.createElement('li');
    renderRow(item, row);
    list.append(item);
  }
  container.replaceChildren(list);
}

function consultationButton(label, action, inCabinet = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button button-secondary';
  button.textContent = label;
  button.addEventListener('click', action);
  if (inCabinet) consultationButtons.add(button);
  return button;
}

function renderPublicSlots(profile, slots) {
  const section = document.createElement('section');
  section.className = 'public-availability';
  const heading = document.createElement('h2');
  heading.textContent = 'Свободное время';
  const times = document.createElement('div');
  renderConsultationList(times, slots, 'У психолога пока нет свободного времени.', (item, slot) => {
    const button = consultationButton(consultationTime(slot), () => {
      bookingChoice = {
        publicId: profile.publicId,
        slotId: slot.id,
        expectedPrice: profile.consultationPrice,
        psychologistName: profile.displayName,
        ...slot,
      };
      location.hash = 'account';
    });
    item.append(button);
  });
  section.append(heading, times);
  return section;
}

async function loadCatalog(route, publicId, page) {
  const request = new AbortController();
  catalogRequest = request;
  const detail = publicId !== undefined;
  showFeedback(catalogFeedback, detail ? 'Загружаем анкету…' : 'Загружаем каталог…');
  try {
    const suffix = detail ? `/${encodeURIComponent(publicId)}` : '';
    const path = `/api/catalog/${route}${suffix}`;
    const options = { headers: { Accept: 'application/json' }, cache: 'no-store', signal: request.signal };
    const response = await fetch(path, options);
    if (request.signal.aborted) return;
    if (detail && response.status === 404) {
      showFeedback(catalogFeedback, 'Эта анкета сейчас недоступна. Вернитесь в каталог, чтобы выбрать специалиста.');
      return;
    }
    if (!response.ok) throw new Error('Ошибка каталога');
    const data = await response.json();
    if (request.signal.aborted) return;
    if (route === 'groups') {
      const entries = data.meetings.map(meeting => ({
        title: meeting.topic,
        hasSeats: meeting.freeSeats > 0,
        prices: [['Участие', meeting.priceRub ? `${rubles.format(meeting.priceRub)} ₽` : 'Бесплатно']],
        details: [
          ['Дата и время', moscowTime.format(new Date(meeting.startsAt)) + ' МСК'],
          ['Формат', 'Онлайн'],
          ['Свободные места', `${meeting.freeSeats} из ${meeting.capacity}`],
        ],
      }));
      cards.replaceChildren(...entries.map(entry => renderCard(entry, entry.hasSeats ? page.action : null)));
      showFeedback(catalogFeedback, entries.length ? '' : page.emptyMessage);
      return;
    }
    if (detail) {
      const entry = toCatalogEntry(data.profile, route, true);
      const psychologist = route === 'psychologists';
      const card = renderCard(entry, psychologist ? null : page.action, { detail: true });
      if (psychologist) {
        const slotsResponse = await fetch(path + '/slots', options);
        if (request.signal.aborted) return;
        if (slotsResponse.status === 404) {
          showFeedback(catalogFeedback, 'Эта анкета сейчас недоступна. Вернитесь в каталог, чтобы выбрать специалиста.');
          return;
        }
        if (!slotsResponse.ok) throw new Error('Ошибка загрузки свободного времени');
        const { slots } = await slotsResponse.json();
        if (request.signal.aborted) return;
        card.append(renderPublicSlots(data.profile, slots));
      }
      publicProfile.replaceChildren(card);
      publicProfile.hidden = false;
      catalogTitle.textContent = entry.title;
      document.title = `${entry.title} — Давай вместе`;
      showFeedback(catalogFeedback);
    } else if (data.profiles.length) {
      displayedCatalog = { route, profiles: data.profiles };
      catalogQuery.value = searchQueries.get(route) ?? '';
      catalogSearch.hidden = false;
      renderCatalogResults();
    } else {
      showFeedback(catalogFeedback, page.emptyMessage);
    }
  } catch {
    if (request.signal.aborted) return;
    showFeedback(catalogFeedback, detail ? 'Не удалось загрузить анкету.' : 'Не удалось загрузить каталог.', true);
    catalogRetry.hidden = false;
  }
}

function showFeedback(element, message = '', isError = false) {
  element.textContent = message;
  element.classList.toggle('is-error', isError);
}

function setRegistrationMode(enabled) {
  registering = enabled;
  authTitle.textContent = enabled ? 'Регистрация' : 'Вход';
  authSubmit.textContent = enabled ? 'Зарегистрироваться' : 'Войти';
  authToggle.textContent = enabled ? 'Уже есть аккаунт' : 'Создать аккаунт';
  document.querySelector('#auth-role-field').hidden = !enabled;
  authForm.elements.role.disabled = !enabled;
  authForm.elements.password.autocomplete = enabled ? 'new-password' : 'current-password';
  authForm.elements.password.value = '';
  if (cloudDemo) {
    demoCredentialsButton.hidden = !enabled;
    authForm.elements.password.type = enabled ? 'text' : 'password';
  }
  document.querySelector('#login-hint').hidden = !enabled;
  document.querySelector('#password-hint').hidden = !enabled;
  showFeedback(authFeedback);
}

function focusAccountHeading(heading) {
  if (!account.hidden) heading.focus();
}

function showBookingSelection() {
  bookingSignIn.hidden = !bookingChoice || activeRole === 'client';
  bookingSelection.hidden = !bookingChoice || activeRole !== 'client';
  if (!bookingSelection.hidden) {
    const { psychologistName, expectedPrice, publicId } = bookingChoice;
    bookingDetails.textContent = `${psychologistName} · ${consultationTime(bookingChoice)} · ${rubles.format(expectedPrice)} ₽`;
    bookingBack.href = `#psychologists/${publicId}`;
  }
}

function showAppointmentFinance(item, { id, status, payment, accrual }, role) {
  const detail = document.createElement('p');
  if (payment?.status === 'awaiting_payment') {
    detail.textContent = 'Деморежим. Ожидается тестовая оплата.';
    item.append(detail, consultationButton('Тестовая оплата', () => payAppointment(id), true));
  } else if (payment?.status === 'tariff_not_configured') {
    detail.textContent = 'Деморежим. Тариф оплаты ещё не настроен';
    item.append(detail);
  } else if (payment) {
    const label = payment.status === 'refunded' ? 'Тестовый возврат' : 'Тестовая оплата учтена';
    detail.textContent = `Деморежим. ${label} · ${rubles.format(payment.amountRub)} ₽`;
    item.append(detail);
  } else if (accrual) {
    const label = accrual.status === 'paid_out' ? 'Тестовая выплата отмечена' : 'Тестовое вознаграждение начислено';
    detail.textContent = `Деморежим. ${label} · ${rubles.format(accrual.amountRub)} ₽`;
    const reference = document.createElement('p');
    reference.textContent = `ID записи для тестовой выплаты · ${id}`;
    item.append(detail, reference);
  } else if (role === 'psychologist' && status === 'completed') {
    detail.textContent = 'Деморежим. Вознаграждение пока не начислено.';
    item.append(detail);
  }
}

function showConsultations(appointments, slots, role) {
  consultationButtons.clear();
  const now = Date.now();
  renderConsultationList(appointmentList, appointments, 'Записей пока нет.', (item, appointment) => {
    const time = document.createElement('p');
    const name = role === 'client' ? `${appointment.psychologistName} · ` : '';
    time.textContent = name + consultationTime(appointment);
    const status = document.createElement('p');
    status.textContent = `${appointmentStatusLabels[appointment.status]} · ${rubles.format(appointment.priceRub)} ₽`;
    item.append(time, status);
    showAppointmentFinance(item, appointment, role);
    if (appointment.status !== 'booked') return;
    if (Date.parse(appointment.startsAt) > now) {
      const cancel = consultationButton('Отменить запись', () => changeAppointment(appointment.id, 'cancel'), true);
      if (appointment.payment?.status === 'paid' || role === 'psychologist') {
        const note = document.createElement('p');
        note.textContent = role === 'client'
          ? 'Деморежим. При отмене будет учтён тестовый возврат.'
          : 'Деморежим. При отмене оплаченной записи будет учтён тестовый возврат.';
        item.append(note);
      }
      item.append(cancel);
    } else if (role === 'psychologist' && Date.parse(appointment.endsAt) <= now) {
      item.append(consultationButton('Отметить состоявшейся', () => changeAppointment(appointment.id, 'complete'), true));
    }
  });
  if (role === 'psychologist') {
    renderConsultationList(slotList, slots, 'Свободного времени пока нет.', (item, slot) => {
      const time = document.createElement('p');
      time.textContent = consultationTime(slot);
      item.append(time, consultationButton('Убрать время', () => removeSlot(slot.id), true));
    });
  }
  updateAccountButtons();
}

async function loadConsultations(cabinetLogin = activeLogin, role = activeRole) {
  const request = {};
  consultationRequest = request;
  const isCurrent = () => consultationRequest === request && cabinetLogin === activeLogin;
  try {
    const [{ appointments }, { slots }] = await Promise.all([
      accountRequest('appointments?finance=demo', { cabinetLogin }),
      role === 'psychologist' ? accountRequest('slots', { cabinetLogin }) : { slots: [] },
    ]);
    if (isCurrent()) showConsultations(appointments, slots, role);
    return isCurrent();
  } catch (error) {
    if (isCurrent()) showFeedback(appointmentsFeedback, error.message, true);
    return false;
  }
}

function showSession(session, moveFocus = false) {
  const { user, profile, educationUploaded, status } = session;
  accountAuth.hidden = Boolean(user);
  dashboard.hidden = !user;

  const login = user?.login ?? null;
  if (activeLogin !== login) {
    authForm.reset();
    setRegistrationMode(false);
    profileForm.reset();
    educationForm.reset();
    showFeedback(profileFeedback);
    showFeedback(educationFeedback);
    showFeedback(logoutFeedback);
    showFeedback(appointmentsFeedback);
    showFeedback(slotsFeedback);
    slotStart.value = '';
    consultationButtons.clear();
    appointmentList.replaceChildren();
    slotList.replaceChildren();
    for (const input of profileFields) {
      input.value = profile?.[input.name] ?? (cloudDemo && input.type !== 'number' ? 'Демонстрационные сведения' : '');
      if (cloudDemo && input.type !== 'number') input.readOnly = true;
    }
    activeLogin = login;
  }

  if (cloudDemo && profile) {
    for (const input of profileFields) {
      if (input.type !== 'number' && profile[input.name] !== undefined) input.value = profile[input.name];
    }
  }
  activeRole = user?.role;
  showBookingSelection();
  const canBook = activeRole === 'psychologist' || activeRole === 'client';
  consultationPanels.hidden = !canBook;
  schedulePanel.hidden = activeRole !== 'psychologist';
  if (canBook) loadConsultations();

  if (!user) {
    document.querySelector('#account-login').textContent = '';
    if (moveFocus) focusAccountHeading(authTitle);
    return;
  }

  const psychologist = user.role === 'psychologist';
  const client = user.role === 'client';
  const statusElement = document.querySelector('#profile-status');
  const help = document.querySelector('#account-status-help');
  dashboardTitle.textContent = dashboardTitles[user.role];
  document.querySelector('#account-login').textContent = user.login;
  document.querySelector('#client-catalog-link').hidden = !client;
  document.querySelector('#specialist-forms').hidden = client;
  document.querySelector('#education-panel').hidden = !psychologist;
  for (const [role, fieldset] of Object.entries(specialistFields)) {
    fieldset.hidden = role !== user.role;
    fieldset.disabled = fieldset.hidden;
  }
  document.querySelector('#education-label').textContent = psychologist ? 'Образование' : 'Образование и квалификация';
  document.querySelector('#methods-label').textContent = psychologist ? 'Методы работы' : 'Направления супервизии';
  document.querySelector('#education-status').textContent = educationUploaded ? 'PDF загружен' : 'PDF ещё не загружен';
  document.querySelector('#education-submit').textContent = educationUploaded ? 'Заменить PDF' : 'Загрузить PDF';
  statusElement.hidden = client;
  if (client) {
    help.textContent = 'Выберите свободное время в анкете психолога и подтвердите запись здесь.';
  } else if (status === 'published') {
    statusElement.textContent = 'Анкета опубликована';
    help.textContent = psychologist
      ? 'Анкета видна в каталоге. Изменение анкеты или замена PDF снимет её с публикации до повторной проверки.'
      : 'Анкета видна в каталоге. Изменение анкеты снимет её с публикации до повторной проверки.';
  } else if (status === 'blocked') {
    statusElement.textContent = 'Анкета заблокирована';
    help.textContent = 'Публикация недоступна до разблокировки администратором.';
  } else if (status === 'rejected') {
    statusElement.textContent = 'Анкета отклонена';
    help.textContent = 'Исправьте анкету и сохраните её для повторной проверки.';
  } else if (status === 'removed') {
    statusElement.textContent = 'Анкета снята с публикации';
    help.textContent = 'Повторную публикацию подтверждает администратор.';
  } else if (status === 'awaiting_review') {
    statusElement.textContent = 'Анкета ожидает проверки';
    help.textContent = 'Анкета появится в каталоге после проверки оператором.';
  } else {
    statusElement.textContent = 'Черновик анкеты';
    if (psychologist && !educationUploaded) {
      help.textContent = 'Заполните обязательные поля анкеты и загрузите демонстрационный PDF.';
    } else {
      help.textContent = 'Заполните и сохраните анкету.';
    }
  }
  if (moveFocus) focusAccountHeading(dashboardTitle);
}

async function accountRequest(path, { method = 'GET', body, pdf, cabinetLogin } = {}) {
  const headers = { Accept: 'application/json' };
  if (method !== 'GET') {
    headers['X-Requested-With'] = 'local-cabinet';
    headers['Content-Type'] = pdf ? 'application/pdf' : 'application/json';
  }
  if (cabinetLogin) headers['X-Cabinet-Login'] = cabinetLogin;
  const response = await fetch('/api/' + path, {
    method,
    headers,
    body: pdf ?? (body === undefined ? undefined : JSON.stringify(body)),
    cache: 'no-store',
  }).catch(() => {
    throw new Error(cloudDemo ? 'Сервер демонстрации недоступен. Попробуйте позже.' : 'Не удалось связаться с локальным сервером. Проверьте, запущен ли он.');
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const error = new Error(data?.error || 'Сервер не ответил на запрос. Попробуйте ещё раз.');
    error.status = response.status;
    throw error;
  }
  return data;
}

function updateAccountButtons() {
  const disabled = accountPending || sessionLoading || !sessionReady;
  for (const button of accountButtons) button.disabled = disabled;
  for (const button of consultationButtons) button.disabled = disabled;
}

async function refreshSession(moveFocus = false) {
  sessionLoading = true;
  sessionReady = false;
  updateAccountButtons();
  accountRetry.hidden = true;
  showFeedback(accountLoading, 'Загружаем кабинет…');
  try {
    const session = await accountRequest('session');
    const loginChanged = activeLogin !== null && activeLogin !== session.user?.login;
    showSession(session, moveFocus || loginChanged);
    sessionReady = true;
    showFeedback(accountLoading, loginChanged ? 'Сессия на этой вкладке обновилась.' : '');
    return true;
  } catch (error) {
    accountAuth.hidden = true;
    dashboard.hidden = true;
    showFeedback(accountLoading, error.message, true);
    accountRetry.hidden = false;
    return false;
  } finally {
    sessionLoading = false;
    updateAccountButtons();
  }
}

function loadAccount() {
  if (location.protocol === 'file:') {
    fileGuide.hidden = false;
    return;
  }
  if (accountPending) refreshAfterAction = true;
  else if (!sessionLoading) refreshSession();
}

async function runAccountAction(feedback, pendingMessage, action, requiresSession = false) {
  if (accountPending || sessionLoading || !sessionReady) return;
  accountPending = true;
  updateAccountButtons();
  showFeedback(feedback, pendingMessage);
  const before = activeLogin;
  try {
    await action(before);
  } catch (error) {
    if (requiresSession && (error.status === 401 || error.status === 409)) {
      showFeedback(feedback);
      refreshAfterAction = false;
      if (await refreshSession(error.status === 401)) {
        if (activeLogin === before && error.status === 409) {
          showFeedback(feedback, error.message, true);
        } else {
          const message = activeLogin
            ? 'Сессия обновилась. Проверьте текущий кабинет.'
            : 'Сессия завершилась. Войдите снова.';
          showFeedback(accountLoading, message);
        }
      }
    } else {
      showFeedback(feedback, error.message, true);
    }
  } finally {
    accountPending = false;
    updateAccountButtons();
    if (refreshAfterAction) {
      refreshAfterAction = false;
      if (!account.hidden) loadAccount();
    }
  }
}

if (cloudDemo) {
  const hex = size => Array.from(crypto.getRandomValues(new Uint8Array(size)), byte => byte.toString(16).padStart(2, '0')).join('');
  authForm.elements.login.pattern = 'demo-[a-f0-9]{12}';
  authForm.elements.password.pattern = 'Demo![a-f0-9]{32}';
  demoCredentialsButton = document.createElement('button');
  demoCredentialsButton.type = 'button';
  demoCredentialsButton.className = 'button button-secondary';
  demoCredentialsButton.textContent = 'Создать тестовые логин и пароль';
  demoCredentialsButton.hidden = true;
  authToggle.insertAdjacentElement('afterend', demoCredentialsButton);
  demoCredentialsButton.addEventListener('click', () => {
    authForm.elements.login.value = 'demo-' + hex(6);
    authForm.elements.password.value = 'Demo!' + hex(16);
    showFeedback(authFeedback, 'Сохраните эти тестовые данные до регистрации. Не используйте свой обычный пароль.');
  });
  accountButtons.push(demoCredentialsButton);
  const pdfInput = educationForm.elements.pdf;
  pdfInput.required = false;
  pdfInput.disabled = true;
  pdfInput.closest('label').hidden = true;
  form.elements.name.readOnly = true;
  form.elements.email.readOnly = true;
  document.querySelector('#login-hint').textContent = 'Используйте сгенерированный тестовый логин.';
  document.querySelector('#password-hint').textContent = 'Используйте сгенерированный тестовый пароль.';
  document.querySelector('#education-hint').textContent = 'Кнопка загружает только встроенный демонстрационный PDF.';
}

accountRetry.addEventListener('click', () => {
  loadAccount();
  focusAccountHeading(accountTitle);
});
authToggle.addEventListener('click', () => {
  setRegistrationMode(!registering);
  focusAccountHeading(authTitle);
});
authForm.addEventListener('submit', event => {
  event.preventDefault();
  const { login, password, role } = authForm.elements;
  const body = { login: login.value, password: password.value };
  if (registering) body.role = role.value;
  runAccountAction(authFeedback, 'Подождите…', async () => {
    const session = await accountRequest(registering ? 'register' : 'login', { method: 'POST', body });
    showSession(session, true);
  });
});
logoutButton.addEventListener('click', () => {
  runAccountAction(logoutFeedback, 'Выходим из кабинета…', async cabinetLogin => {
    const session = await accountRequest('logout', { method: 'POST', body: {}, cabinetLogin });
    if (activeRole === 'client') bookingChoice = undefined;
    showSession(session, true);
  }, true);
});
profileForm.addEventListener('submit', event => {
  event.preventDefault();
  const body = {};
  for (const input of profileFields) {
    if (input.matches(':disabled')) continue;
    const value = input.value.trim();
    if (input.required && !value) {
      showFeedback(profileFeedback, 'Заполните обязательные поля анкеты.', true);
      input.focus();
      return;
    }
    body[input.name] = input.type === 'number' ? input.valueAsNumber : value;
  }
  runAccountAction(profileFeedback, 'Сохраняем анкету…', async cabinetLogin => {
    const session = await accountRequest('profile', { method: 'PUT', body, cabinetLogin });
    showSession(session);
    showFeedback(profileFeedback, 'Анкета сохранена.');
  }, true);
});
educationForm.addEventListener('submit', event => {
  event.preventDefault();
  if (cloudDemo) {
    runAccountAction(educationFeedback, 'Загружаем демонстрационный PDF…', async cabinetLogin => {
      const response = await fetch('/demo-education.pdf', { cache: 'no-store' });
      if (!response.ok) throw new Error('Демонстрационный PDF недоступен.');
      const session = await accountRequest('education', { method: 'PUT', pdf: await response.blob(), cabinetLogin });
      showSession(session);
      showFeedback(educationFeedback, 'Демонстрационный PDF сохранён.');
    }, true);
    return;
  }
  const input = educationForm.elements.pdf;
  const pdf = input.files[0];
  if (!pdf || !/\.pdf$/i.test(pdf.name)) {
    showFeedback(educationFeedback, 'Выберите файл PDF.', true);
    input.focus();
    return;
  }
  if (pdf.size > 2 * 1024 * 1024) {
    showFeedback(educationFeedback, 'Выберите PDF размером до 2 МиБ.', true);
    input.focus();
    return;
  }
  runAccountAction(educationFeedback, 'Загружаем PDF…', async cabinetLogin => {
    const session = await accountRequest('education', { method: 'PUT', pdf, cabinetLogin });
    if (input.files[0] === pdf) educationForm.reset();
    showSession(session);
    showFeedback(educationFeedback, 'Демонстрационный PDF сохранён.');
  }, true);
});

slotForm.addEventListener('submit', event => {
  event.preventDefault();
  const date = new Date(slotStart.value + '+03:00');
  if (!Number.isFinite(date.getTime())) {
    showFeedback(slotsFeedback, 'Укажите дату и время по Москве.', true);
    return;
  }
  runAccountAction(slotsFeedback, 'Добавляем время…', async cabinetLogin => {
    await accountRequest('slots', { method: 'POST', body: { startsAt: date.toISOString() }, cabinetLogin });
    slotStart.value = '';
    showFeedback(slotsFeedback, 'Время добавлено.');
    await loadConsultations();
  }, true);
});

function removeSlot(id) {
  runAccountAction(slotsFeedback, 'Убираем время…', async cabinetLogin => {
    await accountRequest(`slots/${id}`, { method: 'DELETE', cabinetLogin });
    showFeedback(slotsFeedback, 'Время убрано.');
    await loadConsultations();
  }, true);
}

function changeAppointment(id, action) {
  runAccountAction(appointmentsFeedback, 'Обновляем запись…', async cabinetLogin => {
    await accountRequest(`appointments/${id}/${action}`, { method: 'POST', body: {}, cabinetLogin });
    const message = action === 'cancel' ? 'Запись отменена.' : 'Консультация отмечена как состоявшаяся.';
    showFeedback(appointmentsFeedback, message);
    await loadConsultations();
  }, true);
}

function payAppointment(id) {
  runAccountAction(appointmentsFeedback, 'Деморежим. Учитываем тестовую оплату…', async cabinetLogin => {
    await accountRequest(`appointments/${id}/pay`, { method: 'POST', body: {}, cabinetLogin });
    showFeedback(appointmentsFeedback, 'Деморежим. Тестовая оплата учтена.');
    await loadConsultations();
  }, true);
}

bookingConfirm.addEventListener('click', () => {
  if (!bookingChoice || activeRole !== 'client') return;
  const { publicId, slotId, expectedPrice } = bookingChoice;
  runAccountAction(appointmentsFeedback, 'Подтверждаем запись…', async cabinetLogin => {
    await accountRequest('appointments', { method: 'POST', body: { publicId, slotId, expectedPrice }, cabinetLogin });
    bookingChoice = undefined;
    showBookingSelection();
    showFeedback(appointmentsFeedback, 'Вы записаны на консультацию.');
    await loadConsultations();
  }, true);
});

bookingBack.addEventListener('click', () => {
  bookingChoice = undefined;
  showBookingSelection();
});

appointmentsRefresh.addEventListener('click', () => {
  runAccountAction(appointmentsFeedback, 'Обновляем записи…', async () => {
    if (await loadConsultations()) showFeedback(appointmentsFeedback);
  }, true);
});

function renderPage(moveFocus = false) {
  if (dialog.open) dialog.close();
  catalogRequest?.abort();
  displayedCatalog = undefined;
  const hash = location.hash.slice(1);
  const [route, ...path] = hash.split('/');
  const page = Object.hasOwn(catalogs, route) ? catalogs[route] : undefined;
  const showAccount = hash === 'account';
  document.querySelector('#home').hidden = Boolean(page) || showAccount;
  catalog.hidden = !page;
  account.hidden = !showAccount;
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === `#${page ? route : hash}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (page) {
    const demo = location.protocol === 'file:';
    const publicId = !demo && route !== 'groups' && path.length ? path.join('/') : undefined;
    const detail = publicId !== undefined;
    catalogTitle.textContent = detail ? page.profileTitle : page.title;
    catalogDescription.textContent = detail ? '' : page.description;
    catalogDescription.hidden = detail;
    catalogBack.href = detail ? `#${route}` : '#home';
    catalogBack.textContent = detail ? '← В каталог' : '← На главную';
    catalogDemo.hidden = !demo;
    catalogSearch.hidden = true;
    catalogRetry.hidden = true;
    publicProfile.hidden = true;
    publicProfile.replaceChildren();
    cards.replaceChildren();
    showFeedback(catalogFeedback);
    if (demo) cards.replaceChildren(...page.entries.map(entry => renderCard(entry, page.action)));
    else loadCatalog(route, publicId, page);
  }
  if (showAccount) loadAccount();
  const pageTitle = showAccount ? accountTitle.textContent : page ? catalogTitle.textContent : undefined;
  document.title = pageTitle ? pageTitle + ' — Давай вместе' : 'Давай вместе — психологическая поддержка онлайн';
  if (moveFocus) {
    const title = showAccount ? accountTitle : page ? catalogTitle : document.querySelector('#home-title');
    title.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

catalogSearch.addEventListener('submit', event => event.preventDefault());
catalogQuery.addEventListener('input', () => {
  if (!displayedCatalog) return;
  searchQueries.set(displayedCatalog.route, catalogQuery.value);
  renderCatalogResults();
});
catalogRetry.addEventListener('click', () => renderPage(true));
document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  document.querySelector('#content').focus();
});
document.querySelector('.close').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => form.reset());
form.addEventListener('submit', event => {
  event.preventDefault();
  form.reset();
  form.hidden = true;
  confirmation.hidden = false;
  confirmation.focus();
});
window.addEventListener('hashchange', () => renderPage(true));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !account.hidden) loadAccount();
});
administrationUpdates?.addEventListener('message', ({ data }) => {
  const section = location.hash.slice(1).split('/')[0];
  if (data === 'profiles' && section === 'account') loadAccount();
  if (!catalog.hidden && (section === 'groups' ? data === 'groups' : data === 'profiles')) renderPage();
});
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  if (!account.hidden) loadAccount();
  if (!catalog.hidden) renderPage();
});
renderPage();
