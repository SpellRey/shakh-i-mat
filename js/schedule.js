// =====================================================================
// Розклад турнірів: статус за датою й часом (доопрацювання після захисту самостійної роботи).
// Турнір сам «переходить» у минулі, щойно закінчився, — дати в data.json правити вручну не потрібно.
//
// Статуси (за правилами участі: «Реєстрація закривається за добу до початку»):
//   open     — реєстрація відкрита, є вільні місця
//   full     — місць немає
//   closed   — до початку менше доби: реєстрацію закрито
//   live     — турнір триває зараз
//   finished — турнір завершився (початок + тривалість у годинах) → вкладка «Минулі»
//
// Чисті функції без DOM: у браузері доступні як window.SHM_SCHEDULE, у Node.js — через require (автотести).
// =====================================================================
(() => {
  'use strict';

  const HOUR = 60 * 60 * 1000;
  const DAY = 24 * HOUR;
  const DEFAULT_HOURS = 4; // якщо тривалість не вказана

  // Початок турніру в місцевому часі: '2026-12-12' + '18:00' → Date
  function startOf(t) {
    const [y, m, d] = t.date.split('-').map(Number);
    const [hh, mm] = (t.timeText || '00:00').split(':').map(Number);
    return new Date(y, m - 1, d, hh, mm);
  }

  function endOf(t) {
    return new Date(startOf(t).getTime() + (Number(t.hours) || DEFAULT_HOURS) * HOUR);
  }

  function status(t, now = new Date()) {
    const start = startOf(t).getTime();
    const time = now.getTime();
    if (time >= endOf(t).getTime()) return 'finished';
    if (time >= start) return 'live';
    if (time >= start - DAY) return 'closed';
    if (t.taken >= t.seats) return 'full';
    return 'open';
  }

  // Українські форми множини: 1 день, 2 дні, 5 днів, 21 день, 11 днів
  function plural(n, one, few, many) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  // «сьогодні», «завтра», «через 8 днів» — за календарними днями, а не за 24-годинними проміжками
  function countdown(t, now = new Date()) {
    const s = startOf(t);
    const startDay = new Date(s.getFullYear(), s.getMonth(), s.getDate());
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const days = Math.round((startDay - today) / DAY);
    if (days < 0) return '';
    if (days === 0) return `сьогодні о ${t.timeText}`;
    if (days === 1) return `завтра о ${t.timeText}`;
    return `через ${days} ${plural(days, 'день', 'дні', 'днів')}`;
  }

  // Майбутні — від найближчого; минулі — від найновішого
  function split(list, now = new Date()) {
    const upcoming = list.filter((t) => status(t, now) !== 'finished').sort((a, b) => startOf(a) - startOf(b));
    const past = list.filter((t) => status(t, now) === 'finished').sort((a, b) => startOf(b) - startOf(a));
    return { upcoming, past };
  }

  const api = { status, countdown, split, plural, startOf };
  if (typeof window !== 'undefined') window.SHM_SCHEDULE = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
