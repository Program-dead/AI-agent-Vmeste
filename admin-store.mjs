import { randomBytes, randomUUID } from 'node:crypto';
import { makePasswordKey, matchesPassword, sessionAgeSeconds, sessionDigest } from './credentials.mjs';
import { ConsultationError } from './consultation-store.mjs';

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

function exposeMeeting({ startsAt, visible, ...fields }) {
  const meeting = { ...fields, startsAt: new Date(startsAt).toISOString() };
  if (visible !== undefined) meeting.visible = Boolean(visible);
  return meeting;
}

export function openAdministration(database, transaction) {
  const insertAdmin = database.prepare(`
    INSERT INTO administrators (login, salt, password_key) VALUES (?, ?, ?)
    ON CONFLICT(login) DO NOTHING
  `);
  const findAdmin = database.prepare('SELECT id, login, salt, password_key FROM administrators WHERE login = ?');
  const updateAdminPassword = database.prepare('UPDATE administrators SET salt = ?, password_key = ? WHERE id = ?');
  const deleteAdminSessions = database.prepare('DELETE FROM admin_sessions WHERE admin_id = ?');
  const deleteAllAdminSessions = database.prepare('DELETE FROM admin_sessions');
  const findAdminSession = database.prepare(`
    SELECT a.login FROM admin_sessions AS s JOIN administrators AS a ON a.id = s.admin_id
    WHERE s.token_digest = ? AND s.expires_at > ?
  `);
  const deleteExpiredSessions = database.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?');
  const deleteSession = database.prepare('DELETE FROM admin_sessions WHERE token_digest = ?');
  const insertSession = database.prepare('INSERT INTO admin_sessions VALUES (?, ?, ?)');
  const listUsers = database.prepare(`
    SELECT login, role FROM accounts
    UNION ALL SELECT login, 'administrator' AS role FROM administrators
    ORDER BY login, role
  `);

  const publicMeetingFields = 'id, topic, starts_at AS startsAt, capacity, free_seats AS freeSeats, price_rub AS priceRub';
  const listPublicMeetings = database.prepare(`
    SELECT ${publicMeetingFields} FROM intervision_meetings WHERE visible = 1 ORDER BY starts_at, id
  `);
  const listMeetings = database.prepare(`
    SELECT ${publicMeetingFields}, visible FROM intervision_meetings ORDER BY starts_at, id
  `);
  const insertMeeting = database.prepare(`
    INSERT INTO intervision_meetings (id, topic, starts_at, capacity, free_seats, price_rub)
    VALUES (?, ?, ?, ?, ?, ?) RETURNING ${publicMeetingFields}, visible
  `);
  const updateMeeting = database.prepare(`
    UPDATE intervision_meetings SET topic = ?, starts_at = ?, capacity = ?, free_seats = ?, price_rub = ?
    WHERE id = ? RETURNING ${publicMeetingFields}, visible
  `);
  const setMeetingVisibility = database.prepare(`
    UPDATE intervision_meetings SET visible = ? WHERE id = ? RETURNING ${publicMeetingFields}, visible
  `);

  async function removeSession(token) {
    if (token) await deleteSession.run(sessionDigest(token));
  }

  return {
    async createAccount(login, password) {
      const { salt, key } = await makePasswordKey(password);
      return Boolean((await insertAdmin.run(login, salt, key)).changes);
    },

    async ensureDemoAccount(login, password) {
      return transaction(async () => {
        const existing = await findAdmin.get(login);
        if (existing && await matchesPassword(password, existing)) return;
        const { salt, key } = await makePasswordKey(password);
        if (!existing) {
          await insertAdmin.run(login, salt, key);
          return;
        }
        await updateAdminPassword.run(salt, key, existing.id);
        await deleteAdminSessions.run(existing.id);
      });
    },

    async disableDemoAccount() {
      return transaction(async () => {
        await deleteAllAdminSessions.run();
      });
    },

    async authenticate(login, password, previousToken) {
      const account = await findAdmin.get(login);
      if (!await matchesPassword(password, account)) return undefined;
      return transaction(async () => {
        const current = await findAdmin.get(login);
        if (!current || current.id !== account.id ||
            !Buffer.from(current.password_key).equals(Buffer.from(account.password_key))) return undefined;
        const token = randomBytes(32).toString('base64url');
        const now = Date.now();
        await deleteExpiredSessions.run(now);
        await removeSession(previousToken);
        await insertSession.run(sessionDigest(token), account.id, now + sessionAgeSeconds * 1000);
        return token;
      });
    },

    async findSession(token) {
      if (!token) return null;
      const session = await findAdminSession.get(sessionDigest(token), Date.now());
      return session ? { login: session.login, role: 'administrator' } : null;
    },

    removeSession,

    async users() {
      return listUsers.all();
    },

    async publicMeetings() {
      return (await listPublicMeetings.all()).map(exposeMeeting);
    },

    async meetings() {
      return (await listMeetings.all()).map(exposeMeeting);
    },

    async saveMeeting(id, { topic, startsAt, capacity, freeSeats, priceRub }) {
      const values = [topic, startsAt, capacity, freeSeats, priceRub];
      const row = id ? (await updateMeeting.get(...values, id)) : (await insertMeeting.get(randomUUID(), ...values));
      if (!row) throw new ConsultationError(404, 'Встреча не найдена.');
      return exposeMeeting(row);
    },

    async setMeetingVisibility(id, visible) {
      const row = await setMeetingVisibility.get(Number(visible), id);
      if (!row) throw new ConsultationError(404, 'Встреча не найдена.');
      return exposeMeeting(row);
    }
  };
}
