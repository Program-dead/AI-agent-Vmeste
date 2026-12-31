import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseSync } from 'node:sqlite';

export function openSqlite(file) {
  const database = new DatabaseSync(file);
  const transactionContext = new AsyncLocalStorage();
  let pending = Promise.resolve();
  const exclusive = operation => {
    const result = pending.then(operation);
    pending = result.catch(() => {});
    return result;
  };
  const access = operation => transactionContext.getStore() ? operation() : exclusive(operation);
  database.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  return {
    prepare(sql) {
      const statement = database.prepare(sql);
      return {
        get: (...parameters) => access(() => statement.get(...parameters)),
        all: (...parameters) => access(() => statement.all(...parameters)),
        run: (...parameters) => access(() => statement.run(...parameters)),
      };
    },
    exec: sql => access(() => database.exec(sql)),
    transaction: operation => exclusive(async () => {
      database.exec('BEGIN IMMEDIATE');
      try {
        const result = await transactionContext.run(true, operation);
        database.exec('COMMIT');
        return result;
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    }),
    close: () => exclusive(() => database.close()),
  };
}

// Only static statements owned by this application are passed to prepare.
// The SQLite ? markers are never used inside quoted literals in these statements.
function postgresStatement(sql) {
  let index = 0;
  return sql
    .replace(/\?/g, () => '$' + ++index)
    .replace(/\bAS\s+([a-z]+[A-Z]\w*)\b/g, 'AS "$1"')
    .replace(/\bmax\((\$\d+),\s*([\w.]+)\)/g, 'GREATEST($1, $2)');
}

export async function openPostgres(connectionString, migrate) {
  const { default: pg } = await import('pg');
  const context = new AsyncLocalStorage();
  let pool;
  try {
    pool = new pg.Pool({
      connectionString,
      application_name: 'davai-vmeste-demo',
      max: 4,
      connectionTimeoutMillis: 10000,
      types: {
        getTypeParser(type, format) {
          if (type !== 20 || format === 'binary') return pg.types.getTypeParser(type, format);
          return value => {
            const number = Number(value);
            if (!Number.isSafeInteger(number)) throw new RangeError('Число PostgreSQL вне безопасного диапазона.');
            return number;
          };
        },
      },
    });
    pool.on('error', () => console.error('Фоновое соединение PostgreSQL закрыто с ошибкой.'));
    const query = (sql, params) => (context.getStore() ?? pool).query(sql, params);
    const transaction = async operation => {
      const client = await pool.connect();
      let broken = false;
      try {
        await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
        // The small demo has the same single-writer semantics as BEGIN IMMEDIATE.
        // PostgreSQL releases this lock automatically at transaction end.
        await client.query('SELECT pg_advisory_xact_lock(601833174, 1)');
        const result = await context.run(client, operation);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { broken = true; }
        throw error;
      } finally {
        client.release(broken);
      }
    };
    await transaction(() => migrate(query));
    return {
      prepare(sql) {
        const statement = postgresStatement(sql);
        return {
          get: async (...params) => (await query(statement, params)).rows[0],
          all: async (...params) => (await query(statement, params)).rows,
          run: async (...params) => ({ changes: (await query(statement, params)).rowCount }),
        };
      },
      transaction,
      close: () => pool.end(),
    };
  } catch {
    await pool?.end();
    // Driver errors can contain the connection string or its component parts.
    throw new Error('Не удалось подключиться к PostgreSQL или применить миграции. Проверьте конфигурацию базы.');
  }
}
