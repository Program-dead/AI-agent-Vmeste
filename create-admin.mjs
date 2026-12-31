import { stdin, stdout } from 'node:process';
import { createInterface, emitKeypressEvents } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { isAccountLogin, openAccountStore } from './account-store.mjs';

function readLogin() {
  const terminal = createInterface({ input: stdin, output: stdout });
  return new Promise((resolve, reject) => {
    terminal.once('close', () => reject(new Error('Создание администратора отменено.')));
    terminal.question('Логин администратора: ', login => {
      resolve(login.trim());
      terminal.close();
    });
  });
}

function readHidden(prompt) {
  return new Promise((resolve, reject) => {
    const raw = stdin.isRaw;
    const characters = [];
    function finish(cancelled) {
      stdin.off('keypress', onKey);
      stdin.pause();
      stdin.setRawMode(raw);
      stdout.write('\n');
      if (cancelled) reject(new Error('Создание администратора отменено.'));
      else resolve(characters.join(''));
    }
    function onKey(input, key) {
      if (key.ctrl && (key.name === 'c' || key.name === 'd')) finish(true);
      else if (key.name === 'return' || key.name === 'enter') finish(false);
      else if (key.name === 'backspace') characters.pop();
      else if (key.ctrl && key.name === 'u') characters.length = 0;
      else if (!key.ctrl && !key.meta && input && !/[\u0000-\u001f\u007f]/u.test(input)) {
        characters.push(...input);
      }
    }

    stdin.setRawMode(true);
    emitKeypressEvents(stdin);
    stdin.on('keypress', onKey);
    stdout.write(prompt);
    stdin.resume();
  });
}

function validPassword(password, login) {
  const kinds = [/\p{Lu}/u, /\p{Ll}/u, /\p{N}/u, /[^\p{L}\p{N}\s]/u];
  return password.length >= 16 && password.length <= 128 && password.isWellFormed()
    && new Set(password).size >= 8 && kinds.filter(kind => kind.test(password)).length >= 3
    && !password.toLowerCase().includes(login);
}

let store;
try {
  if (process.argv.length !== 2 || !stdin.isTTY || !stdout.isTTY) {
    throw new Error('Выполните node .\\create-admin.mjs без аргументов в интерактивном PowerShell.');
  }
  const login = await readLogin();
  if (!isAccountLogin(login)) {
    throw new Error('Логин должен содержать от 3 до 32 строчных латинских букв, цифр, дефисов или подчёркиваний.');
  }
  const password = await readHidden('Пароль администратора (ввод скрыт): ');
  if (!validPassword(password, login)) {
    throw new Error('Пароль должен содержать 16–128 символов, минимум 8 разных символов и 3 вида из четырёх: заглавные, строчные, цифры и спецсимволы. Исключите логин из пароля.');
  }
  const confirmation = await readHidden('Повторите пароль (ввод скрыт): ');
  if (password !== confirmation) throw new Error('Пароли различаются.');
  const root = fileURLToPath(new URL('.', import.meta.url));
  store = await openAccountStore(root, process.env.DATA_DIR);
  if (!await store.administration.createAccount(login, password)) throw new Error('Этот логин администратора уже занят.');
  console.log('Локальный аккаунт администратора создан. Откройте /admin на локальном сервере.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await store?.close();
}
