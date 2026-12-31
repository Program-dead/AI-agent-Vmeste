import { randomUUID } from 'node:crypto';
import { ConsultationService } from './application/consultation-service.mjs';
import { SqliteConsultationRepository } from './infrastructure/sqlite/consultation-repository.mjs';

export { ConsultationError } from './application/consultation-error.mjs';
export { consultationSchema } from './infrastructure/sqlite/consultation-repository.mjs';

export function openConsultations(database, transaction) {
  return new ConsultationService({
    repository: new SqliteConsultationRepository(database),
    transaction,
    clock: Date.now,
    newId: randomUUID,
  });
}
