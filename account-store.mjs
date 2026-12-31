import { randomBytes, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { adminSchema, openAdministration } from './admin-store.mjs';
import { ConsultationError, consultationSchema, openConsultations } from './consultation-store.mjs';
import { makePasswordKey, matchesPassword, sessionAgeSeconds, sessionDigest } from './credentials.mjs';

export { sessionAgeSeconds } from './credentials.mjs';

export function isAccountLogin(login) {
  return typeof login === 'string' && /^[a-z0-9_-]{3,32}$/.test(login);
}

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

const rolesWithProfile = ['psychologist', 'supervisor'];
const roleProfileFields = {
  psychologist: ['requests', 'additionalTraining', 'consultationPrice'],
  supervisor: ['supervisionTraining', 'individualPrice', 'groupPrice']
};
const commonProfileFields = ['displayName', 'education', 'experience', 'methods'];

function privateProfile(row, role) {
  if (!row || row.displayName === null) return null;
  const fields = [...commonProfileFields, ...(roleProfileFields[role] ?? [])];
  return Object.fromEntries(fields.filter((field) => row[field] !== null).map((field) => [field, row[field]]));
}

function completeProfile(role, profile, educationUploaded) {
  if (!profile || !commonProfileFields.every((field) => profile[field])) return false;
  if (role === 'psychologist') return Boolean(educationUploaded && profile.requests && profile.consultationPrice);
  return role === 'supervisor' && Boolean(profile.supervisionTraining && profile.individualPrice && profile.groupPrice);
}

export function openAccountStore(root, directory, { existingOnly = false, ephemeral = false } = {}) {
  if (ephemeral && (directory !== undefined || existingOnly)) {
    throw new Error('Демонстрационная база в памяти несовместима с DATA_DIR и existingOnly.');
  }
  const database = new DatabaseSync(ephemeral ? ':memory:' : databasePath(root, directory, existingOnly));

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

  const insertAccount = database.prepare(`
    INSERT INTO accounts (login, role, salt, password_key) VALUES (?, ?, ?, ?)
    ON CONFLICT(login) DO NOTHING RETURNING id, login, role
  `);
  const findAccount = database.prepare('SELECT * FROM accounts WHERE login = ?');
  const findSession = database.prepare(`
    SELECT a.id, a.login, a.role FROM sessions AS s
    JOIN accounts AS a ON a.id = s.account_id
    WHERE s.token_digest = ? AND s.expires_at > ?
  `);
  const deleteSession = database.prepare('DELETE FROM sessions WHERE token_digest = ?');
  const deleteExpiredSessions = database.prepare('DELETE FROM sessions WHERE expires_at <= ?');
  const insertSession = database.prepare(`
    INSERT INTO sessions (token_digest, account_id, expires_at) VALUES (?, ?, ?)
  `);
  const findCabinetProfile = database.prepare(`
    SELECT p.display_name AS displayName, p.education, p.experience, p.methods,
      c.requests, c.additional_training AS additionalTraining, c.consultation_price AS consultationPrice,
      c.supervision_training AS supervisionTraining, c.individual_price AS individualPrice, c.group_price AS groupPrice,
      c.published, m.status AS moderationStatus,
      (SELECT length(pdf) FROM education_documents AS d WHERE d.account_id = a.id) AS pdfBytes
    FROM accounts AS a
    LEFT JOIN profiles AS p ON p.account_id = a.id
    LEFT JOIN catalog_profiles AS c ON c.account_id = a.id
    LEFT JOIN profile_moderation AS m ON m.account_id = a.id
    WHERE a.id = ?
  `);
  const upsertProfile = database.prepare(`
    INSERT INTO profiles (account_id, display_name, education, experience, methods)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(account_id) DO UPDATE SET
      display_name = excluded.display_name, education = excluded.education,
      experience = excluded.experience, methods = excluded.methods
  `);
  const upsertEducation = database.prepare(`
    INSERT INTO education_documents (account_id, pdf) VALUES (?, ?)
    ON CONFLICT(account_id) DO UPDATE SET pdf = excluded.pdf
  `);
  const upsertCatalogProfile = database.prepare(`
    INSERT INTO catalog_profiles (account_id, public_id, requests, additional_training,
      consultation_price, supervision_training, individual_price, group_price)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(account_id) DO UPDATE SET
      requests = excluded.requests, additional_training = excluded.additional_training,
      consultation_price = excluded.consultation_price, supervision_training = excluded.supervision_training,
      individual_price = excluded.individual_price, group_price = excluded.group_price, published = 0
  `);
  const findOperatorAccount = database.prepare('SELECT id, login, role FROM accounts WHERE login = ?');
  const specialistAccounts = database.prepare(`
    SELECT id, login, role FROM accounts WHERE role IN ('psychologist', 'supervisor') ORDER BY role, login
  `);
  const updatePublication = database.prepare('UPDATE catalog_profiles SET published = ? WHERE account_id = ?');
  const educationDocument = database.prepare('SELECT pdf FROM education_documents WHERE account_id = ?');
  const setModerationStatus = database.prepare(`
    INSERT INTO profile_moderation (account_id, status) VALUES (?, ?)
    ON CONFLICT(account_id) DO UPDATE SET status = excluded.status
  `);
  const clearModerationStatus = database.prepare(`
    DELETE FROM profile_moderation WHERE account_id = ? AND status <> 'blocked'
  `);
  const clearBlock = database.prepare("DELETE FROM profile_moderation WHERE account_id = ? AND status = 'blocked'");
  const addModerationEvent = database.prepare(`
    INSERT INTO moderation_events (account_id, operator_login, action, changed_at) VALUES (?, ?, ?, ?)
  `);
  const readModerationEvents = database.prepare(`
    SELECT operator_login AS operator, action, changed_at AS changedAt
    FROM moderation_events WHERE account_id = ? ORDER BY id DESC
  `);

  const catalogQueries = {
    psychologist: prepareCatalog('psychologist', 'c.consultation_price AS consultationPrice',
      "c.requests, COALESCE(c.additional_training, '') AS additionalTraining"),
    supervisor: prepareCatalog('supervisor', 'c.individual_price AS individualPrice, c.group_price AS groupPrice',
      'c.supervision_training AS supervisionTraining')
  };

  function prepareCatalog(role, prices, details) {
    const card = `c.public_id AS publicId, p.display_name AS displayName, p.methods, ${prices}`;
    const source = `
      FROM catalog_profiles AS c
      JOIN profiles AS p ON p.account_id = c.account_id
      JOIN accounts AS a ON a.id = c.account_id
      WHERE c.published = 1 AND a.role = '${role}'
    `;
    return {
      list: database.prepare(`SELECT ${card} ${source} ORDER BY p.display_name, c.public_id`),
      detail: database.prepare(`SELECT ${card}, p.education, p.experience, ${details} ${source} AND c.public_id = ?`)
    };
  }

  function view(account) {
    if (!account) return { user: null };
    const { id, login, role } = account;
    const row = findCabinetProfile.get(id);
    const profile = privateProfile(row, role);
    const educationUploaded = role === 'psychologist' && Boolean(row?.pdfBytes);
    let status = 'draft';
    if (role === 'client') {
      status = 'client';
    } else if (row.moderationStatus) {
      status = row.moderationStatus;
    } else if (completeProfile(role, profile, educationUploaded)) {
      status = row.published ? 'published' : 'awaiting_review';
    }
    return { user: { login, role }, profile, educationUploaded, status };
  }

  function requireSpecialist(login) {
    const account = findOperatorAccount.get(login);
    if (!account || !rolesWithProfile.includes(account.role)) {
      throw new ConsultationError(404, 'Аккаунт специалиста не найден.');
    }
    return account;
  }

  function applyModeration(account, action, operator = null) {
    const current = view(account);
    switch (action) {
      case 'approve':
        if (current.status === 'blocked') throw new ConsultationError(409, 'Сначала разблокируйте анкету.');
        if (!completeProfile(account.role, current.profile, current.educationUploaded)) {
          throw new ConsultationError(409, 'Анкета не готова к публикации. Заполните её и приложите PDF для психолога.');
        }
        clearModerationStatus.run(account.id);
        break;
      case 'unblock':
        if (current.status !== 'blocked') throw new ConsultationError(409, 'Анкета уже разблокирована.');
        clearBlock.run(account.id);
        break;
      case 'block':
        setModerationStatus.run(account.id, 'blocked');
        break;
      case 'reject':
      case 'remove':
        if (current.status === 'blocked') throw new ConsultationError(409, 'Сначала разблокируйте анкету.');
        setModerationStatus.run(account.id, action === 'reject' ? 'rejected' : 'removed');
        break;
    }
    updatePublication.run(Number(action === 'approve'), account.id);
    addModerationEvent.run(account.id, operator, action, Date.now());
  }

  function removeSession(token) {
    if (token) deleteSession.run(sessionDigest(token));
  }

  function startSession(account, previousToken) {
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    deleteExpiredSessions.run(now);
    removeSession(previousToken);
    insertSession.run(sessionDigest(token), account.id, now + sessionAgeSeconds * 1000);
    return { account, token };
  }

  return {
    async register(login, password, role, previousToken) {
      const { salt, key } = await makePasswordKey(password);
      return transaction(() => {
        const account = insertAccount.get(login, role, salt, key);
        return account && startSession(account, previousToken);
      });
    },

    async authenticate(login, password, previousToken) {
      const row = findAccount.get(login);
      if (!await matchesPassword(password, row)) return undefined;
      const { id, role } = row;
      return transaction(() => startSession({ id, login, role }, previousToken));
    },

    findSession(token) {
      return token && findSession.get(sessionDigest(token), Date.now());
    },

    consultations: openConsultations(database, transaction),
    administration: openAdministration(database, transaction),

    removeSession,

    view,

    saveProfile(account, changes, operator) {
      return transaction(() => {
        const current = view(account);
        const changed = Object.entries(changes).some(([field, value]) => (current.profile?.[field] ?? null) !== value);
        if (!changed) return current;

        const profile = { ...current.profile, ...changes };
        upsertProfile.run(account.id, profile.displayName, profile.education, profile.experience, profile.methods);
        upsertCatalogProfile.run(account.id, randomUUID(), profile.requests ?? null,
          profile.additionalTraining ?? null, profile.consultationPrice ?? null, profile.supervisionTraining ?? null,
          profile.individualPrice ?? null, profile.groupPrice ?? null);
        clearModerationStatus.run(account.id);
        if (operator) addModerationEvent.run(account.id, operator, 'edit', Date.now());
        return view(account);
      });
    },

    saveEducation(account, pdf) {
      return transaction(() => {
        upsertEducation.run(account.id, pdf);
        updatePublication.run(0, account.id);
        clearModerationStatus.run(account.id);
        return view(account);
      });
    },

    listCatalog(role) {
      return catalogQueries[role].list.all();
    },

    findCatalogProfile(role, publicId) {
      return catalogQueries[role].detail.get(publicId);
    },

    setPublication(login, publish) {
      return transaction(() => {
        const account = requireSpecialist(login);
        if (publish) {
          applyModeration(account, 'approve');
        } else {
          updatePublication.run(0, account.id);
          addModerationEvent.run(account.id, null, 'unpublish', Date.now());
        }
      });
    },

    specialists() {
      return specialistAccounts.all().map(account => {
        const { user, profile, status, educationUploaded } = view(account);
        return { ...user, displayName: profile?.displayName ?? null, status, educationUploaded };
      });
    },

    requireSpecialist,

    specialistDetails(account) {
      const row = findCabinetProfile.get(account.id);
      const educationDocument = account.role === 'psychologist' && row.pdfBytes
        ? { sizeBytes: row.pdfBytes } : null;
      const history = readModerationEvents.all(account.id).map(event => ({
        ...event, changedAt: new Date(event.changedAt).toISOString()
      }));
      return { ...view(account), educationDocument, history };
    },

    specialistPdf(account) {
      if (account.role !== 'psychologist') return undefined;
      return educationDocument.get(account.id)?.pdf;
    },

    moderateProfile(account, action, operator) {
      return transaction(() => {
        applyModeration(account, action, operator);
        return view(account);
      });
    },

    close() {
      database.close();
    }
  };
}
