export class SqliteAccountRepository {
  #queries;
  constructor(database) {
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

    this.#queries = { insertAccount, findAccount, findSession, deleteSession, deleteExpiredSessions, insertSession };
  }

  insertAccount(login, role, salt, key) {
    return this.#queries.insertAccount.get(login, role, salt, key);
  }

  findAccount(login) {
    return this.#queries.findAccount.get(login);
  }

  findSession(digest, now) {
    return this.#queries.findSession.get(digest, now);
  }

  deleteSession(digest) {
    return this.#queries.deleteSession.run(digest);
  }

  deleteExpiredSessions(now) {
    return this.#queries.deleteExpiredSessions.run(now);
  }

  insertSession(digest, id, expiresAt) {
    return this.#queries.insertSession.run(digest, id, expiresAt);
  }
}
