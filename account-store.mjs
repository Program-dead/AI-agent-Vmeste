import { randomBytes, randomUUID } from 'node:crypto';
import { AccountService } from './application/account-service.mjs';
import { ProfileService } from './application/profile-service.mjs';
import { openAdministration } from './admin-store.mjs';
import { openConsultations } from './consultation-store.mjs';
import * as credentials from './infrastructure/security/credentials.mjs';
import { openDatabase } from './infrastructure/sqlite/database.mjs';
import { SqliteAccountRepository } from './infrastructure/sqlite/account-repository.mjs';
import { SqliteProfileRepository } from './infrastructure/sqlite/profile-repository.mjs';

export { isAccountLogin } from './domain/accounts.mjs';
export { sessionAgeSeconds } from './infrastructure/security/credentials.mjs';

export function openAccountStore(root, directory, options) {
  const { database, transaction } = openDatabase(root, directory, options);
  try {
    const accounts = new AccountService({
      repository: new SqliteAccountRepository(database), transaction, credentials,
      clock: Date.now, newToken: () => randomBytes(32).toString('base64url'),
    });
    const repository = new SqliteProfileRepository(database);
    const profiles = new ProfileService({
      repository, transaction, clock: Date.now, newId: randomUUID,
    });
    return {
      register: accounts.register.bind(accounts),
      authenticate: accounts.authenticate.bind(accounts),
      findSession: accounts.findSession.bind(accounts),
      removeSession: accounts.removeSession.bind(accounts),
      view: profiles.view.bind(profiles),
      saveProfile: profiles.saveProfile.bind(profiles),
      saveEducation: profiles.saveEducation.bind(profiles),
      setPublication: profiles.setPublication.bind(profiles),
      specialists: profiles.specialists.bind(profiles),
      requireSpecialist: profiles.requireSpecialist.bind(profiles),
      specialistDetails: profiles.specialistDetails.bind(profiles),
      specialistPdf: profiles.specialistPdf.bind(profiles),
      moderateProfile: profiles.moderateProfile.bind(profiles),
      listCatalog: repository.listCatalog.bind(repository),
      findCatalogProfile: repository.findCatalogProfile.bind(repository),
      consultations: openConsultations(database, transaction),
      administration: openAdministration(database, transaction),
      close: () => database.close(),
    };
  } catch (error) {
    database.close();
    throw error;
  }
}
