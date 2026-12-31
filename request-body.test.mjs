import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { readBody } from './request-body.mjs';

const pdfLimit = 2 * 1024 * 1024;
const contentType = 'application/pdf';

function request(length) {
  const stream = new PassThrough();
  stream.headers = { 'content-type': contentType };
  if (length !== undefined) stream.headers['content-length'] = String(length);
  return stream;
}

for (const length of [pdfLimit + 1, undefined]) {
  test(`Небольшое превышение PDF: ${length === undefined ? 'chunked' : 'Content-Length'}, 413 после окончания передачи`, async () => {
    const stream = request(length);
    let rejected = false;
    const pending = readBody(stream, contentType, pdfLimit).catch(error => {
      rejected = true;
      return error;
    });
    try {
      stream.write(Buffer.alloc(pdfLimit));
      await setImmediate();
      stream.write(Buffer.from([0]));
      await setImmediate();
      // Connection must not be closed while the final bytes are still being sent.
      assert.equal(rejected, false);
    } finally {
      stream.end();
    }
    const error = await pending;
    assert.equal(error.status, 413);
    assert.equal(stream.readableEnded, true);
  });
}

test('Тело ровно допустимого размера принимается без изменений', async () => {
  const stream = request(pdfLimit);
  const body = Buffer.alloc(pdfLimit, 42);
  const pending = readBody(stream, contentType, pdfLimit);
  stream.end(body);
  assert.deepEqual(await pending, body);
});

test('Слишком большое объявленное тело отклоняется без ожидания передачи', async () => {
  const stream = request(pdfLimit + 65 * 1024);
  try {
    await assert.rejects(readBody(stream, contentType, pdfLimit), { status: 413 });
    assert.equal(stream.readableEnded, false);
  } finally { stream.destroy(); }
});

test('Прекращается ожидание зависшей отклонённой загрузки', { timeout: 5000 }, async () => {
  const stream = request(pdfLimit + 1);
  try {
    const pending = readBody(stream, contentType, pdfLimit);
    stream.write(Buffer.alloc(1024));
    await assert.rejects(pending, { status: 413 });
    assert.equal(stream.readableEnded, false);
  } finally { stream.destroy(); }
});

test('Дочитывание chunked-загрузки ограничено объёмом', { timeout: 1000 }, async () => {
  const stream = request();
  const pending = readBody(stream, contentType, pdfLimit);
  try {
    stream.write(Buffer.alloc(pdfLimit + 1));
    await setImmediate();
    stream.write(Buffer.alloc(64 * 1024));
    await assert.rejects(pending, { status: 413 });
    assert.equal(stream.readableEnded, false);
  } finally { stream.destroy(); }
});
