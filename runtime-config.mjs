/** Cloud access is intentionally demo-only and never uses forwarded HTTP headers. */
export function validDemoLogin(login) {
  return typeof login === 'string' && /^demo-[a-f0-9]{12}$/.test(login);
}

export function validDemoPassword(password) {
  return typeof password === 'string' && /^Demo![a-f0-9]{32}$/.test(password);
}

export function readRuntimeConfig(env = process.env) {
  if (env.DEMO_MODE !== undefined && !['true', 'false'].includes(env.DEMO_MODE)) {
    throw new Error('DEMO_MODE должен быть true или false.');
  }
  const demoMode = env.DEMO_MODE === 'true';
  const cloud = env.RENDER === 'true' || env.PUBLIC_ORIGIN !== undefined
    || env.RENDER_EXTERNAL_URL !== undefined || env.HOST === '0.0.0.0';
  const host = env.HOST ?? (cloud ? '0.0.0.0' : '127.0.0.1');
  if (host !== (cloud ? '0.0.0.0' : '127.0.0.1')) {
    throw new Error('HOST должен быть 127.0.0.1 локально или 0.0.0.0 в облаке.');
  }

  const portSetting = env.PORT ?? '3000';
  const port = Number(portSetting);
  if (!/^\d+$/.test(portSetting) || !Number.isInteger(port) || port > 65535) {
    throw new Error('PORT должен быть целым числом от 0 до 65535.');
  }

  let publicOrigin = null;
  if (cloud) {
    if (!demoMode) throw new Error('Облачный запуск разрешён только с DEMO_MODE=true.');
    const configured = env.PUBLIC_ORIGIN ?? env.RENDER_EXTERNAL_URL;
    let url;
    try {
      url = new URL(configured);
    } catch {
      throw new Error('Задайте корректный HTTPS-адрес PUBLIC_ORIGIN или RENDER_EXTERNAL_URL.');
    }
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password
        || url.pathname !== '/' || url.search || url.hash
        || (configured !== url.origin && configured !== url.origin + '/')) {
      throw new Error('PUBLIC_ORIGIN или RENDER_EXTERNAL_URL должен быть каноническим HTTPS origin без пути.');
    }
    publicOrigin = url.origin;
  }

  if (demoMode && env.DATA_DIR !== undefined) {
    throw new Error('В деморежиме DATA_DIR запрещён: используется отдельная SQLite в памяти.');
  }
  if (env.DEMO_ADMIN_PASSWORD !== undefined
      && (!demoMode || !validDemoPassword(env.DEMO_ADMIN_PASSWORD))) {
    throw new Error('DEMO_ADMIN_PASSWORD разрешён только в деморежиме и должен иметь формат Demo! и 32 строчных hex-символа.');
  }
  let databaseUrl;
  if (env.DATABASE_URL !== undefined) {
    if (!demoMode) throw new Error('DATABASE_URL разрешена только в деморежиме.');
    let url;
    try {
      url = new URL(env.DATABASE_URL);
    } catch {
      throw new Error('Некорректная переменная DATABASE_URL.');
    }
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname
        || !url.username || url.pathname.length < 2 || url.hash) {
      throw new Error('DATABASE_URL должна указывать на выделенную PostgreSQL для демонстрации.');
    }
    if ([...url.searchParams.keys()].some(key => !['sslmode', 'channel_binding'].includes(key))) {
      throw new Error('DATABASE_URL содержит неподдерживаемые параметры подключения.');
    }
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (!local || env.RENDER === 'true') {
      // Do not allow compatibility options to downgrade certificate verification.
      url.searchParams.set('sslmode', 'verify-full');
    }
    databaseUrl = url.href;
  }
  return {
    host, port, demoMode, publicOrigin, secureCookies: cloud, databaseUrl,
    demoAdminPassword: env.DEMO_ADMIN_PASSWORD
  };
}

export function requestAddress(config, actualPort) {
  const address = new URL(config.publicOrigin ?? `http://${config.host}:${actualPort}`);
  return { host: address.host, origin: address.origin };
}

export function validRequestHost(headersDistinct, config, actualPort) {
  const hosts = headersDistinct.host;
  return hosts?.length === 1 && (
    hosts[0] === requestAddress(config, actualPort).host
    // A client may include an explicit default HTTP port. Still loopback only.
    || (!config.publicOrigin && actualPort === 80 && hosts[0] === `${config.host}:80`)
  );
}

export function validMutationOrigin(headersDistinct, config, actualPort) {
  const origins = headersDistinct.origin;
  const markers = headersDistinct['x-requested-with'];
  return origins?.length === 1 && origins[0] === requestAddress(config, actualPort).origin
    && markers?.length === 1 && markers[0] === 'local-cabinet';
}
