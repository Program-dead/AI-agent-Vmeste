export class SqliteProfileRepository {
  #queries;
  constructor(database) {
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

    this.#queries = { findCabinetProfile, upsertProfile, upsertEducation, upsertCatalogProfile, findOperatorAccount, specialistAccounts, updatePublication, educationDocument, setModerationStatus, clearModerationStatus, clearBlock, addModerationEvent, readModerationEvents, catalogQueries };
  }

  findCabinetProfile(id) {
    return this.#queries.findCabinetProfile.get(id);
  }

  upsertProfile(id, name, education, experience, methods) {
    return this.#queries.upsertProfile.run(id, name, education, experience, methods);
  }

  upsertEducation(id, pdf) {
    return this.#queries.upsertEducation.run(id, pdf);
  }

  upsertCatalogProfile(id, publicId, requests, training, consultationPrice, supervisionTraining, individualPrice, groupPrice) {
    return this.#queries.upsertCatalogProfile.run(id, publicId, requests, training, consultationPrice, supervisionTraining, individualPrice, groupPrice);
  }

  findOperatorAccount(login) {
    return this.#queries.findOperatorAccount.get(login);
  }

  specialistAccounts() {
    return this.#queries.specialistAccounts.all();
  }

  updatePublication(published, id) {
    return this.#queries.updatePublication.run(published, id);
  }

  educationDocument(id) {
    return this.#queries.educationDocument.get(id);
  }

  setModerationStatus(id, status) {
    return this.#queries.setModerationStatus.run(id, status);
  }

  clearModerationStatus(id) {
    return this.#queries.clearModerationStatus.run(id);
  }

  clearBlock(id) {
    return this.#queries.clearBlock.run(id);
  }

  addModerationEvent(id, operator, action, changedAt) {
    return this.#queries.addModerationEvent.run(id, operator, action, changedAt);
  }

  readModerationEvents(id) {
    return this.#queries.readModerationEvents.all(id);
  }

  listCatalog(role) {
    return this.#queries.catalogQueries[role].list.all();
  }

  findCatalogProfile(role, publicId) {
    return this.#queries.catalogQueries[role].detail.get(publicId);
  }
}
