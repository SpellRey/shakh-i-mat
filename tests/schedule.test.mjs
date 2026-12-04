// Автотести розкладу турнірів (js/schedule.js): статус за датою, зворотний відлік, поділ на майбутні й минулі.
// Час «зараз» передаємо явно, тому тести не залежать від дня запуску.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { status, countdown, split, plural } = require('../js/schedule.js');

// турнір 12.12.2026 о 18:00, триває 4 години, 10 з 16 місць зайнято
const t = { id: 't', date: '2026-12-12', timeText: '18:00', hours: 4, seats: 16, taken: 10 };
const at = (iso) => new Date(iso); // місцевий час, напр. '2026-12-10T12:00'

test('реєстрація відкрита, поки до початку більше доби', () => {
  assert.equal(status(t, at('2026-12-01T10:00')), 'open');
  assert.equal(status(t, at('2026-12-11T17:59')), 'open');
});

test('за добу до початку реєстрацію закрито', () => {
  assert.equal(status(t, at('2026-12-11T18:00')), 'closed');
  assert.equal(status(t, at('2026-12-12T17:59')), 'closed');
});

test('під час турніру — «триває», після завершення — «завершено»', () => {
  assert.equal(status(t, at('2026-12-12T18:00')), 'live');
  assert.equal(status(t, at('2026-12-12T21:59')), 'live');
  assert.equal(status(t, at('2026-12-12T22:00')), 'finished');
  assert.equal(status(t, at('2027-01-01T00:00')), 'finished');
});

test('немає вільних місць — «full», але завершений турнір усе одно «finished»', () => {
  const full = { ...t, taken: 16 };
  assert.equal(status(full, at('2026-12-01T10:00')), 'full');
  assert.equal(status(full, at('2026-12-13T10:00')), 'finished');
});

test('зворотний відлік: сьогодні, завтра, через N днів (правильні форми множини)', () => {
  assert.equal(countdown(t, at('2026-12-12T09:00')), 'сьогодні о 18:00');
  assert.equal(countdown(t, at('2026-12-11T23:00')), 'завтра о 18:00');
  assert.equal(countdown(t, at('2026-12-10T23:00')), 'через 2 дні');
  assert.equal(countdown(t, at('2026-12-01T09:00')), 'через 11 днів');
  assert.equal(countdown(t, at('2026-12-13T09:00')), '');
  assert.deepEqual([1, 2, 5, 11, 21, 22, 25].map((n) => plural(n, 'день', 'дні', 'днів')),
    ['день', 'дні', 'днів', 'днів', 'день', 'дні', 'днів']);
});

test('поділ: майбутні від найближчого, минулі від найновішого', () => {
  const list = [
    { ...t, id: 'late', date: '2027-02-13' },
    { ...t, id: 'old', date: '2026-10-24' },
    { ...t, id: 'soon', date: '2026-12-12' },
    { ...t, id: 'recent', date: '2026-11-21' },
  ];
  const { upcoming, past } = split(list, at('2026-12-04T12:00'));
  assert.deepEqual(upcoming.map((x) => x.id), ['soon', 'late']);
  assert.deepEqual(past.map((x) => x.id), ['recent', 'old']);
});
