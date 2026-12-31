import { randomBytes, randomUUID } from 'node:crypto';
import { AdminService } from './application/admin-service.mjs';
import { IntervisionService } from './application/intervision-service.mjs';
import * as credentials from './infrastructure/security/credentials.mjs';
import { SqliteAdminRepository } from './infrastructure/sqlite/admin-repository.mjs';
import { SqliteIntervisionRepository } from './infrastructure/sqlite/intervision-repository.mjs';

export { adminSchema } from './infrastructure/sqlite/database.mjs';

export function openAdministration(database, transaction) {
  const administrators = new AdminService({
    repository: new SqliteAdminRepository(database), transaction, credentials,
    clock: Date.now, newToken: () => randomBytes(32).toString('base64url'),
  });
  const intervisions = new IntervisionService({
    repository: new SqliteIntervisionRepository(database), newId: randomUUID,
  });
  return {
    createAccount: administrators.createAccount.bind(administrators),
    authenticate: administrators.authenticate.bind(administrators),
    findSession: administrators.findSession.bind(administrators),
    removeSession: administrators.removeSession.bind(administrators),
    users: administrators.users.bind(administrators),
    publicMeetings: intervisions.publicMeetings.bind(intervisions),
    meetings: intervisions.meetings.bind(intervisions),
    saveMeeting: intervisions.saveMeeting.bind(intervisions),
    setMeetingVisibility: intervisions.setMeetingVisibility.bind(intervisions),
  };
}
