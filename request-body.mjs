export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// A small overrun can be drained without storing it, avoiding a TCP reset
// when the client is still writing. Large or stalled uploads are rejected early.
const discardMargin = 64 * 1024;
const discardTimeout = 2_000;

function discardBody(request, remaining) {
  if (request.readableEnded || request.destroyed) return Promise.resolve();
  return new Promise(resolve => {
    let timer;
    function finish() {
      clearTimeout(timer);
      request.off('data', onData);
      request.off('end', finish);
      request.off('aborted', finish);
      request.off('error', finish);
      request.off('close', finish);
      request.pause();
      resolve();
    }
    function onData(chunk) {
      remaining -= chunk.length;
      if (remaining < 0) finish();
    }
    timer = setTimeout(finish, discardTimeout);
    request.once('end', finish);
    request.once('aborted', finish);
    request.once('error', finish);
    request.once('close', finish);
    request.on('data', onData);
    request.resume();
  });
}

function oversized() {
  return new HttpError(413, 'Превышен допустимый размер данных.');
}

export async function readBody(request, contentType, limit) {
  const providedType = request.headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (providedType !== contentType) throw new HttpError(415, 'Неподдерживаемый тип данных.');
  const declared = Number(request.headers['content-length']);
  if (declared > limit) {
    if (declared <= limit + discardMargin) await discardBody(request, declared);
    throw oversized();
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) break;
    chunks.push(chunk);
  }
  if (size > limit) {
    // The iterator has stopped; release accepted chunks before draining the rest.
    chunks.length = 0;
    if (size <= limit + discardMargin) await discardBody(request, limit + discardMargin - size);
    throw oversized();
  }
  return Buffer.concat(chunks, size);
}
