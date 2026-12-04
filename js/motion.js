// =====================================================================
// Плавність інтерфейсу (доопрацювання після захисту самостійної роботи) — Vanilla JS, без бібліотек.
//
//   1) Поява блоків під час прокрутки (IntersectionObserver): картки й заголовки м'яко «виїжджають» знизу,
//      сусідні картки — з невеликою затримкою одна за одною.
//   2) Плавна зміна вмісту (View Transitions API): фільтри каталогу, сортування, вкладки турнірів —
//      картки анімовано переїжджають на нові місця. Використовується з js/pages.js через window.SHM_MOTION.
//   3) Тінь у шапки під час прокрутки й кнопка «Нагору».
//   Переходи між сторінками — у CSS (@view-transition, css/custom-styles.css).
//
// Доступність і швидкість:
//   - якщо в системі ввімкнено «менше руху» (prefers-reduced-motion), анімації не запускаються;
//   - блоки, видимі одразу після завантаження, не анімуються — це не затримує показ сторінки (LCP)
//     і не зсуває макет (CLS): рухаються лише opacity і transform;
//   - без JS усе видно як звичайно (клас reveal-ready ставиться лише скриптом).
// =====================================================================
(() => {
  'use strict';

  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const root = document.documentElement;

  // ---------- 2. View Transitions API ----------
  // update — функція, що змінює DOM. Браузер робить «знімок» до і після й анімує різницю.
  // Немає підтримки (Firefox) або «менше руху» — просто виконуємо зміну.
  function transition(update) {
    if (!document.startViewTransition || calm.matches) {
      update();
      return;
    }
    document.startViewTransition(update);
  }
  window.SHM_MOTION = { transition };

  // ---------- 3. Шапка з тінню після початку прокрутки ----------
  const header = document.querySelector('body > header');
  // ---------- 3. Кнопка «Нагору» (з'являється, коли прокрутили на півтора екрана) ----------
  const toTop = document.createElement('button');
  toTop.type = 'button';
  toTop.className = 'to-top';
  toTop.setAttribute('aria-label', 'Повернутися нагору');
  toTop.title = 'Нагору';
  toTop.innerHTML = '<i class="fa-solid fa-arrow-up" aria-hidden="true"></i>'; // статична розмітка без даних користувача
  toTop.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' });
  });
  document.body.append(toTop);

  let ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    // requestAnimationFrame: не більше одного оновлення за кадр, навіть якщо подій прокрутки багато
    requestAnimationFrame(() => {
      const y = window.scrollY;
      if (header) header.classList.toggle('is-scrolled', y > 8);
      toTop.classList.toggle('is-visible', y > window.innerHeight * 1.5);
      ticking = false;
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // ---------- 1. Поява блоків під час прокрутки ----------
  if (calm.matches || !('IntersectionObserver' in window)) return;

  // Кандидати: заголовки секцій, картки списків і сіток, медіа, форми, FAQ
  const SELECTOR = [
    'main h2', 'main ul > li', 'main ol > li', 'main .grid > *', 'main article',
    'main figure', 'main details', 'main form', 'main aside', 'main section > p',
  ].join(',');
  // Не анімуємо: першу секцію (hero), модальні вікна, каруселі (Swiper рухає слайди сам), приховані блоки
  const SKIP = '[data-modal-overlay], .swiper, [hidden], [data-skeleton], #games-grid, .hero-section';

  const chosen = [];
  document.querySelectorAll(SELECTOR).forEach((node) => {
    if (node.closest(SKIP)) return;
    // анімуємо лише «зовнішній» елемент: якщо предок уже вибраний, вкладені не чіпаємо (без подвійного руху)
    if (chosen.some((parent) => parent.contains(node))) return;
    // блоки, які видно одразу, лишаються як є — сторінка показується без затримки
    if (node.getBoundingClientRect().top < window.innerHeight) return;
    chosen.push(node);
  });
  if (!chosen.length) return;

  // Затримка «драбинкою» для сусідніх елементів одного батька: 0, 70, 140… мс (не більше 350 мс)
  const order = new Map();
  chosen.forEach((node) => {
    const index = order.get(node.parentElement) || 0;
    order.set(node.parentElement, index + 1);
    node.style.setProperty('--reveal-delay', `${Math.min(index * 70, 350)}ms`);
    node.setAttribute('data-reveal', '');
  });
  root.classList.add('reveal-ready');

  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      const node = entry.target;
      node.classList.add('is-visible');
      observer.unobserve(node);
      // після анімації прибираємо службові атрибути: повертаються власні hover-переходи елемента
      const done = (event) => {
        if (event.target !== node || event.propertyName !== 'transform') return; // ігноруємо переходи вкладених елементів
        node.removeEventListener('transitionend', done);
        node.removeAttribute('data-reveal');
        node.classList.remove('is-visible');
        node.style.removeProperty('--reveal-delay');
      };
      node.addEventListener('transitionend', done);
    });
  }, { rootMargin: '0px 0px -8% 0px' });

  chosen.forEach((node) => observer.observe(node));
})();
