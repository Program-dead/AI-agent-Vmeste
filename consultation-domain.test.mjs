import assert from 'node:assert/strict';
import test from 'node:test';
import { Appointment, durationMs, slotEnd } from './domain/consultations.mjs';

test('Отмена возможна только до начала консультации', () => {
  const startsAt = 100000;
  const appointment = new Appointment({ status: 'booked', startsAt, endsAt: slotEnd(startsAt) });
  assert.equal(appointment.transition('cancel', startsAt - 1), 'cancelled');
  assert.equal(appointment.transition('cancel', startsAt), undefined);
});

test('Отметка о завершении доступна с конца слота', () => {
  const startsAt = 100000;
  const endsAt = slotEnd(startsAt);
  const appointment = new Appointment({ status: 'booked', startsAt, endsAt });
  assert.equal(endsAt - startsAt, durationMs);
  assert.equal(appointment.transition('complete', endsAt - 1), undefined);
  assert.equal(appointment.transition('complete', endsAt), 'completed');
});

test('Отменённая или завершённая запись не меняет статус', () => {
  for (const status of ['cancelled', 'completed']) {
    const appointment = new Appointment({ status, startsAt: 100, endsAt: 200 });
    assert.equal(appointment.transition('cancel', 99), undefined);
    assert.equal(appointment.transition('complete', 200), undefined);
  }
});
