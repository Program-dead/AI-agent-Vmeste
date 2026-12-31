import assert from 'node:assert/strict';
import test from 'node:test';
import { moderationDecision } from './domain/profiles.mjs';

const common = { displayName: 'Демо', education: 'Демо', experience: 'Демо', methods: 'Демо' };

test('Психологу для публикации нужен документ', () => {
  const profile = { ...common, requests: 'Демо', consultationPrice: 1500 };
  assert.ok(moderationDecision('psychologist', { profile, educationUploaded: false }, 'approve').error);
  assert.deepEqual(moderationDecision('psychologist', { profile, educationUploaded: true }, 'approve'), { clearStatus: true });
});

test('Заполненная анкета супервизора публикуется без документа психолога', () => {
  const profile = { ...common, supervisionTraining: 'Демо', individualPrice: 1500, groupPrice: 1000 };
  assert.deepEqual(moderationDecision('supervisor', { profile, educationUploaded: false }, 'approve'), { clearStatus: true });
});

test('Блокировка запрещает прямое одобрение и требует отдельной разблокировки', () => {
  const current = { status: 'blocked' };
  assert.ok(moderationDecision('psychologist', current, 'approve').error);
  assert.deepEqual(moderationDecision('psychologist', current, 'unblock'), { clearBlock: true });
});
