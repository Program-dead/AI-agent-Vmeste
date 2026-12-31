import { ApplicationError } from './application-error.mjs';
import { completeProfile, moderationDecision, privateProfile, rolesWithProfile } from '../domain/profiles.mjs';

export class ProfileService {
  #repository;
  #transaction;
  #clock;
  #newId;

  constructor({ repository, transaction, clock, newId }) {
    this.#repository = repository;
    this.#transaction = transaction;
    this.#clock = clock;
    this.#newId = newId;
  }

  view(account) {
    if (!account) return { user: null };
    const { id, login, role } = account;
    const row = this.#repository.findCabinetProfile(id);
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

  requireSpecialist(login) {
    const account = this.#repository.findOperatorAccount(login);
    if (!account || !rolesWithProfile.includes(account.role)) {
      throw new ApplicationError(404, 'Аккаунт специалиста не найден.');
    }
    return account;
  }

  #applyModeration(account, action, operator = null) {
    const current = this.view(account);
    const decision = moderationDecision(account.role, current, action);
    if (decision.error) throw new ApplicationError(409, decision.error);
    if (decision.clearStatus) this.#repository.clearModerationStatus(account.id);
    if (decision.clearBlock) this.#repository.clearBlock(account.id);
    if (decision.status) this.#repository.setModerationStatus(account.id, decision.status);
    this.#repository.updatePublication(Number(action === 'approve'), account.id);
    this.#repository.addModerationEvent(account.id, operator, action, this.#clock());
  }

  saveProfile(account, changes, operator) {
    return this.#transaction(() => {
      const current = this.view(account);
      const changed = Object.entries(changes).some(([field, value]) => (current.profile?.[field] ?? null) !== value);
      if (!changed) return current;

      const profile = { ...current.profile, ...changes };
      this.#repository.upsertProfile(account.id, profile.displayName, profile.education, profile.experience, profile.methods);
      this.#repository.upsertCatalogProfile(account.id, this.#newId(), profile.requests ?? null,
        profile.additionalTraining ?? null, profile.consultationPrice ?? null, profile.supervisionTraining ?? null,
        profile.individualPrice ?? null, profile.groupPrice ?? null);
      this.#repository.clearModerationStatus(account.id);
      if (operator) this.#repository.addModerationEvent(account.id, operator, 'edit', this.#clock());
      return this.view(account);
    });
  }

  saveEducation(account, pdf) {
    return this.#transaction(() => {
      this.#repository.upsertEducation(account.id, pdf);
      this.#repository.updatePublication(0, account.id);
      this.#repository.clearModerationStatus(account.id);
      return this.view(account);
    });
  }

  setPublication(login, publish) {
    return this.#transaction(() => {
      const account = this.requireSpecialist(login);
      if (publish) {
        this.#applyModeration(account, 'approve');
      } else {
        this.#repository.updatePublication(0, account.id);
        this.#repository.addModerationEvent(account.id, null, 'unpublish', this.#clock());
      }
    });
  }

  specialists() {
    return this.#repository.specialistAccounts().map(account => {
      const { user, profile, status, educationUploaded } = this.view(account);
      return { ...user, displayName: profile?.displayName ?? null, status, educationUploaded };
    });
  }

  specialistDetails(account) {
    const row = this.#repository.findCabinetProfile(account.id);
    const educationDocument = account.role === 'psychologist' && row.pdfBytes
      ? { sizeBytes: row.pdfBytes } : null;
    const history = this.#repository.readModerationEvents(account.id).map(event => ({
      ...event, changedAt: new Date(event.changedAt).toISOString()
    }));
    return { ...this.view(account), educationDocument, history };
  }

  specialistPdf(account) {
    if (account.role !== 'psychologist') return undefined;
    return this.#repository.educationDocument(account.id)?.pdf;
  }

  moderateProfile(account, action, operator) {
    return this.#transaction(() => {
      this.#applyModeration(account, action, operator);
      return this.view(account);
    });
  }
}
