// Логіка сторінок «Шах і Мат».
// Кожна сторінка має атрибут <body data-page="...">, за яким запускається свій модуль.
// Дані (ігри, власники, гравці, турніри) — у data/data.json; вони завантажуються асинхронно (fetch + async/await).
// Значення з адреси (?id=...) і з JSON вставляються лише через textContent, щоб не можна було підкинути HTML-код.

(function () {
  // ---------- Завантаження даних (самостійна робота) ----------
  // fetch повертає Promise: сторінка вже показана й не «зависає», поки йде запит, а дані підставляються, щойно прийдуть.
  // Сторінки, яким дані не потрібні (головна, контакти, вхід), запит не роблять.
  const DATA_URL = 'data/data.json';
  let DATA = null;

  async function loadData() {
    const response = await fetch(DATA_URL);
    if (!response.ok) throw new Error(`HTTP ${response.status} під час завантаження ${DATA_URL}`);
    const data = await response.json(); // некоректний JSON → SyntaxError, його ловить start()
    // мінімальна перевірка структури: без цих масивів сторінки не мають що показувати
    ['games', 'owners', 'players', 'tournaments'].forEach((key) => {
      if (!Array.isArray(data[key]) || data[key].length === 0) throw new Error(`у ${DATA_URL} немає списку «${key}»`);
    });
    return data;
  }

  const params = new URLSearchParams(window.location.search);
  const page = document.body.dataset.page;

  // ---------- допоміжні функції ----------
  const byId = (list, id, fallback) => list.find((item) => item.id === id) || fallback;
  const game = (id) => byId(DATA.games, id, DATA.games[0]);
  const tournament = (id) => byId(DATA.tournaments, id, DATA.tournaments[0]);
  const player = (id) => byId(DATA.players, id, DATA.players[0]);
  const owner = (id) => byId(DATA.owners, id, DATA.owners[0]);
  const money = (n) => `${n.toLocaleString('uk-UA')} ₴`;
  const freeSeats = (t) => t.seats - t.taken;

  // заповнює всі елементи з data-field="назва" текстом
  function fill(fields) {
    Object.entries(fields).forEach(([name, value]) => {
      document.querySelectorAll(`[data-field="${name}"]`).forEach((node) => {
        node.textContent = value;
      });
    });
  }

  // підставляє параметри в посилання з data-href="шаблон", напр. "booking.html?id={game}"
  function links(values) {
    document.querySelectorAll('[data-href]').forEach((link) => {
      const url = link.dataset.href.replace(/\{(\w+)\}/g, (_, key) => encodeURIComponent(values[key] ?? ''));
      link.setAttribute('href', url);
    });
  }

  // коротке повідомлення в зоні aria-live (для демо-дій без бекенду)
  function notice(target, text) {
    const box = document.getElementById(target);
    if (!box) return;
    box.textContent = text;
    box.hidden = false;
  }

  // Плавна зміна вмісту сторінки (View Transitions API через js/motion.js); без підтримки — звичайна зміна
  const smooth = (update) => (window.SHM_MOTION ? window.SHM_MOTION.transition(update) : update());

  function formatDate(iso) {
    if (!iso) return 'Сьогодні';
    const today = new Date();
    const todayIso = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    if (iso === todayIso) return 'Сьогодні';
    const [y, m, d] = iso.split('-');
    return `${d}.${m}.${y}`;
  }

  function daysText(n) {
    if (n === 1) return '1 день';
    if (n >= 2 && n <= 4) return `${n} дні`;
    return `${n} днів`;
  }

  // ---------- Перевірка контактів (спільна для бронювання гри й реєстрації на турнір) ----------
  // Ім'я та прізвище: щонайменше два слова з літер (кирилиця й латиниця, \p{L} + прапорець u);
  // усередині слова дозволені апостроф і дефіс: «Мар’яна Коваль-Лисенко»
  const FULL_NAME_RE = /^\p{L}[\p{L}'’-]*(?: \p{L}[\p{L}'’-]*)+$/u;
  // Telegram: @ + 5–32 символи (латинські літери, цифри, _), починається з літери й не закінчується на _
  const TELEGRAM_RE = /^@[A-Za-z][A-Za-z0-9_]{3,30}[A-Za-z0-9]$/;
  // Телефон: +380 і рівно 9 цифр
  const PHONE_RE = /^\+380\d{9}$/;

  // Нормалізація контакту при виході з поля: «050 123-45-67» → «+380501234567», «username» → «@username»
  function normalizeContact(value) {
    const v = value.trim();
    const digits = v.replace(/[\s()-]/g, '');
    if (/^\+?\d+$/.test(digits)) {
      if (/^0\d{9}$/.test(digits)) return '+38' + digits;
      if (/^380\d{9}$/.test(digits)) return '+' + digits;
      return digits;
    }
    if (/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(v)) return '@' + v;
    return v.replace(/^https?:\/\/t\.me\//i, '@').replace(/^t\.me\//i, '@');
  }
  const normalizeName = (value) => value.trim().replace(/\s+/g, ' ');

  // Текст помилки для поля «Telegram або телефон» ('' — поле коректне); whom — кому потрібен контакт
  function contactError(value, whom) {
    const v = value.trim();
    if (!v) return `Вкажіть Telegram або телефон, щоб ${whom} міг з вами зв’язатися.`;
    if (v.startsWith('@') || /[A-Za-z_]/.test(v)) {
      if (TELEGRAM_RE.test(v)) return '';
      if (v.length < 6) return 'Нікнейм Telegram — щонайменше 5 символів після @.';
      return 'Нікнейм Telegram: латинські літери, цифри й _, починається з літери.';
    }
    return PHONE_RE.test(v) ? '' : 'Телефон у форматі +380XXXXXXXXX (9 цифр після +380).';
  }

  // Ім'я та прізвище: однакові правила для обох форм
  function fullNameError(value) {
    const v = normalizeName(value);
    if (!v) return 'Вкажіть ім’я та прізвище.';
    if (/\d/.test(v)) return 'Ім’я не може містити цифр.';
    if (!v.includes(' ')) return 'Додайте прізвище через пробіл, наприклад «Олександр Бондар».';
    if (!FULL_NAME_RE.test(v)) return 'Лише літери, пробіл, апостроф і дефіс.';
    if (v.length < 5) return 'Занадто коротко: ім’я та прізвище — щонайменше 5 символів.';
    return '';
  }

  // ---------- Стан поля: помилка (червона рамка + текст) або успіх (зелена рамка) ----------
  function setFieldState(field, message) {
    const error = document.getElementById(`${field.id}-error`);
    const invalid = Boolean(message);
    // зелену рамку показуємо лише текстовим полям; список і чекбокс у нормі лишаються звичайними
    const success = !invalid && field.type !== 'checkbox' && field.tagName !== 'SELECT';
    field.classList.toggle('border-danger', invalid);
    field.classList.toggle('border-success', success);
    field.classList.toggle('border-line', !invalid && !success);
    if (field.type === 'checkbox') {
      field.classList.toggle('ring-2', invalid);
      field.classList.toggle('ring-danger', invalid);
      field.classList.toggle('ring-offset-2', invalid);
    }
    field.setAttribute('aria-invalid', String(invalid));
    if (error) {
      error.textContent = message;
      error.classList.toggle('hidden', !invalid);
    }
  }

  // Підключає перевірку до форми.
  //   fields    — { назва: елемент }, rules — { назва: (значення, елемент) => текст помилки або '' }
  //   normalize — { назва: функція }: як «вирівняти» значення (контакт, пробіли в імені)
  //   onValid   — що зробити, коли всі поля коректні
  // Помилки показуються лише після взаємодії з полем (не одразу при відкритті сторінки).
  // Поки користувач уперше вводить текст, помилку не показуємо — лише зелену рамку, коли значення вже правильне;
  // після виходу з поля (blur) або спроби надіслати форму поле перевіряється на кожне введення.
  function bindValidation(form, { fields, rules, normalize = {}, onValid }) {
    // значення перевіряється вже в нормалізованому вигляді: «050 123 45 67» валідний ще до виходу з поля
    const valueOf = (name) => (normalize[name] ? normalize[name](fields[name].value) : fields[name].value);

    function check(name) {
      const field = fields[name];
      const message = rules[name](valueOf(name), field);
      setFieldState(field, message);
      return !message;
    }

    const touched = new Set();
    Object.keys(fields).forEach((name) => {
      const field = fields[name];
      if (field.type === 'checkbox' || field.tagName === 'SELECT') {
        field.addEventListener('change', () => {
          touched.add(name);
          check(name);
        });
        return;
      }
      field.addEventListener('input', () => {
        if (touched.has(name)) check(name);
        else if (!rules[name](valueOf(name), field)) setFieldState(field, '');
      });
      field.addEventListener('blur', () => {
        if (normalize[name] && field.value.trim()) field.value = normalize[name](field.value);
        if (touched.has(name) || field.value) {
          touched.add(name);
          check(name);
        }
      });
    });

    form.addEventListener('submit', (event) => {
      event.preventDefault(); // без цього браузер одразу перейшов би на іншу сторінку
      Object.keys(normalize).forEach((name) => {
        if (fields[name].value.trim()) fields[name].value = normalize[name](fields[name].value);
      });
      const results = Object.keys(fields).map((name) => {
        touched.add(name);
        return [name, check(name)];
      });
      const firstInvalid = results.find(([, ok]) => !ok);
      if (firstInvalid) {
        fields[firstInvalid[0]].focus(); // фокус на перше поле з помилкою — користувач одразу бачить, що виправити
        return;
      }
      onValid();
    });
  }

  // кнопки «демо-дій» на сторінках станів: показують повідомлення замість запиту на сервер
  document.querySelectorAll('[data-notice]').forEach((button) => {
    button.addEventListener('click', () => notice(button.dataset.target || 'action-notice', button.dataset.notice));
  });

  // ---------- Турніри: картки за статусом (js/schedule.js) ----------
  // Статус рахується від поточної дати: завершені турніри зникають із «Найближчих» і переходять у «Минулі»,
  // а за добу до початку кнопка реєстрації вимикається (так написано в правилах участі).
  const SCHEDULE = window.SHM_SCHEDULE;

  // невеликий конструктор елементів: el('span', 'класи', 'текст')
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const BTN_PRIMARY = 'inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-primary bg-primary-strong px-7 py-3 text-lg font-semibold text-white shadow-glow transition duration-200 hover:bg-primary hover:shadow-glow-lg active:translate-y-px motion-reduce:transition-none relative z-10';
  const BTN_OUTLINE = 'inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-line px-6 py-3 font-semibold text-ink transition duration-200 hover:border-secondary hover:text-secondary hover:shadow-neon-cyan-sm active:translate-y-px motion-reduce:transition-none relative z-10';

  // Позначка стану: «Вільно 6 з 16», «Місць немає», «Реєстрацію закрито», «Триває зараз»
  function statusBadge(t, st) {
    if (st === 'open') return el('span', 'rounded-full bg-secondary/15 px-3 py-1 text-xs font-semibold text-secondary', `Вільно ${freeSeats(t)} з ${t.seats}`);
    if (st === 'full') return el('span', 'rounded-full bg-primary-strong px-3 py-1 text-xs font-semibold text-white', 'Місць немає');
    if (st === 'live') return el('span', 'status-badge status-badge--live', 'Триває зараз');
    return el('span', 'status-badge status-badge--closed', 'Реєстрацію закрито');
  }

  // Кнопка дії: активна лише коли реєстрація відкрита; інакше — неактивна «кнопка» з поясненням
  function statusAction(t, st, compact) {
    if (st === 'open') {
      const link = el('a', BTN_PRIMARY, 'Реєстрація');
      link.href = `tournament-register.html?id=${encodeURIComponent(t.id)}`;
      link.append(el('span', 'sr-only', ` на турнір «${t.title}»`));
      return link;
    }
    if (st === 'full') {
      const link = el('a', BTN_OUTLINE, 'Лист очікування');
      link.href = `tournament-full.html?id=${encodeURIComponent(t.id)}`;
      link.append(el('span', 'sr-only', ` турніру «${t.title}»`));
      return link;
    }
    const off = el('span', `btn-disabled${compact ? '' : ' btn-disabled--lg'}`, st === 'live' ? 'Турнір триває' : 'Реєстрацію закрито');
    off.setAttribute('aria-disabled', 'true');
    off.title = st === 'live' ? 'Турнір уже почався' : 'Реєстрація закривається за добу до початку';
    return off;
  }

  // Картка майбутнього турніру — та сама розмітка, що й у статичному HTML (головна, сторінка турнірів)
  function upcomingCard(t, games, now) {
    const st = SCHEDULE.status(t, now);
    const g = games.find((item) => item.id === t.game);
    const li = el('li');
    li.dataset.status = st;
    const article = el('article', 'group relative flex flex-col gap-4 rounded-2xl border border-line bg-surface p-6 md:flex-row md:items-center md:gap-6 transition duration-300 hover:-translate-y-1 hover:border-primary/60 hover:shadow-neon-pink motion-reduce:transition-none motion-reduce:hover:translate-y-0');

    const when = el('p', 'flex flex-col gap-1 md:min-w-[150px]');
    when.append(el('span', 'text-sm font-semibold text-muted', 'Дата'));
    const time = el('time', 'text-2xl font-semibold text-secondary transition group-hover:[text-shadow:0_0_14px_rgb(var(--c-secondary)/0.8)]', t.dateText);
    time.dateTime = `${t.date}T${t.timeText}`;
    when.append(time, el('span', 'countdown', SCHEDULE.countdown(t, now)));

    const info = el('div', 'flex flex-col gap-1 md:flex-1');
    info.append(el('span', 'text-sm font-semibold text-muted', `Гра · ${g ? g.name : ''}`));
    const h3 = el('h3', 'font-heading text-[1.5rem] font-bold leading-tight tracking-tight transition group-hover:text-primary');
    const link = el('a', 'after:absolute after:inset-0 after:rounded-2xl', t.title);
    link.href = `tournament.html?id=${encodeURIComponent(t.id)}`;
    h3.append(link);
    const badge = el('span');
    badge.append(statusBadge(t, st));
    info.append(h3, badge);

    const prize = el('p', 'flex flex-col gap-1 md:min-w-[150px]');
    prize.append(el('span', 'text-sm font-semibold text-muted', 'Призовий фонд'));
    const value = el('data', 'text-2xl font-bold', money(t.prize));
    value.value = String(t.prize);
    prize.append(value);

    article.append(when, info, prize, statusAction(t, st, true));
    li.append(article);
    return li;
  }

  // Минулий турнір: дата, підсумок і переможець (якщо вже відомий)
  function pastCard(t) {
    const li = el('li', 'group flex flex-col gap-2 rounded-2xl border border-line bg-surface p-6 sm:flex-row sm:items-center sm:justify-between transition duration-300 hover:-translate-y-1 hover:border-warning/60 hover:shadow-neon-gold motion-reduce:transition-none motion-reduce:hover:translate-y-0');
    const head = el('div');
    head.append(el('p', 'text-sm font-semibold text-muted', `${t.dateText} · ${t.summary || `${t.taken} учасників`}`));
    head.append(el('h3', 'font-heading text-[1.5rem] font-bold', t.title));
    const result = el('p', 'flex items-center gap-2 font-semibold');
    const icon = el('i', t.winner ? 'fa-solid fa-trophy text-warning transition group-hover:scale-125' : 'fa-solid fa-flag-checkered text-muted');
    icon.setAttribute('aria-hidden', 'true');
    result.append(icon, document.createTextNode(t.winner ? ` Переможець: ${t.winner}` : ' Турнір завершено — підсумки незабаром'));
    li.append(head, result);
    return li;
  }

  // Порожній стан, якщо найближчих турнірів немає
  function emptyCard(text) {
    const li = el('li', 'empty-card');
    li.append(el('p', '', text));
    return li;
  }

  // Завантаження даних без блокування сторінки: якщо data.json недоступний, лишається статичний список з HTML
  function withData(callback) {
    if (!SCHEDULE) return;
    loadData().then(callback).catch((error) => console.warn('[data.json] лишаємо статичний список:', error.message));
  }

  const modules = {
    // ================= ГОЛОВНА: відео з конем у hero =================
    // Відео запускається з JS, а не атрибутом autoplay: якщо в системі ввімкнено «менше руху»,
    // лишається лише заставка (poster). Коли hero прокручено за межі екрана, відео стає на паузу.
    home() {
      // ЛР 12: два відео — для темної й світлої теми (data-hero-video="dark" | "light"); грає лише відео поточної теми
      const videos = Array.from(document.querySelectorAll('[data-hero-video]'));
      if (!videos.length) return;
      const hero = videos[0].parentElement;
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
      let visible = true;
      let pageLoaded = document.readyState === 'complete';

      // відео поточної теми; якщо такого немає — перше
      const themeVideo = () => {
        const theme = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
        return videos.find((v) => v.dataset.heroVideo === theme) || videos[0];
      };
      let active = themeVideo();

      const update = () => {
        videos.forEach((v) => { if (v !== active) v.pause(); });
        if (pageLoaded && visible && !calm.matches) {
          active.play().catch(() => {}); // браузер може заборонити автозапуск — тоді видно заставку
        } else {
          active.pause();
        }
      };

      if ('IntersectionObserver' in window) {
        new IntersectionObserver(([entry]) => {
          visible = entry.isIntersecting;
          update();
        }).observe(hero);
      }
      calm.addEventListener('change', update);

      // Перемикання теми: нове відео стартує з того самого моменту оберту (обидва ролики по 6,6 с), тож кінь не «стрибає»
      new MutationObserver(() => {
        const next = themeVideo();
        if (next === active) return;
        try {
          next.currentTime = active.currentTime;
        } catch (error) {
          /* метадані ще не завантажені — відео почнеться з початку */
        }
        active = next;
        update();
      }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

      // ЛР 12: відео стартує після повного завантаження сторінки — спершу вантажаться текст, стилі й постер,
      // а 0,3 МБ відео не конкурують з ними за мережу (краще LCP); до того видно постер
      if (pageLoaded) update();
      else window.addEventListener('load', () => { pageLoaded = true; update(); }, { once: true });

      // «Найближчі турніри»: два найближчі незавершені турніри з data.json (завершені сюди не потрапляють)
      withData((data) => {
        const list = document.getElementById('home-tournaments');
        if (!list) return;
        const now = new Date();
        const { upcoming } = SCHEDULE.split(data.tournaments, now);
        list.replaceChildren(...(upcoming.length
          ? upcoming.slice(0, 2).map((t) => upcomingCard(t, data.games, now))
          : [emptyCard('Нові турніри з’являться найближчим часом — стеж за оновленнями.')]));
      });
    },

    // ================= КАТАЛОГ: фільтри, пошук і сортування =================
    catalog() {
      const form = document.getElementById('filters');
      const grid = document.getElementById('games-grid');

      // ---------- Рендеринг карток з data.json (DOM) ----------
      // Клонуємо <template id="game-card-template"> і заповнюємо поля: текст — textContent, адреси — setAttribute.
      // Дані для фільтрів записуються в data-атрибути <li>, тож фільтрація далі працює з DOM без нових запитів.
      const template = document.getElementById('game-card-template');
      const fragment = document.createDocumentFragment(); // усі картки додаються в DOM за один раз — одне перемальовування
      [...DATA.games].sort((a, b) => b.rating - a.rating).forEach((g) => {
        const item = template.content.firstElementChild.cloneNode(true);
        Object.assign(item.dataset, { name: g.name, genre: g.genre, pmin: g.pmin, pmax: g.pmax, price: g.price, rating: g.rating });
        const img = item.querySelector('[data-slot="img"]');
        img.src = g.img;
        if (g.srcset) {
          img.srcset = g.srcset;
          img.sizes = '(min-width: 1024px) 400px, (min-width: 640px) 50vw, 100vw';
        }
        img.alt = g.alt;
        img.width = g.w;
        img.height = g.h;
        img.title = `Зображення: ${g.author}, ${g.license}`;
        item.querySelector('[data-slot="meta"]').textContent = `${g.genre} · ${g.players} гравців`;
        const link = item.querySelector('[data-slot="link"]');
        link.textContent = g.name;
        link.href = `game.html?id=${encodeURIComponent(g.id)}`;
        item.querySelector('[data-slot="price"]').textContent = `${g.price} ₴/день`;
        // унікальне ім'я для View Transitions: картка плавно «переїжджає» на нове місце під час фільтрації й сортування
        item.style.viewTransitionName = `game-${g.id}`;
        fragment.appendChild(item);
      });
      grid.replaceChildren(fragment); // прибирає заглушки-«скелетони» і вставляє картки
      grid.setAttribute('aria-busy', 'false');

      const cards = Array.from(grid.children);
      const count = document.getElementById('games-count');
      const empty = document.getElementById('games-empty');
      const search = document.getElementById('game-search');
      const sort = document.getElementById('game-sort');

      // жанр з адреси (catalog.html?genre=Партійна) — попередньо відмічаємо
      const genreParam = params.get('genre');
      if (genreParam) {
        form.querySelectorAll('input[name="genre"]').forEach((box) => {
          box.checked = box.value === genreParam;
        });
      }

      const checked = (name) => Array.from(form.querySelectorAll(`input[name="${name}"]:checked`)).map((box) => box.value);

      const playersMatch = (card, ranges) => ranges.length === 0 || ranges.some((range) => {
        const [from, to] = range.split('-').map(Number);
        const min = Number(card.dataset.pmin);
        const max = Number(card.dataset.pmax);
        return max >= from && min <= (to || 99); // діапазони перетинаються
      });

      const priceMatch = (card, ranges) => ranges.length === 0 || ranges.some((range) => {
        const [from, to] = range.split('-').map(Number);
        const price = Number(card.dataset.price);
        return price > from && price <= (to || Infinity);
      });

      function apply() {
        const genres = checked('genre');
        const players = checked('players');
        const prices = checked('price');
        const query = search.value.trim().toLowerCase();
        let shown = 0;

        cards.forEach((card) => {
          const visible = (genres.length === 0 || genres.includes(card.dataset.genre))
            && playersMatch(card, players)
            && priceMatch(card, prices)
            && card.dataset.name.toLowerCase().includes(query);
          card.hidden = !visible;
          if (visible) shown += 1;
        });

        // сортування: переставляємо вузли в сітці
        const order = sort.value;
        cards.slice().sort((a, b) => {
          if (order === 'cheap') return a.dataset.price - b.dataset.price;
          if (order === 'expensive') return b.dataset.price - a.dataset.price;
          return b.dataset.rating - a.dataset.rating;
        }).forEach((card) => grid.appendChild(card));

        count.textContent = `Показано ${shown} з ${cards.length} ігор`;
        empty.hidden = shown !== 0;
      }

      // зміни фільтрів і сортування — з плавною анімацією карток (View Transitions API, js/motion.js)
      const smoothApply = () => smooth(apply);
      form.addEventListener('change', smoothApply);
      search.addEventListener('input', apply); // під час набору тексту без анімації — щоб не «смикалось» на кожну літеру
      sort.addEventListener('change', smoothApply);
      form.addEventListener('reset', () => {
        search.value = ''; // поле пошуку стоїть поза формою, тому очищаємо його окремо
        setTimeout(smoothApply, 0); // чекаємо, доки браузер скине чекбокси
      });
      document.getElementById('reset-filters').addEventListener('click', () => {
        form.reset();
        search.value = '';
      });
      apply();
    },

    // ================= СТОРІНКА ГРИ =================
    game() {
      const g = game(params.get('id'));
      document.title = `${g.name} — оренда гри | Шах і Мат`;
      fill({
        name: g.name, genre: g.genre, players: `${g.players} гравців`, playersShort: g.players, time: g.time,
        price: `${g.price} ₴/день*`, priceShort: `${g.price} ₴/день`, rating: `${g.rating} / 5`, copies: String(g.copies),
        desc: g.desc, author: g.author, license: g.license,
      });
      const img = document.getElementById('game-photo');
      // srcset замінюємо разом із src: інакше браузер і далі обирав би з srcset фото гри, вписаної в HTML за замовчуванням
      img.srcset = g.srcset || '';
      img.sizes = '(min-width: 1024px) 45vw, 100vw';
      img.src = g.img;
      img.alt = g.alt;
      img.width = g.w;
      img.height = g.h;
      img.title = `Зображення: ${g.author}, ${g.license}`;
      document.getElementById('photo-source').href = g.src;
      links({ game: g.id, genre: g.genre });

      // схожі ігри того самого жанру (до трьох)
      const similar = document.getElementById('similar');
      DATA.games.filter((item) => item.genre === g.genre && item.id !== g.id).slice(0, 3).forEach((item) => {
        const link = document.createElement('a');
        link.href = `game.html?id=${item.id}`;
        link.className = 'group flex items-center gap-4 rounded-2xl border border-line bg-surface p-3 transition duration-300 hover:-translate-y-1 hover:border-secondary/60 hover:shadow-neon-cyan';
        const photo = document.createElement('img');
        photo.src = item.img;
        photo.alt = '';
        photo.loading = 'lazy';
        photo.className = 'h-16 w-20 shrink-0 rounded-lg object-cover';
        const text = document.createElement('span');
        text.className = 'flex flex-col';
        const name = document.createElement('strong');
        name.className = 'text-lg transition group-hover:text-secondary';
        name.textContent = item.name;
        const price = document.createElement('span');
        price.className = 'text-sm text-muted';
        price.textContent = `${item.price} ₴/день · ${item.players} гравців`;
        text.append(name, price);
        link.append(photo, text);
        similar.appendChild(link);
      });
      document.getElementById('similar-block').hidden = similar.children.length === 0;
    },

    // ================= БРОНЮВАННЯ + КАЛЬКУЛЯТОР ВАРТОСТІ =================
    booking() {
      const g = game(params.get('id'));
      const o = owner(params.get('owner'));
      const form = document.getElementById('booking-form');
      const date = document.getElementById('book-date');
      const days = document.getElementById('book-days');
      const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      date.min = today;
      date.value = today;

      fill({ name: g.name, owner: o.name });
      links({ game: g.id, owner: o.id });

      function recalc() {
        const n = Number(days.value);
        fill({ period: daysText(n), formula: `Разом (${g.price} ₴ × ${daysText(n)})`, total: `${money(g.price * n)}*` });
      }
      days.addEventListener('change', recalc);
      recalc();

      // Контакти орендаря: власник має знати, кому й де віддати гру (доопрацювання після захисту)
      const fields = {
        date,
        renter: document.getElementById('book-name'),
        contact: document.getElementById('book-contact'),
      };
      const rules = {
        date(value) {
          if (!value) return 'Оберіть дату отримання.';
          return value < today ? 'Дата не може бути в минулому.' : '';
        },
        renter: fullNameError,
        contact: (value) => contactError(value, 'власник'),
      };

      bindValidation(form, {
        fields,
        rules,
        normalize: { contact: normalizeContact, renter: normalizeName },
        onValid: () => {
          // Код бронювання: його називають власнику під час зустрічі, щоб він знав, що віддає гру саме вам
          const code = `ШМ-${String(Math.floor(1000 + Math.random() * 9000))}`;
          const note = document.getElementById('book-note').value.trim().slice(0, 80);
          // Ім'я й контакт — особисті дані, тому не в адресі сторінки, а в sessionStorage (живе до закриття вкладки)
          try {
            sessionStorage.setItem('shm-booking', JSON.stringify({
              code, game: g.id, renter: fields.renter.value, contact: fields.contact.value, note,
            }));
          } catch (error) {
            /* сховище недоступне — на сторінці підтвердження просто не буде рядка з вашими контактами */
          }
          const query = new URLSearchParams({
            id: g.id, owner: o.id, date: date.value, time: form.time.value, days: days.value, place: form.place.value, code,
          });
          window.location.href = `rent-confirmed.html?${query}`;
        },
      });
    },

    // ================= ОРЕНДУ ПІДТВЕРДЖЕНО: контакти для зустрічі =================
    'rent-confirmed'() {
      const g = game(params.get('id'));
      const o = owner(params.get('owner'));
      const n = Math.min(Math.max(Number(params.get('days')) || 1, 1), 30);
      const dateIso = /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') || '') ? params.get('date') : null;
      const time = /^\d{2}:\d{2}$/.test(params.get('time') || '') ? params.get('time') : '18:30';
      const place = params.get('place') || 'Гуртожиток №4, вестибюль';
      const code = /^ШМ-\d{4}$/.test(params.get('code') || '') ? params.get('code') : 'ШМ-0000';

      // дата повернення = дата отримання + кількість днів
      const start = dateIso ? new Date(`${dateIso}T00:00`) : new Date();
      const back = new Date(start.getFullYear(), start.getMonth(), start.getDate() + n);
      const pad = (x) => String(x).padStart(2, '0');
      const backText = `${pad(back.getDate())}.${pad(back.getMonth() + 1)}.${back.getFullYear()}`;

      fill({
        name: g.name, owner: o.name,
        when: `${formatDate(dateIso)}, ${time}`,
        place, period: daysText(n), total: `${money(g.price * n)}*`,
        code, returnBy: `${backText}, ${time}`,
        ownerInitials: o.initials || o.name.slice(0, 1), ownerName: o.name,
        ownerPlace: `${o.place}${o.room ? `, ${o.room}` : ''}`,
        ownerRating: `★ ${o.rating}`,
        phone: o.phone || '—', telegram: o.telegram || '—',
      });

      // Посилання для зв'язку з власником: дзвінок і Telegram
      const phoneLink = document.getElementById('owner-phone');
      if (o.phone) phoneLink.href = `tel:${o.phone.replace(/\s/g, '')}`;
      const tgLink = document.getElementById('owner-telegram');
      if (o.telegram) tgLink.href = `https://t.me/${o.telegram.replace(/^@/, '')}`;

      // Контакти орендаря — з sessionStorage (лише якщо це те саме бронювання)
      let booking = null;
      try {
        booking = JSON.parse(sessionStorage.getItem('shm-booking') || 'null');
      } catch (error) {
        booking = null;
      }
      if (booking && booking.code === code) {
        fill({ renter: `${booking.renter} · ${booking.contact}` });
        document.getElementById('renter-row').hidden = false;
        if (booking.note) {
          fill({ renterNote: booking.note });
          document.getElementById('renter-note-row').hidden = false;
        }
      }

      // Копіювання контактів власника одним натисканням (Clipboard API)
      const copyButton = document.getElementById('copy-contacts');
      copyButton.addEventListener('click', async () => {
        const text = `${o.name}: ${o.phone}, Telegram ${o.telegram}. Зустріч: ${place}, ${formatDate(dateIso)} о ${time}. Код ${code}.`;
        try {
          await navigator.clipboard.writeText(text);
          notice('action-notice', 'Контакти власника скопійовано — можна вставити в нотатки чи месенджер.');
        } catch (error) {
          notice('action-notice', text); // буфер обміну недоступний — показуємо текст, щоб його можна було виділити
        }
      });

      // Подія в календар (.ics): файл створюється в браузері, без сервера
      document.getElementById('add-calendar').addEventListener('click', () => {
        const [y, m, d] = (dateIso || new Date().toISOString().slice(0, 10)).split('-');
        const [hh, mm] = time.split(':');
        const stamp = `${y}${m}${d}T${hh}${mm}00`;
        const endH = pad(Math.min(Number(hh) + 1, 23));
        const ics = [
          'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Shakh i Mat//UA', 'BEGIN:VEVENT',
          `UID:${code}-${Date.now()}@shakh-i-mat`, `DTSTAMP:${stamp}`,
          `DTSTART:${stamp}`, `DTEND:${y}${m}${d}T${endH}${mm}00`,
          `SUMMARY:Отримати гру «${g.name}» (${code})`,
          `LOCATION:${place}`,
          `DESCRIPTION:Власник: ${o.name}\\, ${o.phone}\\, Telegram ${o.telegram}. Повернути до ${backText}.`,
          'END:VEVENT', 'END:VCALENDAR',
        ].join('\r\n');
        const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
        const link = el('a');
        link.href = url;
        link.download = `shakh-i-mat-${code}.ics`;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
    },

    // ================= ГРА НЕДОСТУПНА =================
    'rent-unavailable'() {
      const g = game(params.get('id'));
      fill({ name: g.name });
      links({ game: g.id, genre: g.genre, owner: DATA.owners[0].id });
    },

    // ================= ТУРНІРИ: вкладки «Майбутні / Минулі» =================
    tournaments() {
      const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
      function select(tab) {
        tabs.forEach((item) => {
          const active = item === tab;
          item.setAttribute('aria-selected', String(active));
          item.tabIndex = active ? 0 : -1;
          document.getElementById(item.getAttribute('aria-controls')).hidden = !active;
        });
      }
      // перемикання вкладок — з плавним переходом (View Transitions API, js/motion.js)
      const smoothSelect = (tab) => smooth(() => select(tab));
      tabs.forEach((tab, index) => {
        tab.addEventListener('click', () => smoothSelect(tab));
        // стрілки ← → перемикають вкладки (патерн WAI-ARIA Tabs)
        tab.addEventListener('keydown', (event) => {
          if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
          const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
          smoothSelect(next);
          next.focus();
        });
      });

      // Списки будуються з data.json за датою: завершені турніри автоматично переходять у «Минулі результати»
      withData((data) => {
        const now = new Date();
        const { upcoming, past } = SCHEDULE.split(data.tournaments, now);
        document.getElementById('upcoming-list').replaceChildren(...(upcoming.length
          ? upcoming.map((t) => upcomingCard(t, data.games, now))
          : [emptyCard('Найближчих турнірів поки немає — нові з’являться тут.')]));
        document.getElementById('past-list').replaceChildren(...past.map(pastCard));
        fill({ upcomingCount: String(upcoming.length), pastCount: String(past.length) });

        // «Турнір місяця» — найближчий турнір, на який ще можна зареєструватися
        const featured = upcoming.find((t) => SCHEDULE.status(t, now) === 'open') || upcoming[0];
        const box = document.getElementById('featured');
        if (!featured) {
          box.hidden = true;
          return;
        }
        const st = SCHEDULE.status(featured, now);
        const title = box.querySelector('[data-featured="title"]');
        title.textContent = featured.title;
        title.href = `tournament.html?id=${encodeURIComponent(featured.id)}`;
        box.querySelector('[data-featured="desc"]').textContent = featured.desc;
        const date = box.querySelector('[data-featured="date"]');
        date.textContent = featured.dateText;
        date.dateTime = `${featured.date}T${featured.timeText}`;
        box.querySelector('[data-featured="countdown"]').textContent = SCHEDULE.countdown(featured, now);
        box.querySelector('[data-featured="prize"]').textContent = money(featured.prize);
        box.querySelector('[data-featured="seats"]').textContent = `${freeSeats(featured)} / ${featured.seats}`;
        const action = statusAction(featured, st, false);
        if (st === 'open') action.className = action.className.replace('px-7 py-3 text-lg', 'px-6 py-4 text-lg sm:px-10 sm:text-xl');
        box.querySelector('[data-featured="action"]').replaceWith(action);
        action.dataset.featured = 'action';
      });
    },

    // ================= ДЕТАЛІ ТУРНІРУ =================
    tournament() {
      const t = tournament(params.get('id'));
      document.title = `${t.title} | Шах і Мат`;
      const free = freeSeats(t);
      fill({
        title: t.title, desc: t.desc, date: t.dateText, time: t.timeText, prize: `${money(t.prize)}*`, place: t.place,
        seats: `${free} / ${t.seats}`, more: `+ ще ${Math.max(t.taken - 5, 0)} учасників`,
      });
      const register = document.getElementById('register-link');
      register.href = free === 0 ? `tournament-full.html?id=${t.id}` : `tournament-register.html?id=${t.id}`;
      register.textContent = free === 0 ? 'Місць немає — що далі?' : 'Зареєструватися';

      // Стан за датою: зворотний відлік, а для закритих і завершених турнірів — неактивна кнопка й пояснення
      if (!SCHEDULE) return;
      const st = SCHEDULE.status(t);
      fill({ countdown: SCHEDULE.countdown(t) });
      const note = document.getElementById('t-status');
      const notes = {
        closed: 'Реєстрацію закрито: вона закривається за добу до початку турніру. Приходь уболівати!',
        live: 'Турнір триває просто зараз — реєстрацію закрито.',
        finished: t.winner ? `Турнір завершено. Переможець — ${t.winner}. Вітаємо!` : 'Турнір завершено. Підсумки з’являться незабаром.',
      };
      if (notes[st]) {
        note.textContent = notes[st];
        note.hidden = false;
        note.classList.toggle('status-note--done', st === 'finished');
        const off = statusAction(t, st === 'finished' ? 'closed' : st, false);
        if (st === 'finished') off.textContent = 'Турнір завершено';
        off.classList.add('mt-8');
        off.id = 'register-link';
        register.replaceWith(off);
        if (st === 'finished') {
          fill({ seatsLabel: 'Учасників', seats: `${t.taken}` });
          const upcomingLink = document.getElementById('upcoming-link');
          if (upcomingLink) upcomingLink.hidden = false;
        }
      }
    },

    // ================= РЕЄСТРАЦІЯ НА ТУРНІР =================
    'tournament-register'() {
      const t = tournament(params.get('id'));
      // Реєстрацію закрито (менше доби до початку, турнір триває або вже завершився) — форму не показуємо
      const st = SCHEDULE ? SCHEDULE.status(t) : 'open';
      if (st === 'closed' || st === 'live' || st === 'finished') {
        fill({ subtitle: `${t.title} · ${t.dateText} · ${t.place}` });
        links({ id: t.id });
        document.getElementById('register-area').hidden = true;
        document.getElementById('reg-closed-text').textContent = st === 'finished'
          ? 'Цей турнір уже завершився. Подивись найближчі турніри — там є вільні місця.'
          : 'Реєстрація на цей турнір закрита: вона закривається за добу до початку. Обери інший турнір.';
        document.getElementById('reg-closed').hidden = false;
        return;
      }
      if (freeSeats(t) === 0) {
        window.location.replace(`tournament-full.html?id=${t.id}`);
        return;
      }
      fill({ subtitle: `${t.title} · ${t.dateText} · ${t.place}`, seats: `Є вільні місця: ${freeSeats(t)} з ${t.seats}` });
      links({ id: t.id });
      const form = document.getElementById('register-form');
      const fields = {
        name: document.getElementById('reg-name'),
        dorm: document.getElementById('reg-dorm'),
        contact: document.getElementById('reg-contact'),
        agree: document.getElementById('reg-agree'),
      };

      // ---------- Правила перевірки (регулярні вирази й нормалізація — у спільних функціях угорі файлу) ----------
      const DORMS = Array.from(fields.dorm.options, (option) => option.value);

      // Кожна функція повертає текст помилки або '' (поле коректне)
      const rules = {
        name: fullNameError,
        dorm(value) {
          return DORMS.includes(value) ? '' : 'Оберіть гуртожиток зі списку.';
        },
        contact: (value) => contactError(value, 'організатор'),
        agree(_, field) {
          return field.checked ? '' : 'Потрібна згода з правилами участі.';
        },
      };

      bindValidation(form, {
        fields,
        rules,
        normalize: { contact: normalizeContact, name: normalizeName },
        onValid: () => {
          window.location.href = `tournament-confirmed.html?id=${t.id}`;
        },
      });
    },

    'tournament-confirmed'() {
      const t = tournament(params.get('id'));
      fill({ title: t.title, when: `${t.dateText}, ${t.timeText}`, place: t.place });
    },

    'tournament-full'() {
      const t = tournament(params.get('id'));
      fill({ title: t.title, seats: `Усі ${t.seats} місць на цей турнір уже зайняті.` });
    },

    // ================= МАТЧИНГ: фільтри суперників =================
    matching() {
      const form = document.getElementById('match-filters');
      const items = Array.from(document.querySelectorAll('#players > li'));
      const count = document.getElementById('players-count');
      const empty = document.getElementById('players-empty');

      // попередні значення з адреси (напр. після сторінки «Немає гравців»)
      ['game', 'level', 'time', 'dorm'].forEach((name) => {
        if (params.has(name)) form.elements[name].value = params.get(name);
      });

      function apply() {
        const f = Object.fromEntries(new FormData(form));
        let shown = 0;
        items.forEach((item) => {
          const visible = (f.game === 'any' || item.dataset.games.split(' ').includes(f.game))
            && (f.level === 'any' || item.dataset.level === f.level)
            && (f.time === 'any' || item.dataset.time === f.time)
            && (f.dorm === 'any' || item.dataset.dorm === f.dorm);
          item.hidden = !visible;
          if (visible) shown += 1;
          // у посилання «Запросити» передаємо вибрану гру
          const invite = item.querySelector('a');
          const chosen = f.game === 'any' ? item.dataset.games.split(' ')[0] : f.game;
          invite.href = `match-invite.html?player=${item.dataset.id}&game=${chosen}`;
        });
        count.textContent = String(shown);
        empty.hidden = shown !== 0;
        return shown;
      }

      form.addEventListener('change', () => smooth(apply));
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (apply() === 0) {
          window.location.href = `match-no-players.html?${new URLSearchParams(new FormData(form))}`;
        } else {
          document.getElementById('players-title').scrollIntoView({ behavior: 'smooth' });
        }
      });
      apply();
    },

    // ================= ЗАПРОШЕННЯ НА ГРУ =================
    'match-invite'() {
      const p = player(params.get('player'));
      const form = document.getElementById('invite-form');
      fill({
        initials: p.initials, playerName: p.name, rating: `${p.rating} / 5`, level: p.level,
        favs: p.games.map((id) => game(id).name).join(', '), place: p.place, time: p.timeText,
      });
      const gameId = params.get('game');
      if (gameId && form.elements.game.querySelector(`option[value="${CSS.escape(gameId)}"]`)) {
        form.elements.game.value = gameId;
      } else {
        form.elements.game.value = p.games[0];
      }
      form.elements.level.value = p.level;
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        const query = new URLSearchParams({
          player: p.id, game: form.elements.game.value, when: form.elements.when.value, where: form.elements.where.value,
        });
        window.location.href = `match-confirmed.html?${query}`;
      });
    },

    'match-confirmed'() {
      const p = player(params.get('player'));
      fill({
        playerName: p.name, gameName: game(params.get('game') || p.games[0]).name,
        when: params.get('when') || 'Сьогодні, 19:00', where: params.get('where') || p.place,
        status: `${p.name} — підтверджено`,
      });
    },

    'match-no-players'() {
      const query = new URLSearchParams(params);
      const make = (changes) => {
        const next = new URLSearchParams(query);
        Object.entries(changes).forEach(([key, value]) => next.set(key, value));
        return `matching.html?${next}`;
      };
      document.getElementById('wider-place').href = make({ dorm: 'any' });
      document.getElementById('other-time').href = make({ time: 'any' });
      document.getElementById('any-level').href = make({ level: 'any' });
    },

    // ================= ВХІД І РЕЄСТРАЦІЯ (демо без сервера) =================
    login() { authForm('auth-form', 'Вхід виконано (демо): акаунти ще не підключені до сервера.'); },
    register() { authForm('auth-form', 'Акаунт створено (демо): дані нікуди не надсилаються.'); },
  };

  function authForm(id, message) {
    const form = document.getElementById(id);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      notice('auth-notice', message);
      form.reset();
    });
  }

  // Сторінки, які показують дані з data.json
  const NEEDS_DATA = new Set(['catalog', 'game', 'booking', 'rent-confirmed', 'rent-unavailable', 'tournament',
    'tournament-register', 'tournament-confirmed', 'tournament-full', 'match-invite', 'match-confirmed']);

  // Повідомлення, якщо data.json не завантажився (немає мережі, файл пошкоджено, сайт відкрито як file://)
  function showDataError() {
    const text = 'Не вдалося завантажити дані про ігри й турніри. Перевірте з’єднання з інтернетом і оновіть сторінку.';
    let box = document.getElementById('data-error');
    if (!box) {
      box = document.createElement('p');
      box.id = 'data-error';
      box.setAttribute('role', 'alert');
      box.className = 'mb-6 rounded-2xl border border-danger/50 bg-danger/10 p-4 text-center font-semibold text-danger';
      const main = document.getElementById('main');
      if (main) main.prepend(box);
    }
    box.textContent = text;
    box.hidden = false;
    // заглушки каталогу більше не потрібні
    document.querySelectorAll('[data-skeleton]').forEach((node) => node.remove());
    const grid = document.getElementById('games-grid');
    if (grid) grid.setAttribute('aria-busy', 'false');
    const count = document.getElementById('games-count');
    if (count) count.textContent = 'Дані недоступні';
  }

  async function start() {
    if (!modules[page]) return;
    if (NEEDS_DATA.has(page)) {
      try {
        DATA = await loadData();
      } catch (error) {
        console.error('[data.json]', error.message);
        showDataError();
        return;
      }
    }
    modules[page]();
  }

  start();
})();
