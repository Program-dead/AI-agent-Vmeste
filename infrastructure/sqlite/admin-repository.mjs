export class SqliteAdminRepository {
  #queries;
  constructor(database) {
    const insertAdmin = database.prepare(`
      INSERT INTO administrators (login, salt, password_key) VALUES (?, ?, ?)
      ON CONFLICT(login) DO NOTHING
    `);
    const findAdmin = database.prepare('SELECT id, login, salt, password_key FROM administrators WHERE login = ?');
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

    this.#queries = { insertAdmin, findAdmin, findAdminSession, deleteExpiredSessions, deleteSession, insertSession, listUsers };
  }

  insertAdmin(login, salt, key) {
    return this.#queries.insertAdmin.run(login, salt, key);
  }

  findAdmin(login) {
    return this.#queries.findAdmin.get(login);
  }

  findAdminSession(digest, now) {
    return this.#queries.findAdminSession.get(digest, now);
  }

  deleteExpiredSessions(now) {
    return this.#queries.deleteExpiredSessions.run(now);
  }

  deleteSession(digest) {
    return this.#queries.deleteSession.run(digest);
  }

  insertSession(digest, id, expiresAt) {
    return this.#queries.insertSession.run(digest, id, expiresAt);
  }

  listUsers() {
    return this.#queries.listUsers.all();
  }
}
