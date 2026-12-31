export class AccountService {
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

  #startSession(account, previousToken) {
    const token = this.#newToken();
    const now = this.#clock();
    this.#repository.deleteExpiredSessions(now);
    this.removeSession(previousToken);
    this.#repository.insertSession(this.#credentials.sessionDigest(token), account.id, now + this.#credentials.sessionAgeSeconds * 1000);
    return { account, token };
  }

  async register(login, password, role, previousToken) {
    const { salt, key } = await this.#credentials.makePasswordKey(password);
    return this.#transaction(() => {
      const account = this.#repository.insertAccount(login, role, salt, key);
      return account && this.#startSession(account, previousToken);
    });
  }

  async authenticate(login, password, previousToken) {
    const row = this.#repository.findAccount(login);
    if (!await this.#credentials.matchesPassword(password, row)) return undefined;
    const { id, role } = row;
    return this.#transaction(() => this.#startSession({ id, login, role }, previousToken));
  }

  findSession(token) {
    return token && this.#repository.findSession(this.#credentials.sessionDigest(token), this.#clock());
  }
}
