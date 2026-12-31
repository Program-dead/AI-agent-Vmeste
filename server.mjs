import { fileURLToPath } from 'node:url';
import { openAccountStore, sessionAgeSeconds } from './account-store.mjs';
import { startHttpServer } from './interfaces/http/server.mjs';

const host = '127.0.0.1';
const portSetting = process.env.PORT ?? '3000';
const port = Number(portSetting);
if (!/^\d+$/.test(portSetting) || !Number.isInteger(port) || port > 65535) {
  throw new Error('PORT должен быть целым числом от 0 до 65535.');
}

const rootUrl = new URL('.', import.meta.url);
const store = openAccountStore(fileURLToPath(rootUrl), process.env.DATA_DIR);
startHttpServer({ store, rootUrl, host, port, sessionAgeSeconds });
