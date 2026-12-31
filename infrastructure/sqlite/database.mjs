import { lstatSync, mkdirSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { consultationSchema } from './consultation-repository.mjs';

export const adminSchema = `
  CREATE TABLE IF NOT EXISTS administrators (
    id INTEGER PRIMARY KEY,
    login TEXT NOT NULL UNIQUE,
    salt BLOB NOT NULL,
    password_key BLOB NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS admin_sessions (
    token_digest BLOB PRIMARY KEY NOT NULL,
    admin_id INTEGER NOT NULL REFERENCES administrators(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS admin_sessions_expiry ON admin_sessions(expires_at);

  CREATE TABLE IF NOT EXISTS profile_moderation (
    account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('blocked', 'rejected', 'removed'))
  ) STRICT;
  CREATE TRIGGER IF NOT EXISTS blocked_profile_cannot_publish
    BEFORE UPDATE OF published ON catalog_profiles
    WHEN NEW.published = 1 AND EXISTS (
      SELECT 1 FROM profile_moderation WHERE account_id = NEW.account_id AND status = 'blocked'
    )
    BEGIN SELECT RAISE(ABORT, 'Blocked profile cannot be published'); END;

  CREATE TABLE IF NOT EXISTS moderation_events (
    id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    operator_login TEXT,
    action TEXT NOT NULL,
    changed_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS moderation_events_account ON moderation_events(account_id);

  CREATE TABLE IF NOT EXISTS intervision_meetings (
    id TEXT PRIMARY KEY NOT NULL,
    topic TEXT NOT NULL CHECK (length(topic) BETWEEN 1 AND 160),
    starts_at INTEGER NOT NULL,
    capacity INTEGER NOT NULL CHECK (capacity BETWEEN 1 AND 1000),
    free_seats INTEGER NOT NULL CHECK (free_seats BETWEEN 0 AND capacity),
    price_rub INTEGER NOT NULL CHECK (price_rub BETWEEN 0 AND 1000000),
    visible INTEGER NOT NULL DEFAULT 0 CHECK (visible IN (0, 1))
  ) STRICT;
`;

function readItem(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

function databasePath(root, configuredDirectory, existingOnly) {
  const directory = resolve(root, configuredDirectory || '.local-data');
  const inside = relative(root, directory);
  if (!inside || isAbsolute(inside) || inside.split(sep)[0] === '..') {
    throw new Error('DATA_DIR должен указывать на подпапку проекта.');
  }

  let current = root;
  for (const component of inside.split(sep)) {
    current = join(current, component);
    let item = readItem(current);
    if (!item) {
      if (existingOnly) throw new Error('В DATA_DIR нет базы аккаунтов.');
      try {
        mkdirSync(current, { mode: 0o700 });
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
      item = lstatSync(current);
    }
    if (!item.isDirectory() || item.isSymbolicLink()) {
      throw new Error('DATA_DIR должен состоять из обычных папок.');
    }
  }

  const file = join(directory, 'accounts.sqlite');
  for (const path of [file, file + '-journal', file + '-wal', file + '-shm']) {
    const item = readItem(path);
    if (path === file && existingOnly && !item) throw new Error('В DATA_DIR нет базы аккаунтов.');
    if (item && (!item.isFile() || item.isSymbolicLink() || item.nlink !== 1)) {
      throw new Error('Файлы SQLite должны быть обычными локальными файлами.');
    }
  }
  return file;
}

export function openDatabase(root, directory, { existingOnly = false } = {}) {
  const database = new DatabaseSync(databasePath(root, directory, existingOnly));

  function transaction(operation) {
    database.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      database.exec('COMMIT');
      return result;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  try {
    database.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
    transaction(() => database.exec(`

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY,
      login TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL CHECK (role IN ('client', 'psychologist', 'supervisor')),
      salt BLOB NOT NULL,
      password_key BLOB NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS sessions (
      token_digest BLOB PRIMARY KEY NOT NULL,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS profiles (
      account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      display_name TEXT NOT NULL,
      education TEXT NOT NULL,
      experience TEXT NOT NULL,
      methods TEXT NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS education_documents (
      account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      pdf BLOB NOT NULL CHECK (length(pdf) BETWEEN 1 AND 2097152)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS catalog_profiles (
      account_id INTEGER PRIMARY KEY REFERENCES profiles(account_id) ON DELETE CASCADE,
      public_id TEXT NOT NULL UNIQUE,
      published INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0, 1)),
      requests TEXT,
      additional_training TEXT,
      consultation_price INTEGER CHECK (consultation_price BETWEEN 1 AND 1000000),
      supervision_training TEXT,
      individual_price INTEGER CHECK (individual_price BETWEEN 1 AND 1000000),
      group_price INTEGER CHECK (group_price BETWEEN 1 AND 1000000)
    ) STRICT;
    ${consultationSchema}
    ${adminSchema}
    `));
  } catch (error) {
    database.close();
    throw error;
  }

  return { database, transaction };
}
