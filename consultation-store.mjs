import { randomUUID } from 'node:crypto';

const durationMs = 50 * 60 * 1000;
const demoTariff = { priceRub: 1500, rewardRub: 1000, commissionRub: 500 };
const demoCurrency = 'RUB';
const tariffNotConfigured = 'Тариф оплаты ещё не настроен';

export const consultationSchema = `
  CREATE TABLE IF NOT EXISTS consultation_slots (
    id TEXT PRIMARY KEY NOT NULL,
    psychologist_id INTEGER NOT NULL REFERENCES accounts(id),
    starts_at INTEGER NOT NULL,
    ends_at INTEGER NOT NULL CHECK (ends_at = starts_at + ${durationMs}),
    removed INTEGER NOT NULL DEFAULT 0 CHECK (removed IN (0, 1))
  ) STRICT;
  CREATE INDEX IF NOT EXISTS psychologist_schedule
    ON consultation_slots (psychologist_id, starts_at) WHERE removed = 0;

  CREATE TABLE IF NOT EXISTS appointments (
    id TEXT PRIMARY KEY NOT NULL,
    slot_id TEXT NOT NULL REFERENCES consultation_slots(id),
    client_id INTEGER NOT NULL REFERENCES accounts(id),
    psychologist_name TEXT NOT NULL,
    price_rub INTEGER NOT NULL CHECK (price_rub BETWEEN 1 AND 1000000),
    status TEXT NOT NULL CHECK (status IN ('booked', 'cancelled', 'completed'))
  ) STRICT;
  CREATE UNIQUE INDEX IF NOT EXISTS appointments_occupied_slot
    ON appointments (slot_id) WHERE status IN ('booked', 'completed');
  CREATE INDEX IF NOT EXISTS appointments_client ON appointments (client_id);

  CREATE TABLE IF NOT EXISTS demo_payments (
    appointment_id TEXT PRIMARY KEY NOT NULL REFERENCES appointments(id),
    currency TEXT NOT NULL CHECK (currency = '${demoCurrency}'),
    amount_rub INTEGER NOT NULL CHECK (amount_rub > 0),
    reward_rub INTEGER NOT NULL CHECK (reward_rub > 0),
    commission_rub INTEGER NOT NULL CHECK (commission_rub > 0),
    paid_at INTEGER NOT NULL,
    refunded_at INTEGER CHECK (refunded_at >= paid_at),
    CHECK (amount_rub = reward_rub + commission_rub)
  ) STRICT;

  CREATE TABLE IF NOT EXISTS demo_accruals (
    appointment_id TEXT PRIMARY KEY NOT NULL REFERENCES demo_payments(appointment_id),
    accrued_at INTEGER NOT NULL,
    paid_out_at INTEGER CHECK (paid_out_at >= accrued_at)
  ) STRICT;

  CREATE TRIGGER IF NOT EXISTS demo_payment_snapshot_immutable
    BEFORE UPDATE OF appointment_id, currency, amount_rub, reward_rub, commission_rub, paid_at ON demo_payments
    BEGIN SELECT RAISE(ABORT, 'Demo payment snapshot is immutable'); END;
`;

export class ConsultationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function exposeTimes({ startsAt, endsAt, ...fields }) {
  return { ...fields, startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString() };
}

function exposePayment({ currency, amountRub, paidAt, refundedAt }) {
  const payment = { mode: 'demo', currency, status: refundedAt === null ? 'paid' : 'refunded',
    amountRub, paidAt: new Date(paidAt).toISOString() };
  if (refundedAt !== null) payment.refundedAt = new Date(refundedAt).toISOString();
  return payment;
}

function exposeClientFinance({ paymentCurrency, amountRub, paidAt, refundedAt, ...appointment }) {
  const result = exposeTimes(appointment);
  if (paidAt !== null) {
    result.payment = exposePayment({ currency: paymentCurrency, amountRub, paidAt, refundedAt });
  } else if (appointment.status !== 'cancelled') {
    result.payment = {
      mode: 'demo', currency: demoCurrency,
      status: appointment.priceRub === demoTariff.priceRub ? 'awaiting_payment' : 'tariff_not_configured'
    };
  }
  return result;
}

function exposeAccrual({ currency, amountRub, accruedAt, paidOutAt }) {
  const accrual = { mode: 'demo', currency, amountRub,
    status: paidOutAt === null ? 'accrued' : 'paid_out', accruedAt: new Date(accruedAt).toISOString() };
  if (paidOutAt !== null) accrual.paidOutAt = new Date(paidOutAt).toISOString();
  return accrual;
}

function exposePsychologistFinance({ accrualCurrency, amountRub, accruedAt, paidOutAt, ...appointment }) {
  const result = exposeTimes(appointment);
  if (accruedAt !== null) {
    result.accrual = exposeAccrual({ currency: accrualCurrency, amountRub, accruedAt, paidOutAt });
  }
  return result;
}

export function openConsultations(database, transaction) {
  const available = `s.removed = 0 AND s.starts_at > ?
    AND NOT EXISTS (SELECT 1 FROM appointments AS b WHERE b.slot_id = s.id AND b.status IN ('booked', 'completed'))`;
  const slotFields = 's.id, s.starts_at AS startsAt, s.ends_at AS endsAt';
  const publicSlots = database.prepare(`
    SELECT ${slotFields}
    FROM catalog_profiles AS c
    JOIN accounts AS a ON a.id = c.account_id AND a.role = 'psychologist'
    LEFT JOIN consultation_slots AS s ON s.psychologist_id = c.account_id AND ${available}
    WHERE c.public_id = ? AND c.published = 1
    ORDER BY s.starts_at
  `);
  const ownSlots = database.prepare(`
    SELECT ${slotFields} FROM consultation_slots AS s
    WHERE s.psychologist_id = ? AND ${available} ORDER BY s.starts_at
  `);
  const findOverlap = database.prepare(`
    SELECT 1 FROM consultation_slots
    WHERE psychologist_id = ? AND removed = 0 AND starts_at < ? AND ends_at > ? LIMIT 1
  `);
  const insertSlot = database.prepare(`
    INSERT INTO consultation_slots (id, psychologist_id, starts_at, ends_at) VALUES (?, ?, ?, ?)
  `);
  const removeSlot = database.prepare(`
    UPDATE consultation_slots AS s SET removed = 1
    WHERE s.id = ? AND s.psychologist_id = ? AND ${available}
  `);
  const publishedPsychologist = database.prepare(`
    SELECT c.account_id AS id, c.consultation_price AS priceRub, p.display_name AS psychologistName
    FROM catalog_profiles AS c
    JOIN accounts AS a ON a.id = c.account_id AND a.role = 'psychologist'
    JOIN profiles AS p ON p.account_id = c.account_id
    WHERE c.public_id = ? AND c.published = 1 AND c.consultation_price IS NOT NULL
  `);
  const findBookableSlot = database.prepare(`
    SELECT s.id FROM consultation_slots AS s
    WHERE s.id = ? AND s.psychologist_id = ? AND ${available}
  `);
  const insertAppointment = database.prepare(`
    INSERT INTO appointments (id, slot_id, client_id, psychologist_name, price_rub, status)
    VALUES (?, ?, ?, ?, ?, 'booked')
  `);
  const appointmentFields = `b.id, s.starts_at AS startsAt, s.ends_at AS endsAt,
    b.status, b.psychologist_name AS psychologistName, b.price_rub AS priceRub`;
  const appointmentSource = 'FROM appointments AS b JOIN consultation_slots AS s ON s.id = b.slot_id';
  const appointmentSelect = `SELECT ${appointmentFields} ${appointmentSource}`;
  const byParticipant = '(b.client_id = ? OR s.psychologist_id = ?)';
  const ordering = 'ORDER BY s.starts_at DESC, b.id';
  const getAppointment = database.prepare(`${appointmentSelect} WHERE b.id = ? AND ${byParticipant}`);
  const getAppointments = database.prepare(`${appointmentSelect} WHERE ${byParticipant} ${ordering}`);
  const updateAppointment = database.prepare('UPDATE appointments SET status = ? WHERE id = ?');
  const clientFinances = database.prepare(`
    SELECT ${appointmentFields}, p.currency AS paymentCurrency, p.amount_rub AS amountRub,
      p.paid_at AS paidAt, p.refunded_at AS refundedAt
    ${appointmentSource} LEFT JOIN demo_payments AS p ON p.appointment_id = b.id
    WHERE b.client_id = ? ${ordering}
  `);
  const psychologistFinances = database.prepare(`
    SELECT ${appointmentFields}, p.currency AS accrualCurrency, p.reward_rub AS amountRub,
      a.accrued_at AS accruedAt, a.paid_out_at AS paidOutAt
    ${appointmentSource}
    LEFT JOIN demo_accruals AS a ON a.appointment_id = b.id
    LEFT JOIN demo_payments AS p ON p.appointment_id = a.appointment_id
    WHERE s.psychologist_id = ? ${ordering}
  `);
  const administrativeAppointments = database.prepare(`
    SELECT ${appointmentFields}, c.login AS clientLogin, ps.login AS psychologistLogin,
      p.currency AS paymentCurrency, p.amount_rub AS amountRub, p.paid_at AS paidAt,
      p.refunded_at AS refundedAt, p.reward_rub AS rewardRub, p.commission_rub AS commissionRub,
      a.accrued_at AS accruedAt, a.paid_out_at AS paidOutAt
    ${appointmentSource}
    JOIN accounts AS c ON c.id = b.client_id
    JOIN accounts AS ps ON ps.id = s.psychologist_id
    LEFT JOIN demo_payments AS p ON p.appointment_id = b.id
    LEFT JOIN demo_accruals AS a ON a.appointment_id = b.id
    ${ordering}
  `);
  const payableAppointment = database.prepare(`
    SELECT price_rub AS priceRub, status FROM appointments WHERE id = ? AND client_id = ?
  `);
  const getPayment = database.prepare(`
    SELECT currency, amount_rub AS amountRub, paid_at AS paidAt, refunded_at AS refundedAt
    FROM demo_payments WHERE appointment_id = ?
  `);
  const insertPayment = database.prepare(`
    INSERT INTO demo_payments (appointment_id, currency, amount_rub, reward_rub, commission_rub, paid_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const refundPayment = database.prepare(`
    UPDATE demo_payments SET refunded_at = max(?, paid_at)
    WHERE appointment_id = ? AND refunded_at IS NULL
  `);
  const accrue = database.prepare(`
    INSERT INTO demo_accruals (appointment_id, accrued_at)
    SELECT b.id, max(?, p.paid_at)
    FROM appointments AS b JOIN demo_payments AS p ON p.appointment_id = b.id
    WHERE b.id = ? AND b.status = 'completed' AND p.refunded_at IS NULL
    ON CONFLICT(appointment_id) DO NOTHING
  `);
  const markPayout = database.prepare(`
    UPDATE demo_accruals SET paid_out_at = max(?, accrued_at)
    WHERE appointment_id = ? AND paid_out_at IS NULL
  `);
  const getPayout = database.prepare(`
    SELECT p.reward_rub AS amountRub
    FROM demo_accruals AS a JOIN demo_payments AS p USING (appointment_id)
    WHERE a.appointment_id = ?
  `);

  return {
    async publicSlots(publicId) {
      const slots = await publicSlots.all(Date.now(), publicId);
      if (!slots.length) throw new ConsultationError(404, 'Публичная анкета не найдена.');
      return slots[0].id === null ? [] : slots.map(exposeTimes);
    },

    async slots(account) {
      return (await ownSlots.all(account.id, Date.now())).map(exposeTimes);
    },

    async addSlot(account, startsAt) {
      return transaction(async () => {
        if (startsAt <= Date.now()) throw new ConsultationError(400, 'Выберите время в будущем.');
        const endsAt = startsAt + durationMs;
        if ((await findOverlap.get(account.id, endsAt, startsAt))) {
          throw new ConsultationError(409, 'Это время пересекается с другим слотом.');
        }
        const id = randomUUID();
        await insertSlot.run(id, account.id, startsAt, endsAt);
        return exposeTimes({ id, startsAt, endsAt });
      });
    },

    async removeSlot(account, id) {
      await transaction(async () => {
        if (!(await removeSlot.run(id, account.id, Date.now())).changes) {
          throw new ConsultationError(404, 'Свободное время не найдено.');
        }
      });
    },

    async appointments(account, includeFinance = false) {
      if (includeFinance) {
        return account.role === 'client'
          ? (await clientFinances.all(account.id)).map(exposeClientFinance)
          : (await psychologistFinances.all(account.id)).map(exposePsychologistFinance);
      }
      return (await getAppointments.all(account.id, account.id)).map(exposeTimes);
    },

    async book(account, { publicId, slotId, expectedPrice }) {
      return transaction(async () => {
        const psychologist = await publishedPsychologist.get(publicId);
        if (!psychologist) throw new ConsultationError(404, 'Публичная анкета не найдена.');
        if (expectedPrice !== undefined && expectedPrice !== psychologist.priceRub) {
          throw new ConsultationError(409, 'Стоимость изменилась. Выберите время в анкете заново.');
        }
        if (!(await findBookableSlot.get(slotId, psychologist.id, Date.now()))) {
          throw new ConsultationError(409, 'Это время уже недоступно. Выберите другое время.');
        }
        const id = randomUUID();
        await insertAppointment.run(id, slotId, account.id, psychologist.psychologistName, psychologist.priceRub);
        return exposeTimes((await getAppointment.get(id, account.id, account.id)));
      });
    },

    async changeAppointment(account, id, action) {
      return transaction(async () => {
        const row = await getAppointment.get(id, account.id, account.id);
        if (!row) throw new ConsultationError(404, 'Запись не найдена.');
        const now = Date.now();
        const cancelling = action === 'cancel';
        if (row.status !== 'booked' || (cancelling ? row.startsAt <= now : row.endsAt > now)) {
          throw new ConsultationError(409, cancelling
            ? 'Отменить можно только предстоящую запись.'
            : 'Отметить состоявшейся можно только запись после окончания консультации.');
        }
        const status = cancelling ? 'cancelled' : 'completed';
        await updateAppointment.run(status, id);
        if (cancelling) (await refundPayment.run(now, id));
        else (await accrue.run(now, id));
        return exposeTimes({ ...row, status });
      });
    },

    async pay(account, id) {
      return transaction(async () => {
        const row = await payableAppointment.get(id, account.id);
        if (!row) throw new ConsultationError(404, 'Запись не найдена.');
        if (row.status === 'cancelled') throw new ConsultationError(409, 'Запись отменена. Тестовая оплата недоступна.');

        const existing = await getPayment.get(id);
        if (existing) return exposePayment(existing);
        if (row.priceRub !== demoTariff.priceRub) throw new ConsultationError(409, tariffNotConfigured);

        const now = Date.now();
        await insertPayment.run(id, demoCurrency, row.priceRub, demoTariff.rewardRub, demoTariff.commissionRub, now);
        await accrue.run(now, id);
        return exposePayment((await getPayment.get(id)));
      });
    },

    async administrativeAppointments() {
      return (await administrativeAppointments.all()).map(row => {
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
    },

    async markDemoPayout(id) {
      return transaction(async () => {
        const changed = Boolean((await markPayout.run(Date.now(), id)).changes);
        const payout = await getPayout.get(id);
        if (!payout) throw new ConsultationError(409, 'Деморежим: начисленное вознаграждение по ID записи не найдено.');
        return { changed, amountRub: payout.amountRub };
      });
    }
  };
}
