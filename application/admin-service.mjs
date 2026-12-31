export class AdminService {
  #repository;
  #transaction;
  #credentials;
  #clock;
  #newToken;

  constructor({ repository, transaction, credentials, clock, newToken }) {
    this.#repository = repository;
    this.#transaction = transaction;
    this.#credentials = credentials;
    this.#clock = clock;
    this.#newToken = newToken;
  }

  removeSession(token) {
    if (token) this.#repository.deleteSession(this.#credentials.sessionDigest(token));
  }

  async createAccount(login, password) {
    const { salt, key } = await this.#credentials.makePasswordKey(password);
    return Boolean(this.#repository.insertAdmin(login, salt, key).changes);
  }

  async authenticate(login, password, previousToken) {
    const account = this.#repository.findAdmin(login);
    if (!await this.#credentials.matchesPassword(password, account)) return undefined;
    return this.#transaction(() => {
      const token = this.#newToken();
      const now = this.#clock();
      this.#repository.deleteExpiredSessions(now);
      this.removeSession(previousToken);
      this.#repository.insertSession(this.#credentials.sessionDigest(token), account.id, now + this.#credentials.sessionAgeSeconds * 1000);
      return token;
    });
  }

  findSession(token) {
    if (!token) return null;
    const session = this.#repository.findAdminSession(this.#credentials.sessionDigest(token), this.#clock());
    return session ? { login: session.login, role: 'administrator' } : null;
  }

  users() {
    return this.#repository.listUsers();
  }
}
