import { demoCurrency, demoTariff } from '../domain/consultations.mjs';

export function exposeTimes({ startsAt, endsAt, ...fields }) {
  return { ...fields, startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString() };
}

export function exposePayment({ currency, amountRub, paidAt, refundedAt }) {
  const payment = { mode: 'demo', currency, status: refundedAt === null ? 'paid' : 'refunded',
    amountRub, paidAt: new Date(paidAt).toISOString() };
  if (refundedAt !== null) payment.refundedAt = new Date(refundedAt).toISOString();
  return payment;
}

export function exposeClientFinance({ paymentCurrency, amountRub, paidAt, refundedAt, ...appointment }) {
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

export function exposeAccrual({ currency, amountRub, accruedAt, paidOutAt }) {
  const accrual = { mode: 'demo', currency, amountRub,
    status: paidOutAt === null ? 'accrued' : 'paid_out', accruedAt: new Date(accruedAt).toISOString() };
  if (paidOutAt !== null) accrual.paidOutAt = new Date(paidOutAt).toISOString();
  return accrual;
}

export function exposePsychologistFinance({ accrualCurrency, amountRub, accruedAt, paidOutAt, ...appointment }) {
  const result = exposeTimes(appointment);
  if (accruedAt !== null) {
    result.accrual = exposeAccrual({ currency: accrualCurrency, amountRub, accruedAt, paidOutAt });
  }
  return result;
}
