export const durationMs = 50 * 60 * 1000;
export const demoTariff = Object.freeze({ priceRub: 1500, rewardRub: 1000, commissionRub: 500 });
export const demoCurrency = 'RUB';

export function slotEnd(startsAt) {
  return startsAt + durationMs;
}

export class Appointment {
  #status;
  #startsAt;
  #endsAt;

  constructor({ status, startsAt, endsAt }) {
    this.#status = status;
    this.#startsAt = startsAt;
    this.#endsAt = endsAt;
  }

  transition(action, now) {
    if (this.#status !== 'booked') return undefined;
    if (action === 'cancel') return this.#startsAt > now ? 'cancelled' : undefined;
    if (action === 'complete') return this.#endsAt <= now ? 'completed' : undefined;
    return undefined;
  }
}
