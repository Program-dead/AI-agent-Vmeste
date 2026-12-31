import { Appointment, demoCurrency, demoTariff, slotEnd } from '../domain/consultations.mjs';
import { ConsultationError } from './consultation-error.mjs';
import { exposeTimes, exposePayment, exposeClientFinance, exposeAccrual, exposePsychologistFinance } from './consultation-views.mjs';

const tariffNotConfigured = 'Тариф оплаты ещё не настроен';

export class ConsultationService {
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

  publicSlots(publicId) {
    const slots = this.#repository.listPublicSlots(this.#clock(), publicId);
    if (!slots.length) throw new ConsultationError(404, 'Публичная анкета не найдена.');
    return slots[0].id === null ? [] : slots.map(exposeTimes);
  }

  slots(account) {
    return this.#repository.listOwnSlots(account.id, this.#clock()).map(exposeTimes);
  }

  addSlot(account, startsAt) {
    return this.#transaction(() => {
      if (startsAt <= this.#clock()) throw new ConsultationError(400, 'Выберите время в будущем.');
      const endsAt = slotEnd(startsAt);
      if (this.#repository.findOverlap(account.id, endsAt, startsAt)) {
        throw new ConsultationError(409, 'Это время пересекается с другим слотом.');
      }
      const id = this.#newId();
      this.#repository.insertSlot(id, account.id, startsAt, endsAt);
      return exposeTimes({ id, startsAt, endsAt });
    });
  }

  removeSlot(account, id) {
    this.#transaction(() => {
      if (!this.#repository.removeSlot(id, account.id, this.#clock()).changes) {
        throw new ConsultationError(404, 'Свободное время не найдено.');
      }
    });
  }

  appointments(account, includeFinance = false) {
    if (includeFinance) {
      return account.role === 'client'
        ? this.#repository.listClientFinances(account.id).map(exposeClientFinance)
        : this.#repository.listPsychologistFinances(account.id).map(exposePsychologistFinance);
    }
    return this.#repository.listParticipantAppointments(account.id, account.id).map(exposeTimes);
  }

  book(account, { publicId, slotId, expectedPrice }) {
    return this.#transaction(() => {
      const psychologist = this.#repository.findPublishedPsychologist(publicId);
      if (!psychologist) throw new ConsultationError(404, 'Публичная анкета не найдена.');
      if (expectedPrice !== undefined && expectedPrice !== psychologist.priceRub) {
        throw new ConsultationError(409, 'Стоимость изменилась. Выберите время в анкете заново.');
      }
      if (!this.#repository.findBookableSlot(slotId, psychologist.id, this.#clock())) {
        throw new ConsultationError(409, 'Это время уже недоступно. Выберите другое время.');
      }
      const id = this.#newId();
      this.#repository.insertAppointment(id, slotId, account.id, psychologist.psychologistName, psychologist.priceRub);
      return exposeTimes(this.#repository.findParticipantAppointment(id, account.id, account.id));
    });
  }

  changeAppointment(account, id, action) {
    return this.#transaction(() => {
      const row = this.#repository.findParticipantAppointment(id, account.id, account.id);
      if (!row) throw new ConsultationError(404, 'Запись не найдена.');
      const now = this.#clock();
      const cancelling = action === 'cancel';
      const status = new Appointment(row).transition(action, now);
      if (status === undefined) {
        throw new ConsultationError(409, cancelling
          ? 'Отменить можно только предстоящую запись.'
          : 'Отметить состоявшейся можно только запись после окончания консультации.');
      }
      this.#repository.updateAppointment(status, id);
      if (cancelling) this.#repository.refundPayment(now, id);
      else this.#repository.accrue(now, id);
      return exposeTimes({ ...row, status });
    });
  }

  pay(account, id) {
    return this.#transaction(() => {
      const row = this.#repository.findPayableAppointment(id, account.id);
      if (!row) throw new ConsultationError(404, 'Запись не найдена.');
      if (row.status === 'cancelled') throw new ConsultationError(409, 'Запись отменена. Тестовая оплата недоступна.');

      const existing = this.#repository.findPayment(id);
      if (existing) return exposePayment(existing);
      if (row.priceRub !== demoTariff.priceRub) throw new ConsultationError(409, tariffNotConfigured);

      const now = this.#clock();
      this.#repository.insertPayment(id, demoCurrency, row.priceRub, demoTariff.rewardRub, demoTariff.commissionRub, now);
      this.#repository.accrue(now, id);
      return exposePayment(this.#repository.findPayment(id));
    });
  }

  administrativeAppointments() {
    return this.#repository.listAdministrativeAppointments().map(row => {
      const { rewardRub, commissionRub, accruedAt, paidOutAt, ...clientRow } = row;
      const appointment = exposeClientFinance(clientRow);
      if (accruedAt !== null) {
        appointment.accrual = exposeAccrual({
          currency: row.paymentCurrency, amountRub: rewardRub, accruedAt, paidOutAt
        });
        appointment.commissionRub = commissionRub;
      }
      return appointment;
    });
  }

  markDemoPayout(id) {
    return this.#transaction(() => {
      const changed = Boolean(this.#repository.markPayout(this.#clock(), id).changes);
      const payout = this.#repository.findPayout(id);
      if (!payout) throw new ConsultationError(409, 'Деморежим: начисленное вознаграждение по ID записи не найдено.');
      return { changed, amountRub: payout.amountRub };
    });
  }
}
