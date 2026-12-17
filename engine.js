/* Механика — движок: генераторы задач, физика лабораторных, погрешности.
   Чистые функции без DOM: работают и в браузере (window.ENGINE), и в Node (тесты). */
(function (root) {
  'use strict';

  // Перевод строк: L('казахский текст {0}', a) — из i18n.js; в Node (тесты) — запасной вариант без перевода
  var L = root.L || function (s) { var a = arguments; return a.length < 2 ? s : s.replace(/\{(\d)\}/g, function (m, i) { var v = a[+i + 1]; return v === undefined ? m : String(v); }); };
  // Десятичный разделитель: в английском — точка, иначе запятая
  var DEC = (root.I18N && root.I18N.lang === 'en') ? '.' : ',';

  // ---------- Случайные числа (с зерном, чтобы тесты были воспроизводимы) ----------
  function makeRng(seed) {
    var s = (seed === undefined ? Math.floor(Math.random() * 2147483647) : seed) >>> 0;
    function next() { // mulberry32
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    return {
      next: next,
      pick: function (arr) { return arr[Math.floor(next() * arr.length)]; },
      int: function (a, b) { return a + Math.floor(next() * (b - a + 1)); },
      // нормальное распределение (Бокс–Мюллер)
      normal: function () {
        var u = 1 - next(), v = next();
        return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
      },
      shuffle: function (arr) {
        var a = arr.slice();
        for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(next() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
        return a;
      }
    };
  }

  var PI = Math.PI;
  var G = 9.8; // в задачах g = 9,8 м/с² (как в методичке)

  // ---------- Числа: формат с запятой и проверка ответа ----------
  function roundSig(x, sig) {
    if (x === 0 || !isFinite(x)) return x;
    var d = Math.ceil(Math.log10(Math.abs(x)));
    var p = sig - d;
    var m = Math.pow(10, p);
    return Math.round(x * m) / m;
  }
  function fmt(x, sig) {
    if (typeof x !== 'number' || !isFinite(x)) return String(x);
    var r = roundSig(x, sig || 3);
    var s = String(r);
    if (Math.abs(r) >= 1e6 || (Math.abs(r) < 1e-4 && r !== 0)) s = r.toExponential(2);
    return s.replace('.', DEC);
  }
  function fixed(x, n) { return x.toFixed(n).replace('.', DEC); }
  function parseNum(str) {
    if (typeof str === 'number') return str;
    if (str === null || str === undefined) return NaN;
    var s = String(str).trim().replace(/\s+/g, '').replace(',', '.').replace('−', '-');
    // разрешаем запись вида 3,2e-3 или 3,2·10^-3
    s = s.replace(/[·x×\*]10\^?\(?(-?\d+)\)?$/, 'e$1');
    if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return NaN;
    return parseFloat(s);
  }
  // относительный допуск rel (по умолчанию 2 %) и абсолютный abs (для чисел около нуля)
  function check(user, expected, rel, abs) {
    var u = parseNum(user);
    if (!isFinite(u)) return false;
    rel = rel === undefined ? 0.02 : rel;
    abs = abs || 0;
    return Math.abs(u - expected) <= Math.max(rel * Math.abs(expected), abs);
  }

  // ---------- Статистика (как в тетради: Δ = среднее |<x> − xi|) ----------
  function mean(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s / a.length; }
  function errors(a) {
    var m = mean(a);
    var d = a.map(function (x) { return Math.abs(m - x); });
    var dm = mean(d);
    return { mean: m, deltas: d, delta: dm, eps: m === 0 ? 0 : dm / Math.abs(m) * 100 };
  }
  // прямая через начало координат y = s·x (МНК)
  function fitOrigin(xs, ys) {
    var sxy = 0, sxx = 0;
    for (var i = 0; i < xs.length; i++) { sxy += xs[i] * ys[i]; sxx += xs[i] * xs[i]; }
    return sxy / sxx;
  }
  // прямая y = a·x + b (МНК)
  function fitLine(xs, ys) {
    var n = xs.length, mx = mean(xs), my = mean(ys), sxy = 0, sxx = 0;
    for (var i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) * (xs[i] - mx); }
    var a = sxy / sxx;
    return { a: a, b: my - a * mx };
  }

  // ---------- Генераторы задач ----------
  // Каждый шаблон: {id, world, title, source, status, gen(rng) -> {text, answers[], hints[], steps[]}}
  // answers: [{key, label, unit, value, rel}]
  var PROBLEMS = [];
  function P(def) { PROBLEMS.push(def); }

  var PHI = [
    { v: 0, t: '0' }, { v: PI / 6, t: 'π/6' }, { v: PI / 4, t: 'π/4' },
    { v: PI / 3, t: 'π/3' }, { v: PI / 2, t: 'π/2' }
  ];

  // --- Мир 6: Тербелістер мен толқындар ---
  P({
    id: 'w6-math-period', world: 6, title: L('Математикалық маятниктің периоды'),
    source: L('Дәріс 8; конспект 13.10.26'), status: 'ok',
    gen: function (r) {
      var Lval = r.pick([0.25, 0.4, 0.5, 0.64, 0.8, 1, 1.2, 1.6, 2, 2.5]);
      var T = 2 * PI * Math.sqrt(Lval / G), nu = 1 / T;
      return {
        text: L('Математикалық маятниктің жібінің ұзындығы l = {0} м. Тербеліс периоды T мен жиілігі ν-ді табыңыз (g = 9,8 м/с²).', fmt(Lval)),
        answers: [
          { key: 'T', label: 'T', unit: L('с'), value: T },
          { key: 'nu', label: 'ν', unit: L('Гц'), value: nu }
        ],
        hints: [L('Математикалық маятниктің периоды: T = 2π√(l/g).'), L('Жиілік – периодқа кері шама: ν = 1/T.')],
        steps: [
          L('T = 2π√(l/g) = 2·3,14·√({0}/9,8) ≈ {1} с', fmt(Lval), fmt(T)),
          L('ν = 1/T = 1/{0} ≈ {1} Гц', fmt(T), fmt(nu))
        ]
      };
    }
  });

  P({
    id: 'w6-math-g', world: 6, title: L('Маятник арқылы g-ны табу'),
    source: L('Зертханалық №2 (Лабораторка берілгені.pdf)'), status: 'ok',
    gen: function (r) {
      var Lval = r.pick([0.3, 0.4, 0.5, 0.6, 0.75, 0.9, 1.0]);
      var N = r.pick([10, 20, 30]);
      var t = Math.round(N * 2 * PI * Math.sqrt(Lval / 9.81) * 100) / 100; // секундомер 0,01 с
      var T = t / N, g = 4 * PI * PI * Lval / (T * T);
      return {
        text: L('Ұзындығы l = {0} м маятник {1} толық тербелісті t = {2} с ішінде жасады. Периодты және еркін түсу үдеуін g табыңыз.', fmt(Lval), N, fixed(t, 2)),
        answers: [
          { key: 'T', label: 'T', unit: L('с'), value: T, rel: 0.01 },
          { key: 'g', label: 'g', unit: L('м/с²'), value: g, rel: 0.015 }
        ],
        hints: [L('Период – бір толық тербелістің уақыты: T = t/N.'), L('T = 2π√(l/g) формуласынан g = 4π²l/T².')],
        steps: [
          L('T = t/N = {0}/{1} = {2} с', fixed(t, 2), N, fmt(T, 4)),
          L('g = 4π²l/T² = 4·9,87·{0}/{1}² ≈ {2} м/с²', fmt(Lval), fmt(T, 4), fmt(g))
        ]
      };
    }
  });

  P({
    id: 'w6-spring-period', world: 6, title: L('Серіппелі маятниктің периоды'),
    source: L('Дәріс 8; конспект 13.10.26'), status: 'ok',
    gen: function (r) {
      var m = r.pick([0.1, 0.2, 0.25, 0.4, 0.5, 1]);
      var k = r.pick([10, 20, 25, 40, 50, 100, 200]);
      var w = Math.sqrt(k / m), T = 2 * PI / w;
      return {
        text: L('Қатаңдығы k = {0} Н/м серіппеге m = {1} кг жүк ілінген. Циклдық жиілікті ω және тербеліс периодын T табыңыз.', k, fmt(m)),
        answers: [
          { key: 'w', label: 'ω', unit: L('рад/с'), value: w },
          { key: 'T', label: 'T', unit: L('с'), value: T }
        ],
        hints: [L('Серіппелі маятник: ω = √(k/m).'), 'T = 2π/ω = 2π√(m/k).'],
        steps: [
          L('ω = √(k/m) = √({0}/{1}) ≈ {2} рад/с', k, fmt(m), fmt(w)),
          L('T = 2π/ω = 6,28/{0} ≈ {1} с', fmt(w), fmt(T))
        ]
      };
    }
  });

  P({
    id: 'w6-spring-k', world: 6, title: L('Серіппенің қатаңдығын табу'),
    source: L('Конспект 13.10.26 (k = 4π²m/T²)'), status: 'ok',
    gen: function (r) {
      var m = r.pick([0.1, 0.2, 0.3, 0.5, 0.8, 1]);
      var T = r.pick([0.4, 0.5, 0.8, 1, 1.2, 1.5, 2]);
      var k = 4 * PI * PI * m / (T * T);
      return {
        text: L('Массасы m = {0} кг жүк серіппеде T = {1} с периодпен тербеледі. Серіппенің қатаңдығын k табыңыз.', fmt(m), fmt(T)),
        answers: [{ key: 'k', label: 'k', unit: L('Н/м'), value: k }],
        hints: [L('T = 2π√(m/k) формуласын k-ға қатысты шешіңіз.'), 'k = 4π²m/T².'],
        steps: [
          'T² = 4π²m/k  ⇒  k = 4π²m/T²',
          L('k = 4·9,87·{0}/{1}² ≈ {2} Н/м', fmt(m), fmt(T), fmt(k))
        ]
      };
    }
  });

  P({
    id: 'w6-harmonic', world: 6, title: L('Гармоникалық тербеліс: ω, v_max, a_max, k, E'),
    source: L('Конспект 13.10.26 (A = 0,5 м, T = 8 с есебі)'), status: 'ok',
    gen: function (r) {
      var A = r.pick([0.02, 0.05, 0.1, 0.2, 0.5]);
      var T = r.pick([2, 4, 6, 8, 10]);
      var m = r.pick([0.2, 0.5, 1, 2]);
      var w = 2 * PI / T, v = A * w, a = A * w * w, k = m * w * w, E = k * A * A / 2;
      return {
        text: L('Жүк x = A·sin(ωt + φ₀) заңы бойынша тербеледі: амплитудасы A = {0} м, периоды T = {1} с, массасы m = {2} кг. ω, v_max, a_max, k және толық энергия E-ні табыңыз.', fmt(A), T, fmt(m)),
        answers: [
          { key: 'w', label: 'ω', unit: L('рад/с'), value: w },
          { key: 'v', label: 'v_{max}', unit: L('м/с'), value: v },
          { key: 'a', label: 'a_{max}', unit: L('м/с²'), value: a },
          { key: 'k', label: 'k', unit: L('Н/м'), value: k },
          { key: 'E', label: 'E', unit: L('Дж'), value: E }
        ],
        hints: ['ω = 2π/T.', 'v_max = Aω, a_max = Aω².', 'k = mω², E = kA²/2.'],
        steps: [
          L('ω = 2π/T = 2π/{0} ≈ {1} рад/с', T, fmt(w)),
          L('v_max = Aω = {0}·{1} ≈ {2} м/с', fmt(A), fmt(w), fmt(v)),
          L('a_max = Aω² ≈ {0} м/с²', fmt(a)),
          L('k = mω² = {0}·{1}² ≈ {2} Н/м', fmt(m), fmt(w), fmt(k)),
          L('E = kA²/2 ≈ {0} Дж', fmt(E))
        ]
      };
    }
  });

  P({
    id: 'w6-springs', world: 6, title: L('Серіппелерді тізбектей және параллель қосу'),
    source: L('Конспект 06.10.26 және 13.10.26'), status: 'ok',
    gen: function (r) {
      var k1 = r.pick([20, 30, 40, 60, 100]);
      var k2 = r.pick([20, 40, 50, 60, 150]);
      var m = r.pick([0.2, 0.5, 1]);
      var ks = k1 * k2 / (k1 + k2), kp = k1 + k2;
      var Ts = 2 * PI * Math.sqrt(m / ks), Tp = 2 * PI * Math.sqrt(m / kp);
      return {
        text: L('Қатаңдықтары k₁ = {0} Н/м және k₂ = {1} Н/м екі серіппеге m = {2} кг жүк ілінген. Серіппелер а) тізбектей, ә) параллель қосылғандағы тербеліс периодтарын табыңыз.', k1, k2, fmt(m)),
        answers: [
          { key: 'Ts', label: L('T (тізбектей)'), unit: L('с'), value: Ts },
          { key: 'Tp', label: L('T (параллель)'), unit: L('с'), value: Tp }
        ],
        hints: [L('Тізбектей: 1/k = 1/k₁ + 1/k₂, яғни k = k₁k₂/(k₁+k₂).'), L('Параллель: k = k₁ + k₂. Сосын T = 2π√(m/k).')],
        steps: [
          L('Тізбектей: k = {0}·{1}/({2}+{3}) ≈ {4} Н/м, T = 2π√(m/k) ≈ {5} с', k1, k2, k1, k2, fmt(ks), fmt(Ts)),
          L('Параллель: k = {0}+{1} = {2} Н/м, T ≈ {3} с', k1, k2, kp, fmt(Tp))
        ]
      };
    }
  });

  P({
    id: 'w6-x-at-t', world: 6, title: L('Берілген уақыттағы ығысу'),
    source: L('Конспект 13.10.26'), status: 'ok',
    gen: function (r) {
      var A = r.pick([2, 4, 5, 6, 10]); // см
      var T = r.pick([2, 4, 6, 12]);
      var ph = r.pick(PHI);
      var t = r.pick([0.5, 1, 1.5, 2, 3]);
      var w = 2 * PI / T, x = A * Math.sin(w * t + ph.v), v = A * w * Math.cos(w * t + ph.v);
      return {
        text: L('Нүкте x = A·sin(ωt + φ₀) заңымен тербеледі: A = {0} см, T = {1} с, φ₀ = {2}. t = {3} с мезеттегі ығысу x пен жылдамдық v-ны табыңыз.', A, T, ph.t, fmt(t)),
        answers: [
          { key: 'x', label: 'x', unit: L('см'), value: x, rel: 0.02, abs: 0.05 },
          { key: 'v', label: 'v', unit: L('см/с'), value: v, rel: 0.02, abs: 0.05 }
        ],
        hints: [L('ω = 2π/T. Фаза: ωt + φ₀ (радианмен).'), 'v = x\' = Aω·cos(ωt + φ₀).'],
        steps: [
          L('ω = 2π/{0} ≈ {1} рад/с; фаза ωt + φ₀ ≈ {2} рад', T, fmt(w), fmt(w * t + ph.v)),
          L('x = {0}·sin({1}) ≈ {2} см', A, fmt(w * t + ph.v), fmt(x)),
          L('v = Aω·cos({0}) ≈ {1} см/с', fmt(w * t + ph.v), fmt(v))
        ]
      };
    }
  });

  P({
    id: 'w6-energy-x', world: 6, title: L('Тербеліс энергиясы: Eп және Eк'),
    source: L('Конспект 13.10.26'), status: 'ok',
    gen: function (r) {
      var k = r.pick([20, 40, 50, 80, 100, 200]);
      var A = r.pick([0.05, 0.08, 0.1, 0.2]);
      var frac = r.pick([0.25, 0.4, 0.5, 0.6, 0.8]);
      var x = Math.round(A * frac * 1000) / 1000;
      var E = k * A * A / 2, Ep = k * x * x / 2, Ek = E - Ep;
      return {
        text: L('Қатаңдығы k = {0} Н/м серіппелі маятник A = {1} м амплитудамен тербеледі. Жүктің ығысуы x = {2} м болған мезеттегі потенциалдық Eп және кинетикалық Eк энергияларын табыңыз.', k, fmt(A), fmt(x)),
        answers: [
          { key: 'Ep', label: L('Eп'), unit: L('Дж'), value: Ep },
          { key: 'Ek', label: L('Eк'), unit: L('Дж'), value: Ek }
        ],
        hints: [L('Толық энергия тұрақты: E = kA²/2.'), L('Eп = kx²/2, Eк = E − Eп.')],
        steps: [
          L('E = kA²/2 = {0}·{1}²/2 = {2} Дж', k, fmt(A), fmt(E)),
          L('Eп = kx²/2 = {0} Дж', fmt(Ep)),
          L('Eк = E − Eп = {0} Дж', fmt(Ek))
        ]
      };
    }
  });

  P({
    id: 'w6-wave', world: 6, title: L('Толқын ұзындығы және толқындық сан'),
    source: L('Жалпы физика курсы (лекцияда жоқ)'), status: 'ok',
    gen: function (r) {
      var med = r.pick([{ n: L('ауада'), v: 340 }, { n: L('суда'), v: 1500 }, { n: L('жіп бойымен'), v: 12 }]);
      var nu = med.v === 12 ? r.pick([2, 4, 6, 8]) : r.pick([170, 340, 500, 680, 1000]);
      var lam = med.v / nu, k = 2 * PI / lam;
      return {
        text: L('Толқын {0} v = {1} м/с жылдамдықпен тарайды, жиілігі ν = {2} Гц. Толқын ұзындығын λ және толқындық санды k табыңыз.', med.n, med.v, nu),
        answers: [
          { key: 'lam', label: 'λ', unit: L('м'), value: lam },
          { key: 'k', label: 'k', unit: L('рад/м'), value: k }
        ],
        hints: [L('λ = v/ν (бір периодта толқын жүретін жол).'), L('Толқындық сан k = 2π/λ.')],
        steps: [
          L('λ = v/ν = {0}/{1} ≈ {2} м', med.v, nu, fmt(lam)),
          L('k = 2π/λ ≈ {0} рад/м', fmt(k))
        ]
      };
    }
  });

  P({
    id: 'w6-echo', world: 6, title: L('Жаңғырық: кедергіге дейінгі қашықтық'),
    source: L('Жалпы физика курсы (лекцияда жоқ)'), status: 'ok',
    gen: function (r) {
      var t = r.pick([0.4, 0.6, 1, 1.5, 2, 3, 4]);
      var v = 340, s = v * t / 2;
      return {
        text: L('Адам айқайлағаннан кейін жаңғырықты t = {0} с өткенде естіді. Дыбыстың ауадағы жылдамдығы v = 340 м/с. Кедергіге дейінгі қашықтықты s табыңыз.', fmt(t)),
        answers: [{ key: 's', label: 's', unit: L('м'), value: s }],
        hints: [L('Дыбыс кедергіге дейін барып, қайтып келеді – жолы 2s.'), 's = vt/2.'],
        steps: [L('2s = vt  ⇒  s = vt/2 = 340·{0}/2 = {1} м', fmt(t), fmt(s))]
      };
    }
  });

  // --- Мир 2: Динамика ---
  P({
    id: 'w2-friction-push', world: 2, title: L('Ньютонның II заңы: күш және үйкеліс'),
    source: L('Конспект 06.10.26 (F = ma, Fүйк = μmg)'), status: 'ok',
    gen: function (r) {
      var m = r.pick([2, 4, 5, 8, 10, 20]);
      var mu = r.pick([0.1, 0.2, 0.25, 0.3]);
      var F = Math.round(m * G * mu * r.pick([1.5, 2, 2.5, 3]));
      var Ff = mu * m * G, a = (F - Ff) / m;
      return {
        text: L('Массасы m = {0} кг жәшік горизонталь бетте F = {1} Н горизонталь күшпен тартылады. Үйкеліс коэффициенті μ = {2}. Үйкеліс күшін және жәшіктің үдеуін табыңыз (g = 9,8 м/с²).', m, F, fmt(mu)),
        answers: [
          { key: 'Ff', label: L('F_{үйк}'), unit: L('Н'), value: Ff },
          { key: 'a', label: 'a', unit: L('м/с²'), value: a }
        ],
        hints: [L('Горизонталь бетте N = mg, сондықтан Fүйк = μmg.'), L('Ox осі бойынша: ma = F − Fүйк.')],
        steps: [
          L('N = mg = {0}·9,8 = {1} Н;  Fүйк = μN = {2}·{3} = {4} Н', m, fmt(m * G), fmt(mu), fmt(m * G), fmt(Ff)),
          L('a = (F − Fүйк)/m = ({0} − {1})/{2} ≈ {3} м/с²', F, fmt(Ff), m, fmt(a))
        ]
      };
    }
  });

  P({
    id: 'w2-lift', world: 2, title: L('Лифттегі дененің салмағы'),
    source: L('Конспект 06.10.26 (P = m(g ± a))'), status: 'ok',
    gen: function (r) {
      var m = r.pick([50, 60, 70, 80]);
      var a = r.pick([0.5, 1, 1.5, 2, 2.5, 3]);
      var up = r.next() < 0.5;
      var P = m * (G + (up ? a : -a));
      return {
        text: up ? L('Массасы m = {0} кг адам лифтте тұр. Лифттің үдеуі a = {1} м/с² және ЖОҒАРЫ бағытталған. Адамның салмағын P және асқын салмақты n = P/(mg) табыңыз (g = 9,8 м/с²).', m, fmt(a))
          : L('Массасы m = {0} кг адам лифтте тұр. Лифттің үдеуі a = {1} м/с² және ТӨМЕН бағытталған. Адамның салмағын P және асқын салмақты n = P/(mg) табыңыз (g = 9,8 м/с²).', m, fmt(a)),
        answers: [
          { key: 'P', label: 'P', unit: L('Н'), value: P },
          { key: 'n', label: 'n', unit: '', value: P / (m * G) }
        ],
        hints: [L('Үдеу жоғары бағытталса P = m(g + a), төмен бағытталса P = m(g − a).'), L('Асқын салмақ n = P/(mg) – салмақтың mg-дан неше есе үлкен екенін көрсетеді.')],
        steps: [
          L('P = m(g {0} a) = {1}·(9,8 {2} {3}) = {4} Н', (up ? '+' : '−'), m, (up ? '+' : '−'), fmt(a), fmt(P)),
          'n = P/(mg) = ' + fmt(P) + '/' + fmt(m * G) + ' ≈ ' + fmt(P / (m * G))
        ]
      };
    }
  });

  P({
    id: 'w2-bridge', world: 2, title: L('Дөңес және ойыс көпір'),
    source: L('Конспект 06.10.26; УМК задачник (Fn = mv²/R)'), status: 'ok',
    gen: function (r) {
      var m = r.pick([1000, 1200, 1500, 2000]);
      var v = r.pick([10, 12, 15, 18, 20]);
      var R = r.pick([50, 60, 80, 100]);
      var convex = r.next() < 0.5;
      var an = v * v / R, P = m * (G + (convex ? -an : an));
      return {
        text: convex ? L('Массасы m = {0} кг автомобиль радиусы R = {1} м дөңес көпірдің ең биік нүктесінен v = {2} м/с жылдамдықпен өтеді. Центрге тартқыш үдеуді және автомобильдің көпірге түсіретін салмағын табыңыз (g = 9,8 м/с²).', m, R, v)
          : L('Массасы m = {0} кг автомобиль радиусы R = {1} м ойыс көпірдің ең төменгі нүктесінен v = {2} м/с жылдамдықпен өтеді. Центрге тартқыш үдеуді және автомобильдің көпірге түсіретін салмағын табыңыз (g = 9,8 м/с²).', m, R, v),
        answers: [
          { key: 'an', label: 'a_n', unit: L('м/с²'), value: an },
          { key: 'P', label: 'P', unit: L('Н'), value: P }
        ],
        hints: [L('Центрге тартқыш үдеу aₙ = v²/R, ол шеңбер центріне бағытталған.'), convex ? L('Дөңес көпірде aₙ төмен бағытталған: P = m(g − aₙ).') : L('Ойыс көпірде aₙ жоғары бағытталған: P = m(g + aₙ).')],
        steps: [
          L('aₙ = v²/R = {0}²/{1} = {2} м/с²', v, R, fmt(an)),
          L('P = m(g {0} aₙ) = {1}·(9,8 {2} {3}) ≈ {4} Н', (convex ? '−' : '+'), m, (convex ? '−' : '+'), fmt(an), fmt(P))
        ]
      };
    }
  });

  P({
    id: 'w2-incline', world: 2, title: L('Көлбеу жазықтықпен сырғанау'),
    source: L('Конспект 03.11.26; Лабораторка берілгені.pdf (үйкеліспен сырғанау)'), status: 'ok',
    gen: function (r) {
      var al = r.pick([30, 37, 45, 53, 60]);
      var mu = r.pick([0.1, 0.15, 0.2, 0.3]);
      var l = r.pick([1, 2, 2.5, 4, 5]);
      var ar = al * PI / 180;
      var a = G * (Math.sin(ar) - mu * Math.cos(ar)), v = Math.sqrt(2 * a * l);
      return {
        text: L('Дене көлбеулік бұрышы α = {0}° жазықтықпен тыныштық күйден сырғанайды. Үйкеліс коэффициенті μ = {1}. Дененің үдеуін және l = {2} м жол жүргеннен кейінгі жылдамдығын табыңыз (g = 9,8 м/с²).', al, fmt(mu), fmt(l)),
        answers: [
          { key: 'a', label: 'a', unit: L('м/с²'), value: a },
          { key: 'v', label: 'v', unit: L('м/с'), value: v }
        ],
        hints: ['Oy: N = mg cos α; Ox: ma = mg sin α − μmg cos α.', L('a = g(sin α − μ cos α); тыныштықтан бастағанда v² = 2al.')],
        steps: [
          L('a = g(sin α − μ cos α) = 9,8·({0} − {1}·{2}) ≈ {3} м/с²', fmt(Math.sin(ar), 3), fmt(mu), fmt(Math.cos(ar), 3), fmt(a)),
          L('v = √(2al) = √(2·{0}·{1}) ≈ {2} м/с', fmt(a), fmt(l), fmt(v))
        ]
      };
    }
  });

  P({
    id: 'w2-two-bodies', world: 2, title: L('Жіппен байланысқан екі дене (көлбеу жазықтық + блок)'),
    source: L('Конспект 03.11.26 («Жіппен тұрса»)'), status: 'ok',
    gen: function (r) {
      var al, mu, m1, m2, a;
      do {
        al = r.pick([20, 30, 37]); mu = r.pick([0.1, 0.2]); m1 = r.pick([1, 2, 3]); m2 = r.pick([1, 2, 3, 4]);
        var ar = al * PI / 180;
        a = G * (m2 - m1 * Math.sin(ar) - mu * m1 * Math.cos(ar)) / (m1 + m2);
      } while (a < 0.5);
      var T = m2 * (G - a);
      return {
        text: L('Көлбеулік бұрышы α = {0}° жазықтықта массасы m₁ = {1} кг дене жатыр. Ол жазықтықтың жоғарғы жағындағы блок арқылы асылған жіппен массасы m₂ = {2} кг ілулі жүкпен байланысқан; m₂ төмен түседі. Жазықтықтағы үйкеліс коэффициенті μ = {3}. Жүйенің үдеуін және жіптің керілу күшін табыңыз (g = 9,8 м/с²).', al, m1, m2, fmt(mu)),
        answers: [
          { key: 'a', label: 'a', unit: L('м/с²'), value: a },
          { key: 'T', label: 'T', unit: L('Н'), value: T }
        ],
        hints: [L('m₁ үшін: m₁a = T − m₁g sin α − μm₁g cos α.'), L('m₂ үшін: m₂a = m₂g − T. Екі теңдеуді қосып, T-ны жойыңыз.')],
        steps: [
          L('Қосамыз: (m₁ + m₂)a = m₂g − m₁g sin α − μm₁g cos α'),
          L('a = g(m₂ − m₁ sin α − μm₁ cos α)/(m₁ + m₂) ≈ {0} м/с²', fmt(a)),
          L('T = m₂(g − a) = {0}·(9,8 − {1}) ≈ {2} Н', m2, fmt(a), fmt(T))
        ]
      };
    }
  });

  P({
    id: 'w2-atwood', world: 2, title: L('Атвуд машинасы: үдеу және керілу'),
    source: L('Лабораторка берілгені.pdf («Атвуд машинасы»)'), status: 'ok',
    gen: function (r) {
      var m1 = r.pick([0.2, 0.3, 0.4, 0.5, 1]);
      var m2 = Math.round(m1 * r.pick([1.1, 1.2, 1.25, 1.5, 2]) * 1000) / 1000;
      var a = G * (m2 - m1) / (m1 + m2), T = 2 * m1 * m2 * G / (m1 + m2);
      return {
        text: L('Блок арқылы асылған жіптің ұштарына массалары m₁ = {0} кг және m₂ = {1} кг жүктер ілінген. Жіп пен блоктың массасы және үйкеліс ескерілмейді. Жүктердің үдеуін және жіптің керілу күшін табыңыз (g = 9,8 м/с²).', fmt(m1), fmt(m2)),
        answers: [
          { key: 'a', label: 'a', unit: L('м/с²'), value: a },
          { key: 'T', label: 'T', unit: L('Н'), value: T }
        ],
        hints: ['m₁a = T − m₁g;  m₂a = m₂g − T.', 'a = g(m₂ − m₁)/(m₁ + m₂);  T = m₁(g + a).'],
        steps: [
          L('a = g(m₂ − m₁)/(m₁ + m₂) = 9,8·({0} − {1})/({2} + {3}) ≈ {4} м/с²', fmt(m2), fmt(m1), fmt(m1), fmt(m2), fmt(a)),
          L('T = m₁(g + a) ≈ {0} Н', fmt(T))
        ]
      };
    }
  });

  P({
    id: 'w2-gravity', world: 2, title: L('Бүкіләлемдік тартылыс және g биіктікте'),
    source: L('УМК задачник (F = γm₁m₂/R²)'), status: 'ok',
    gen: function (r) {
      var R = 6.4e6, h = r.pick([0.5, 1, 2, 3.2, 6.4]) * 1e6;
      var m = r.pick([100, 500, 1000, 2000]);
      var g0 = 9.8, gh = g0 * Math.pow(R / (R + h), 2), F = m * gh;
      return {
        text: L('Жердің радиусы R = 6400 км, Жер бетінде g₀ = 9,8 м/с². Массасы m = {0} кг жер серігі h = {1} км биіктікте ұшып жүр. Осы биіктіктегі еркін түсу үдеуін g және серікке әсер ететін тартылыс күшін F табыңыз.', m, fmt(h / 1000)),
        answers: [
          { key: 'g', label: 'g', unit: L('м/с²'), value: gh },
          { key: 'F', label: 'F', unit: L('Н'), value: F }
        ],
        hints: [L('g = γM/r², сондықтан g/g₀ = R²/(R + h)².'), L('F = mg (биіктіктегі g арқылы).')],
        steps: [
          L('g = g₀·(R/(R + h))² = 9,8·(6400/{0})² ≈ {1} м/с²', fmt((R + h) / 1000, 4), fmt(gh)),
          L('F = mg = {0}·{1} ≈ {2} Н', m, fmt(gh), fmt(F))
        ]
      };
    }
  });

  P({
    id: 'w2-braking', world: 2, title: L('Тежелу жолы'),
    source: L('Конспект 06.10.26 (Fүйк = μmg) + кинематика'), status: 'ok',
    gen: function (r) {
      var v = r.pick([10, 15, 20, 25]);
      var mu = r.pick([0.3, 0.4, 0.5, 0.6, 0.7]);
      var a = mu * G, s = v * v / (2 * a), t = v / a;
      return {
        text: L('v₀ = {0} м/с жылдамдықпен келе жатқан автомобиль кенет тежелді. Дөңгелектер мен жолдың үйкеліс коэффициенті μ = {1}. Тежелу үдеуін, тежелу жолын және уақытын табыңыз (g = 9,8 м/с²).', v, fmt(mu)),
        answers: [
          { key: 'a', label: 'a', unit: L('м/с²'), value: a },
          { key: 's', label: 's', unit: L('м'), value: s },
          { key: 't', label: 't', unit: L('с'), value: t }
        ],
        hints: [L('Тежейтін жалғыз күш – үйкеліс: ma = μmg ⇒ a = μg.'), 's = v₀²/(2a),  t = v₀/a.'],
        steps: [
          L('a = μg = {0}·9,8 = {1} м/с²', fmt(mu), fmt(a)),
          L('s = v₀²/(2a) = {0}²/(2·{1}) ≈ {2} м', v, fmt(a), fmt(s)),
          L('t = v₀/a ≈ {0} с', fmt(t))
        ]
      };
    }
  });

  // ---------- Мир 1: кинематика (УМК задачник §1, PDF 28–33; конспект 28.08.26; Дәріс 2) ----------
  P({
    id: 'w1-free-fall', world: 1, title: L('Еркін түсу'),
    source: L('УМК задачник §1, 1.13-есеп үлгісі'), status: 'ok',
    gen: function (r) {
      var h = r.pick([19.6, 30, 45, 80, 125]);
      var t = Math.sqrt(2 * h / G), v = G * t;
      return {
        text: L('Бастапқы жылдамдығы нөлге тең дене h = {0} м биіктіктен еркін түседі. Түсу уақытын және жерге түсер кездегі жылдамдығын табыңыз. Ауаның кедергісі ескерілмейді (g = 9,8 м/с²).', fmt(h)),
        answers: [
          { key: 't', label: 't', unit: L('с'), value: t },
          { key: 'v', label: 'v', unit: L('м/с'), value: v }
        ],
        hints: [L('Еркін түсу – v₀ = 0, a = g болатын бірқалыпты үдемелі қозғалыс.'), 'h = gt²/2 ⇒ t = √(2h/g);  v = gt.'],
        steps: [L('t = √(2h/g) = √(2·{0}/9,8) ≈ {1} с', fmt(h), fmt(t)), L('v = gt = 9,8·{0} ≈ {1} м/с', fmt(t), fmt(v))]
      };
    }
  });

  P({
    id: 'w1-vertical-up', world: 1, title: L('Вертикаль жоғары лақтыру'),
    source: L('УМК задачник §1 (вертикаль лақтыру есептері)'), status: 'ok',
    gen: function (r) {
      var v0 = r.pick([10, 15, 20, 25, 30]);
      var h = v0 * v0 / (2 * G), t1 = v0 / G;
      return {
        text: L('Дене v₀ = {0} м/с бастапқы жылдамдықпен вертикаль жоғары лақтырылды. Көтерілудің ең үлкен биіктігін, көтерілу уақытын және ұшудың толық уақытын табыңыз (g = 9,8 м/с², ауа кедергісі жоқ).', v0),
        answers: [
          { key: 'h', label: 'h_{max}', unit: L('м'), value: h },
          { key: 't1', label: L('t_{көт}'), unit: L('с'), value: t1 },
          { key: 't', label: L('t_{толық}'), unit: L('с'), value: 2 * t1 }
        ],
        hints: [L('Ең биік нүктеде v = 0.'), L('v₀² = 2gh ⇒ h = v₀²/(2g);  0 = v₀ − gt ⇒ t = v₀/g; түсу уақыты көтерілу уақытына тең.')],
        steps: [L('h = v₀²/(2g) = {0}²/19,6 ≈ {1} м', v0, fmt(h)), L('t_көт = v₀/g ≈ {0} с', fmt(t1)), L('t_толық = 2t_көт ≈ {0} с', fmt(2 * t1))]
      };
    }
  });

  P({
    id: 'w1-train-stop', world: 1, title: L('Пойыздың тоқтауы'),
    source: L('УМК задачник §1, 1.17-есеп үлгісі'), status: 'ok',
    gen: function (r) {
      var vk = r.pick([36, 54, 72, 90]), t = r.pick([10, 20, 25, 30, 40]);
      var v = vk / 3.6, a = v / t, s = v * t / 2;
      return {
        text: L('Пойыз {0} км/сағ жылдамдықпен қозғалады. Тежегеннен кейін ол бір қалыпты баяу қозғалып, t = {1} с өткен соң тоқтайды. Үдеудің модулін және тежелу жолын табыңыз.', vk, t),
        answers: [
          { key: 'a', label: '|a|', unit: L('м/с²'), value: a },
          { key: 's', label: 's', unit: L('м'), value: s }
        ],
        hints: [L('Алдымен жылдамдықты м/с-қа айналдырыңыз: 1 км/сағ = 1/3,6 м/с.'), L('0 = v₀ − at ⇒ a = v₀/t;  s = v₀t/2 (немесе s = v₀²/(2a)).')],
        steps: [L('v₀ = {0}/3,6 ≈ {1} м/с', vk, fmt(v)), L('|a| = v₀/t ≈ {0} м/с²', fmt(a)), L('s = v₀t/2 ≈ {0} м', fmt(s))]
      };
    }
  });

  P({
    id: 'w1-speed-change', world: 1, title: L('Жылдамдықтың өзгеруі'),
    source: L('УМК задачник §1, 1.18-есеп үлгісі'), status: 'ok',
    gen: function (r) {
      var v1k = r.pick([40, 54, 60, 72]), dv = r.pick([12, 18, 20]), tm = r.pick([0.5, 1, 2]);
      var v2k = v1k - dv, v1 = v1k / 3.6, v2 = v2k / 3.6, t = tm * 60;
      var a = (v1 - v2) / t, s = (v1 + v2) / 2 * t;
      return {
        text: L('Тежелген пойыздың жылдамдығы t = {0} мин ішінде v₁ = {1} км/сағ-тан v₂ = {2} км/сағ-қа дейін бір қалыпты кеміді. Үдеудің модулін және осы уақытта жүрген жолды табыңыз.', fmt(tm), v1k, v2k),
        answers: [
          { key: 'a', label: '|a|', unit: L('м/с²'), value: a },
          { key: 's', label: 's', unit: L('м'), value: s }
        ],
        hints: [L('Бірліктерді ХБЖ-ға келтіріңіз: км/сағ → м/с (÷3,6), мин → с (×60).'), '|a| = (v₁ − v₂)/t;  s = (v₁ + v₂)t/2.'],
        steps: [L('v₁ ≈ {0} м/с, v₂ ≈ {1} м/с, t = {2} с', fmt(v1), fmt(v2), t), L('|a| = (v₁ − v₂)/t ≈ {0} м/с²', fmt(a)), L('s = (v₁ + v₂)t/2 ≈ {0} м', fmt(s))]
      };
    }
  });

  P({
    id: 'w1-horizontal', world: 1, title: L('Горизонталь лақтыру'),
    source: L('УМК задачник §1, 1.26–1.27-есептер үлгісі'), status: 'ok',
    gen: function (r) {
      var h = r.pick([20, 25, 30, 45]), v0 = r.pick([10, 15, 20]);
      var t = Math.sqrt(2 * h / G), Lval = v0 * t, vy = G * t, v = Math.sqrt(v0 * v0 + vy * vy);
      return {
        text: L('Биіктігі h = {0} м мұнарадан тас горизонталь бағытта v₀ = {1} м/с жылдамдықпен лақтырылды. Тастың ұшу уақытын, мұнараның табанынан түсу қашықтығын және жерге түсер кездегі жылдамдығын табыңыз (g = 9,8 м/с², ауа кедергісі жоқ).', h, v0),
        answers: [
          { key: 't', label: 't', unit: L('с'), value: t },
          { key: 'L', label: 'L', unit: L('м'), value: Lval },
          { key: 'v', label: 'v', unit: L('м/с'), value: v }
        ],
        hints: [L('Горизонталь бойымен – бірқалыпты (vₓ = v₀), вертикаль бойымен – еркін түсу.'), 't = √(2h/g);  L = v₀t;  v = √(v₀² + (gt)²).'],
        steps: [L('t = √(2h/g) ≈ {0} с', fmt(t)), L('L = v₀t ≈ {0} м', fmt(Lval)), L('v_y = gt ≈ {0} м/с;  v = √(v₀² + v_y²) ≈ {1} м/с', fmt(vy), fmt(v))]
      };
    }
  });

  P({
    id: 'w1-angle', world: 1, title: L('Горизонтқа бұрыш жасай лақтыру'),
    source: L('Конспект 28.08.26 (30 м/с, 60°); УМК задачник §1, 1.32-есеп'), status: 'ok',
    gen: function (r) {
      var v0 = r.pick([10, 15, 20, 25, 30]), al = r.pick([30, 40, 45, 60]);
      var ar = al * PI / 180, t = 2 * v0 * Math.sin(ar) / G;
      var h = Math.pow(v0 * Math.sin(ar), 2) / (2 * G), Lval = v0 * v0 * Math.sin(2 * ar) / G;
      return {
        text: L('Доп горизонтқа α = {0}° бұрыш жасай v₀ = {1} м/с жылдамдықпен лақтырылды. Ұшу уақытын, ең үлкен көтерілу биіктігін және ұшу қашықтығын табыңыз (g = 9,8 м/с², ауа кедергісі жоқ).', al, v0),
        answers: [
          { key: 't', label: 't', unit: L('с'), value: t },
          { key: 'h', label: 'h_{max}', unit: L('м'), value: h },
          { key: 'L', label: 'L', unit: L('м'), value: Lval }
        ],
        hints: [L('Жылдамдықты жіктеңіз: vₓ = v₀ cos α, v_y = v₀ sin α.'), 't = 2v₀ sin α / g;  h = (v₀ sin α)²/(2g);  L = v₀² sin 2α / g.'],
        steps: [L('v_y = v₀ sin α ≈ {0} м/с', fmt(v0 * Math.sin(ar))), L('t = 2v_y/g ≈ {0} с', fmt(t)), L('h = v_y²/(2g) ≈ {0} м', fmt(h)), L('L = v₀² sin 2α / g ≈ {0} м', fmt(Lval))]
      };
    }
  });

  P({
    id: 'w1-circle', world: 1, title: L('Шеңбер бойымен қозғалыс'),
    source: L('Дәріс 2 (нормаль үдеу aₙ = v²/R)'), status: 'ok',
    gen: function (r) {
      var R = r.pick([0.2, 0.5, 1, 2, 5]), T = r.pick([0.5, 1, 2, 4]);
      var v = 2 * PI * R / T, an = v * v / R;
      return {
        text: L('Нүкте радиусы R = {0} м шеңбер бойымен бірқалыпты қозғалып, бір айналымды T = {1} с ішінде жасайды. Нүктенің сызықтық жылдамдығын және нормаль (центрге тартқыш) үдеуін табыңыз.', fmt(R), fmt(T)),
        answers: [
          { key: 'v', label: 'v', unit: L('м/с'), value: v },
          { key: 'an', label: 'a_n', unit: L('м/с²'), value: an }
        ],
        hints: [L('Бір айналымда нүкте шеңбер ұзындығын 2πR жүреді.'), 'v = 2πR/T;  aₙ = v²/R.'],
        steps: [L('v = 2πR/T = 2π·{0}/{1} ≈ {2} м/с', fmt(R), fmt(T), fmt(v)), L('aₙ = v²/R ≈ {0} м/с²', fmt(an))]
      };
    }
  });

  P({
    id: 'w1-avg-speed', world: 1, title: L('Орташа жылдамдық'),
    source: L('Дәріс 2 (орташа жылдамдық v_орт = Δr/Δt)'), status: 'ok',
    gen: function (r) {
      var s1 = r.pick([20, 30, 40, 60]), s2 = r.pick([20, 30, 60, 90]);
      var v1 = r.pick([40, 60, 80]), v2 = r.pick([20, 30, 50, 90]);
      var t = s1 / v1 + s2 / v2, vav = (s1 + s2) / t;
      return {
        text: L('Автомобиль бір бағытта түзу жолмен алдымен s₁ = {0} км жолды v₁ = {1} км/сағ жылдамдықпен, содан кейін s₂ = {2} км жолды v₂ = {3} км/сағ жылдамдықпен жүрді. Барлық жолға кеткен уақытты және орташа жылдамдықты табыңыз.', s1, v1, s2, v2),
        answers: [
          { key: 't', label: 't', unit: L('сағ'), value: t },
          { key: 'v', label: L('v_{орт}'), unit: L('км/сағ'), value: vav }
        ],
        hints: [L('Орташа жылдамдық – барлық жолдың барлық уақытқа қатынасы (жылдамдықтардың орташасы ЕМЕС!).'), L('t = s₁/v₁ + s₂/v₂;  v_орт = (s₁ + s₂)/t.')],
        steps: [L('t₁ = s₁/v₁ ≈ {0} сағ, t₂ = s₂/v₂ ≈ {1} сағ', fmt(s1 / v1), fmt(s2 / v2)), L('t = t₁ + t₂ ≈ {0} сағ', fmt(t)), L('v_орт = (s₁ + s₂)/t ≈ {0} км/сағ', fmt(vav))]
      };
    }
  });

  // ---------- Мир 3: сақталу заңдары (УМК задачник §2, 2.45–2.81; Дәріс 5) ----------
  P({
    id: 'w3-recoil', world: 3, title: L('Мылтықтың тебуі'),
    source: L('УМК задачник §2, 2.62-есеп үлгісі'), status: 'ok',
    gen: function (r) {
      var M = r.pick([3, 4, 5, 6]), m = r.pick([5, 8, 9, 10]), v = r.pick([500, 600, 700, 800]);
      var p = m / 1000 * v, V = p / M;
      return {
        text: L('Массасы M = {0} кг мылтықтан массасы m = {1} г оқ v = {2} м/с жылдамдықпен ұшып шықты. Оқтың импульсін және мылтықтың тебу (серпілу) жылдамдығын табыңыз.', M, m, v),
        answers: [
          { key: 'p', label: 'p', unit: L('кг·м/с'), value: p },
          { key: 'V', label: 'V', unit: L('м/с'), value: V }
        ],
        hints: [L('Атуға дейін жүйе тыныштықта: жалпы импульс нөлге тең.'), L('0 = mv − MV ⇒ V = mv/M. Массаны килограммға айналдырыңыз.')],
        steps: [L('p = mv = {0}·{1} = {2} кг·м/с', fmt(m / 1000), v, fmt(p)), L('Импульстің сақталуы: MV = mv ⇒ V = {0}/{1} ≈ {2} м/с', fmt(p), M, fmt(V))]
      };
    }
  });

  P({
    id: 'w3-inelastic', world: 3, title: L('Серпімсіз соққы'),
    source: L('УМК задачник §2, 2.66, 2.73, 2.75-есептер үлгісі'), status: 'ok',
    gen: function (r) {
      var m1 = r.pick([1, 2, 3, 4]), m2 = r.pick([0.5, 1, 2, 3]), v1 = r.pick([2, 3, 4, 5]);
      var dir = r.pick([0, 1, -1]), v2 = dir === 0 ? 0 : r.pick([0.5, 1]);
      var p = m1 * v1 + dir * m2 * v2, u = p / (m1 + m2);
      var Q = m1 * v1 * v1 / 2 + m2 * v2 * v2 / 2 - (m1 + m2) * u * u / 2;
      var second = dir === 0 ? L('тыныштықта тұрған') : (dir === 1 ? L('сол бағытта v₂ = {0} м/с жылдамдықпен қозғалып келе жатқан', fmt(v2)) : L('қарама-қарсы бағытта v₂ = {0} м/с жылдамдықпен қозғалып келе жатқан', fmt(v2)));
      return {
        text: L('Массасы m₁ = {0} кг дене v₁ = {1} м/с жылдамдықпен қозғалып, {2} массасы m₂ = {3} кг денемен серпімсіз (центрлік) соқтығысты. Соққыдан кейінгі денелердің жылдамдығын (бірінші дененің бағыты оң) және бөлінген жылу мөлшерін табыңыз.', fmt(m1), v1, second, fmt(m2)),
        answers: [
          { key: 'u', label: 'u', unit: L('м/с'), value: u, abs: 0.01 },
          { key: 'Q', label: 'Q', unit: L('Дж'), value: Q }
        ],
        hints: [L('Серпімсіз соққыда денелер бірігіп қозғалады, тек импульс сақталады.'), L('u = (m₁v₁ ± m₂v₂)/(m₁ + m₂) – қарама-қарсы қозғалыс үшін минус. Q = Eк(дейін) − Eк(кейін).')],
        steps: [L('Импульс: {0}·{1}{2} = {3} кг·м/с', fmt(m1), v1, (dir ? (dir > 0 ? ' + ' : ' − ') + fmt(m2) + '·' + fmt(v2) : ''), fmt(p)),
          L('u = p/(m₁ + m₂) = {0}/{1} ≈ {2} м/с', fmt(p), fmt(m1 + m2), fmt(u)),
          L('Q = {0} − {1} ≈ {2} Дж', fmt(m1 * v1 * v1 / 2 + m2 * v2 * v2 / 2), fmt((m1 + m2) * u * u / 2), fmt(Q))]
      };
    }
  });

  P({
    id: 'w3-elastic', world: 3, title: L('Серпімді соққы'),
    source: L('УМК задачник §2, 2.73(2), 2.76-есептер үлгісі'), status: 'ok',
    gen: function (r) {
      var m1 = r.pick([1, 2, 3, 5]), m2 = r.pick([1, 2, 2.5, 4, 6]), v1 = r.pick([2, 3, 4, 6]);
      var u1 = (m1 - m2) * v1 / (m1 + m2), u2 = 2 * m1 * v1 / (m1 + m2);
      return {
        text: L('Массасы m₁ = {0} кг шар v₁ = {1} м/с жылдамдықпен қозғалып, тыныштықта тұрған массасы m₂ = {2} кг шармен серпімді центрлік соқтығысты. Соққыдан кейінгі шарлардың жылдамдықтарын табыңыз (бірінші шардың бастапқы бағыты оң; кері бағыт – теріс).', fmt(m1), v1, fmt(m2)),
        answers: [
          { key: 'u1', label: 'u_1', unit: L('м/с'), value: u1, abs: 0.01 },
          { key: 'u2', label: 'u_2', unit: L('м/с'), value: u2 }
        ],
        hints: [L('Серпімді соққыда импульс те, кинетикалық энергия да сақталады.'), 'u₁ = (m₁ − m₂)v₁/(m₁ + m₂),  u₂ = 2m₁v₁/(m₁ + m₂).'],
        steps: [L('u₁ = ({0} − {1})·{2}/{3} ≈ {4} м/с{5}', fmt(m1), fmt(m2), v1, fmt(m1 + m2), fmt(u1), (u1 < 0 ? L(' (кері қайтады)') : (u1 === 0 ? L(' (тоқтайды)') : ''))),
          L('u₂ = 2·{0}·{1}/{2} ≈ {3} м/с', fmt(m1), v1, fmt(m1 + m2), fmt(u2)),
          L('Тексеру: m₁u₁ + m₂u₂ = {0} = m₁v₁', fmt(m1 * u1 + m2 * u2))]
      };
    }
  });

  P({
    id: 'w3-throw-energy', world: 3, title: L('Лақтырылған тастың энергиясы'),
    source: L('УМК задачник §2, 2.51-есеп үлгісі'), status: 'ok',
    gen: function (r) {
      var H = r.pick([20, 25, 30, 40]), v0 = r.pick([10, 15, 20]), m = r.pick([0.2, 0.5, 1]), t = r.pick([0.5, 1, 1.5]);
      var vy = G * t, Ek = m * (v0 * v0 + vy * vy) / 2, Ep = m * G * (H - G * t * t / 2);
      return {
        text: L('Биіктігі H = {0} м мұнарадан массасы m = {1} кг тас v₀ = {2} м/с жылдамдықпен горизонталь бағытта лақтырылды. Қозғалыс басталғаннан t = {3} с өткеннен кейінгі тастың кинетикалық және потенциалдық энергиясын табыңыз (Жер бетіндегі Eп = 0, g = 9,8 м/с², ауа кедергісі жоқ).', H, fmt(m), v0, fmt(t)),
        answers: [
          { key: 'Ek', label: L('E_к'), unit: L('Дж'), value: Ek },
          { key: 'Ep', label: L('E_п'), unit: L('Дж'), value: Ep }
        ],
        hints: [L('t уақытта: vₓ = v₀, v_y = gt; түскен биіктік gt²/2.'), L('Eк = m(v₀² + (gt)²)/2;  Eп = mg(H − gt²/2). Тексеру: Eк + Eп = mv₀²/2 + mgH.')],
        steps: [L('v_y = gt = {0} м/с;  v² = {1} м²/с²', fmt(vy), fmt(v0 * v0 + vy * vy)), L('Eк = mv²/2 ≈ {0} Дж', fmt(Ek)), L('h = H − gt²/2 = {0} м;  Eп = mgh ≈ {1} Дж', fmt(H - G * t * t / 2), fmt(Ep)),
          L('Eк + Eп ≈ {0} Дж = mv₀²/2 + mgH (энергия сақталады)', fmt(Ek + Ep))]
      };
    }
  });

  P({
    id: 'w3-ballistic', world: 3, title: L('Баллистикалық маятник'),
    source: L('УМК задачник §2, 2.80–2.81-есептер үлгісі'), status: 'ok',
    gen: function (r) {
      var m = r.pick([5, 9, 10]), M = r.pick([0.5, 1, 2]), v = r.pick([300, 400, 500, 600]);
      var u = m / 1000 * v / (M + m / 1000), h = u * u / (2 * G);
      return {
        text: L('Горизонталь ұшып келе жатқан массасы m = {0} г оқ v = {1} м/с жылдамдықпен жіпке ілінген массасы M = {2} кг шарға тиіп, соның ішінде қалды. Соққыдан кейінгі шардың жылдамдығын және шардың қандай биіктікке көтерілетінін табыңыз (g = 9,8 м/с²).', m, v, fmt(M)),
        answers: [
          { key: 'u', label: 'u', unit: L('м/с'), value: u },
          { key: 'h', label: 'h', unit: L('м'), value: h }
        ],
        hints: [L('1) Соққы серпімсіз – импульс сақталады: mv = (M + m)u.'), L('2) Соққыдан кейін механикалық энергия сақталады: (M + m)u²/2 = (M + m)gh ⇒ h = u²/(2g).')],
        steps: [L('u = mv/(M + m) = {0}·{1}/{2} ≈ {3} м/с', fmt(m / 1000), v, fmt(M + m / 1000), fmt(u)), L('h = u²/(2g) ≈ {0} м', fmt(h))]
      };
    }
  });

  P({
    id: 'w3-car-work', world: 3, title: L('Двигательдің жұмысы'),
    source: L('УМК задачник §2, 2.45-есеп үлгісі (жұмыс = ΔEк + үйкеліс жұмысы)'), status: 'ok',
    gen: function (r) {
      var m = r.pick([1000, 1200, 1500]), v1k = r.pick([10, 18, 36]), v2k = r.pick([54, 72]), s = r.pick([200, 400, 500]), k = r.pick([0.05, 0.1]);
      var v1 = v1k / 3.6, v2 = v2k / 3.6, dE = m * (v2 * v2 - v1 * v1) / 2, Af = k * m * G * s, A = dE + Af;
      return {
        text: L('Массасы m = {0} кг автомобиль s = {1} м жолда жылдамдығын {2} км/сағ-тан {3} км/сағ-қа дейін арттырды. Қозғалыс кезінде оған салмағының k = {4} бөлігіне тең тұрақты үйкеліс күші әсер етеді. Кинетикалық энергияның өзгерісін және двигательдің атқарған жұмысын табыңыз (g = 9,8 м/с²). Жауапты кДж-мен беріңіз.', m, s, v1k, v2k, fmt(k)),
        answers: [
          { key: 'dE', label: L('ΔE_к'), unit: L('кДж'), value: dE / 1000 },
          { key: 'A', label: 'A', unit: L('кДж'), value: A / 1000 }
        ],
        hints: [L('Кинетикалық энергия туралы теорема: A_двиг − A_үйк = ΔEк.'), L('ΔEк = m(v₂² − v₁²)/2;  A_үйк = kmg·s;  A = ΔEк + A_үйк.')],
        steps: [L('v₁ ≈ {0} м/с, v₂ ≈ {1} м/с', fmt(v1), fmt(v2)), L('ΔEк = m(v₂² − v₁²)/2 ≈ {0} кДж', fmt(dE / 1000)), L('A_үйк = kmgs ≈ {0} кДж', fmt(Af / 1000)), L('A = ΔEк + A_үйк ≈ {0} кДж', fmt(A / 1000))]
      };
    }
  });

  P({
    id: 'w3-spring-shot', world: 3, title: L('Серіппелі тапанша'),
    source: L('Дәріс 5 ((27) созу/сығу жұмысы); УМК задачник §2, 2.122-есеп үлгісі'), status: 'ok',
    gen: function (r) {
      var k = r.pick([200, 400, 500, 800, 1000]), x = r.pick([2, 3, 4, 5]), m = r.pick([5, 10, 20]);
      var Ep = k * Math.pow(x / 100, 2) / 2, v = Math.sqrt(2 * Ep / (m / 1000));
      return {
        text: L('Қатаңдығы k = {0} Н/м серіппе x = {1} см-ге сығылған. Серіппе босатылғанда массасы m = {2} г шарикті горизонталь итеріп шығарады. Сығылған серіппенің потенциалдық энергиясын және шариктің жылдамдығын табыңыз (үйкеліс жоқ).', k, x, m),
        answers: [
          { key: 'Ep', label: L('E_п'), unit: L('Дж'), value: Ep },
          { key: 'v', label: 'v', unit: L('м/с'), value: v }
        ],
        hints: [L('Серпімді деформацияның энергиясы Eп = kx²/2 (x – метрмен).'), L('Энергияның сақталуы: kx²/2 = mv²/2 ⇒ v = x√(k/m).')],
        steps: [L('Eп = kx²/2 = {0}·{1}²/2 = {2} Дж', k, fmt(x / 100), fmt(Ep)), L('v = √(2Eп/m) = √(2·{0}/{1}) ≈ {2} м/с', fmt(Ep), fmt(m / 1000), fmt(v))]
      };
    }
  });

  P({
    id: 'w3-incline-energy', world: 3, title: L('Көлбеу жазықтықтан сырғанау (энергия)'),
    source: L('УМК задачник §2, 2.55, 2.57-есептер үлгісі'), status: 'ok',
    gen: function (r) {
      var m = r.pick([1, 2, 3]), h = r.pick([0.5, 1, 2]), l = h * r.pick([2, 4, 5]), mu = r.pick([0.05, 0.1, 0.15]);
      var cos = Math.sqrt(l * l - h * h) / l, Af = mu * m * G * cos * l;
      var E = m * G * h - Af;
      if (E <= 0) { mu = 0.05; Af = mu * m * G * cos * l; E = m * G * h - Af; }
      var v = Math.sqrt(2 * E / m);
      return {
        text: L('Массасы m = {0} кг дене биіктігі h = {1} м, ұзындығы l = {2} м көлбеу жазықтықтың төбесінен тыныштықтан сырғанай бастады. Үйкеліс коэффициенті μ = {3}. Үйкеліс күшінің жұмысын (модулін) және дененің жазықтық табанындағы жылдамдығын табыңыз (g = 9,8 м/с²).', fmt(m), fmt(h), fmt(l), fmt(mu)),
        answers: [
          { key: 'Af', label: L('|A_{үйк}|'), unit: L('Дж'), value: Af },
          { key: 'v', label: 'v', unit: L('м/с'), value: v }
        ],
        hints: [L('cos α = √(l² − h²)/l;  Fүйк = μmg cos α;  |Aүйк| = Fүйк·l.'), L('Энергия: mgh = mv²/2 + |Aүйк| ⇒ v = √(2(mgh − |Aүйк|)/m).')],
        steps: ['cos α = √(' + fmt(l) + '² − ' + fmt(h) + '²)/' + fmt(l) + ' ≈ ' + fmt(cos) + '', L('|Aүйк| = μmg cos α·l ≈ {0} Дж', fmt(Af)), L('mgh = {0} Дж ⇒ Eк = {1} Дж', fmt(m * G * h), fmt(E)), L('v = √(2Eк/m) ≈ {0} м/с', fmt(v))]
      };
    }
  });

  // ---------- Мир 4: айналмалы қозғалыс, қатты дене (УМК задачник §1 1.47–1.53, §3; Дәріс 6) ----------
  var BODIES = [ // k = I/(mR²)
    { name: L('тұтас шар'), k: 2 / 5 }, { name: L('тұтас диск (цилиндр)'), k: 1 / 2 }, { name: L('жұқа құрсау'), k: 1 }
  ];
  P({
    id: 'w4-spin-up', world: 4, title: L('Маховиктің үдемелі айналуы'),
    source: L('УМК задачник §1, 1.47-есеп үлгісі'), status: 'ok',
    gen: function (r) {
      var n = r.pick([300, 600, 720, 900, 1200]), t = r.pick([10, 20, 30, 60]);
      var w = 2 * PI * n / 60, eps = w / t, N = w * t / 2 / (2 * PI);
      return {
        text: L('Маховик тыныштықтан бір қалыпты үдемелі айнала бастап, t = {0} с өткен соң ν = {1} айн/мин жиілікке жетті. Соңғы бұрыштық жылдамдықты, бұрыштық үдеуді және осы уақыттағы айналым санын табыңыз.', t, n),
        answers: [
          { key: 'w', label: 'ω', unit: L('рад/с'), value: w },
          { key: 'eps', label: 'ε', unit: L('рад/с²'), value: eps },
          { key: 'N', label: 'N', unit: '', value: N }
        ],
        hints: [L('ω = 2πν, мұнда ν айн/с-пен: ν/60.'), 'ε = ω/t;  φ = εt²/2 = ωt/2;  N = φ/(2π).'],
        steps: [L('ω = 2π·{0}/60 ≈ {1} рад/с', n, fmt(w)), L('ε = ω/t ≈ {0} рад/с²', fmt(eps)), L('φ = ωt/2 ≈ {0} рад;  N = φ/2π ≈ {1}', fmt(w * t / 2), fmt(N))]
      };
    }
  });

  P({
    id: 'w4-brake-moment', world: 4, title: L('Маховикті тежеу моменті'),
    source: L('УМК задачник §3, 3.6, 3.9-есептер үлгісі'), status: 'ok',
    gen: function (r) {
      var I = r.pick([10, 20, 50, 63.6, 100]), w = r.pick([10, 20, 31.4, 50]), t = r.pick([10, 20, 30]);
      var eps = w / t, M = I * eps, N = w * t / 2 / (2 * PI);
      return {
        text: L('Инерция моменті I = {0} кг·м² маховик ω = {1} рад/с тұрақты бұрыштық жылдамдықпен айналады. Оны t = {2} с ішінде бір қалыпты тоқтату үшін қажет тежеуші моментті және тоқтағанға дейінгі айналым санын табыңыз.', fmt(I), fmt(w), t),
        answers: [
          { key: 'M', label: 'M', unit: L('Н·м'), value: M },
          { key: 'N', label: 'N', unit: '', value: N }
        ],
        hints: [L('Айналмалы қозғалыс динамикасының теңдеуі: M = Iε.'), 'ε = ω/t;  φ = ωt/2;  N = φ/(2π).'],
        steps: [L('ε = ω/t = {0} рад/с²', fmt(eps)), L('M = Iε = {0}·{1} ≈ {2} Н·м', fmt(I), fmt(eps), fmt(M)), 'N = ωt/(4π) ≈ ' + fmt(N)]
      };
    }
  });

  P({
    id: 'w4-wheel-point', world: 4, title: L('Дөңгелек шеңберіндегі нүкте'),
    source: L('УМК задачник §1, 1.45, 1.51-есептер үлгісі'), status: 'ok',
    gen: function (r) {
      var R = r.pick([0.1, 0.2, 0.3, 0.5]), w = r.pick([2, 4, 5, 10]), eps = r.pick([1, 2, 3, 5]);
      var v = w * R, at = eps * R, an = w * w * R, a = Math.sqrt(at * at + an * an);
      return {
        text: L('Радиусы R = {0} м дөңгелек айналып тұр. Белгілі бір мезетте оның бұрыштық жылдамдығы ω = {1} рад/с, бұрыштық үдеуі ε = {2} рад/с². Дөңгелек шеңберіндегі нүктенің сызықтық жылдамдығын, тангенциал, нормаль және толық үдеуін табыңыз.', fmt(R), w, eps),
        answers: [
          { key: 'v', label: 'v', unit: L('м/с'), value: v },
          { key: 'at', label: 'a_τ', unit: L('м/с²'), value: at },
          { key: 'an', label: 'a_n', unit: L('м/с²'), value: an },
          { key: 'a', label: 'a', unit: L('м/с²'), value: a }
        ],
        hints: [L('Сызықтық және бұрыштық шамалардың байланысы: v = ωR, a_τ = εR, a_n = ω²R.'), 'a = √(a_τ² + a_n²).'],
        steps: [L('v = ωR = {0} м/с', fmt(v)), L('a_τ = εR = {0} м/с²', fmt(at)), L('a_n = ω²R = {0} м/с²', fmt(an)), L('a = √(a_τ² + a_n²) ≈ {0} м/с²', fmt(a))]
      };
    }
  });

  P({
    id: 'w4-disk-force', world: 4, title: L('Дискіге түсірілген жанама күш'),
    source: L('УМК задачник §3, 3.7–3.8-есептер үлгісі'), status: 'ok',
    gen: function (r) {
      var m = r.pick([10, 20, 50]), R = r.pick([0.2, 0.3, 0.5]), F = r.pick([10, 20, 50, 98]), t = r.pick([5, 10]);
      var I = m * R * R / 2, eps = F * R / I, w = eps * t;
      return {
        text: L('Массасы m = {0} кг, радиусы R = {1} м біртекті диск өз осінің маңында айнала алады. Дискінің шетіне жанама бағытта F = {2} Н тұрақты күш түсірілді. Дискінің инерция моментін, бұрыштық үдеуін және t = {3} с өткеннен кейінгі бұрыштық жылдамдығын табыңыз (бастапқыда тыныштықта, үйкеліс жоқ).', m, fmt(R), F, t),
        answers: [
          { key: 'I', label: 'I', unit: L('кг·м²'), value: I },
          { key: 'eps', label: 'ε', unit: L('рад/с²'), value: eps },
          { key: 'w', label: 'ω', unit: L('рад/с'), value: w }
        ],
        hints: [L('Диск үшін I = mR²/2;  күш моменті M = FR.'), 'ε = M/I;  ω = εt.'],
        steps: [L('I = mR²/2 = {0} кг·м²', fmt(I)), L('M = FR = {0} Н·м;  ε = M/I ≈ {1} рад/с²', fmt(F * R), fmt(eps)), L('ω = εt ≈ {0} рад/с', fmt(w))]
      };
    }
  });

  P({
    id: 'w4-rolling-energy', world: 4, title: L('Домалаған дененің кинетикалық энергиясы'),
    source: L('УМК задачник §3, 3.16–3.18-есептер үлгісі'), status: 'ok',
    gen: function (r) {
      var b = r.pick(BODIES), m = r.pick([0.25, 0.5, 1, 2]), v = r.pick([1, 2, 3, 4]);
      var Et = m * v * v / 2, Er = b.k * Et;
      return {
        text: L('Массасы m = {0} кг {1} горизонталь жазықтықпен сырғанаусыз v = {2} м/с жылдамдықпен домалап келеді. Ілгерілемелі қозғалыстың, айналмалы қозғалыстың кинетикалық энергиясын және толық кинетикалық энергияны табыңыз.', fmt(m), b.name, v),
        answers: [
          { key: 'Et', label: L('E_{ілг}'), unit: L('Дж'), value: Et },
          { key: 'Er', label: L('E_{айн}'), unit: L('Дж'), value: Er },
          { key: 'E', label: L('E_к'), unit: L('Дж'), value: Et + Er }
        ],
        hints: [L('Сырғанаусыз домалауда ω = v/R.'), L('E_айн = Iω²/2: шар I = 2/5 mR², диск I = mR²/2, құрсау I = mR². R қысқарады!')],
        steps: [L('E_ілг = mv²/2 = {0} Дж', fmt(Et)), L('E_айн = Iω²/2 = (I/mR²)·mv²/2 = {0}·{1} = {2} Дж', fmt(b.k, 2), fmt(Et), fmt(Er)), L('E_к = {0} Дж', fmt(Et + Er))]
      };
    }
  });

  P({
    id: 'w4-rolling-incline', world: 4, title: L('Көлбеу жазықтықпен домалау'),
    source: L('УМК задачник §3, 3.27–3.28-есептер; 6-зертхана (a = 5/7 g sin α)'), status: 'ok',
    gen: function (r) {
      var b = r.pick(BODIES), al = r.pick([10, 20, 30, 45]), l = r.pick([1, 2, 5]);
      var a = G * Math.sin(al * PI / 180) / (1 + b.k), v = Math.sqrt(2 * a * l);
      return {
        text: L('Көлбеулік бұрышы α = {0}° жазықтықпен {1} тыныштықтан бастап сырғанаусыз домалап түседі. Оның массалар центрінің үдеуін және l = {2} м жол жүргеннен кейінгі жылдамдығын табыңыз (g = 9,8 м/с²).', al, b.name, l),
        answers: [
          { key: 'a', label: 'a', unit: L('м/с²'), value: a },
          { key: 'v', label: 'v', unit: L('м/с'), value: v }
        ],
        hints: ['a = g sin α / (1 + I/(mR²)).', L('Шар: I/(mR²) = 2/5; диск: 1/2; құрсау: 1. Содан v = √(2al).')],
        steps: ['I/(mR²) = ' + fmt(b.k, 2), L('a = 9,8·sin {0}°/(1 + {1}) ≈ {2} м/с²', al, fmt(b.k, 2), fmt(a)), L('v = √(2al) ≈ {0} м/с', fmt(v))]
      };
    }
  });

  P({
    id: 'w4-platform', world: 4, title: L('Айналатын платформадағы адам'),
    source: L('УМК задачник §3, 3.40-есеп үлгісі (импульс моментінің сақталуы)'), status: 'ok',
    gen: function (r) {
      var M = r.pick([100, 120, 200]), m = r.pick([50, 60, 80]), R = r.pick([1, 1.5, 2]), n1 = r.pick([6, 10, 12]);
      var I1 = M * R * R / 2 + m * R * R, I2 = M * R * R / 2, n2 = n1 * I1 / I2;
      return {
        text: L('Массасы M = {0} кг, радиусы R = {1} м горизонталь платформа (біртекті диск) өз центрінен өтетін вертикаль осьті ν₁ = {2} айн/мин жиілікпен айналады. Платформаның шетінде массасы m = {3} кг адам тұр (нүктелік масса). Адам платформаның центріне өткенде платформа қандай жиілікпен айналады? Бастапқы инерция моментін де табыңыз.', M, fmt(R), n1, m),
        answers: [
          { key: 'I1', label: 'I_1', unit: L('кг·м²'), value: I1 },
          { key: 'n2', label: 'ν_2', unit: L('айн/мин'), value: n2 }
        ],
        hints: [L('Импульс моментінің сақталуы: I₁ω₁ = I₂ω₂ (ω ~ ν).'), L('I₁ = MR²/2 + mR² (адам шетте);  I₂ = MR²/2 (адам центрде).')],
        steps: [L('I₁ = MR²/2 + mR² = {0} кг·м²', fmt(I1)), L('I₂ = MR²/2 = {0} кг·м²', fmt(I2)), L('ν₂ = ν₁·I₁/I₂ ≈ {0} айн/мин', fmt(n2))]
      };
    }
  });

  P({
    id: 'w4-steiner', world: 4, title: L('Стерженнің инерция моменті (Штейнер)'),
    source: L('Дәріс 6 ((43) Гюйгенс–Штейнер теоремасы); I_c = ml²/12 – жалпы курс'), status: 'ok',
    gen: function (r) {
      var m = r.pick([0.5, 1, 2, 3]), l = r.pick([0.6, 1, 1.2, 2]), dFrac = r.pick([0.5, 0.25]);
      var Ic = m * l * l / 12, d = l * dFrac, I = Ic + m * d * d;
      var where = dFrac === 0.5 ? L('оның бір ұшы арқылы') : L('ортасынан l/4 қашықтықтағы нүкте арқылы');
      return {
        text: L('Массасы m = {0} кг, ұзындығы l = {1} м біртекті жіңішке стержень берілген. Стерженнің ортасы арқылы өтетін, оған перпендикуляр оське қатысты инерция моментін (I_c = ml²/12) және {2} өтетін параллель оське қатысты инерция моментін табыңыз.', fmt(m), fmt(l), where),
        answers: [
          { key: 'Ic', label: 'I_c', unit: L('кг·м²'), value: Ic },
          { key: 'I', label: 'I', unit: L('кг·м²'), value: I }
        ],
        hints: [L('Гюйгенс–Штейнер теоремасы: I = I_c + md².'), L('d – осьтер арақашықтығы: ұшы үшін d = l/2.')],
        steps: [L('I_c = ml²/12 = {0} кг·м²', fmt(Ic)), L('d = {0} м;  I = I_c + md² = {1} кг·м²', fmt(d), fmt(I))]
      };
    }
  });

  // ================= Мир 5: статика және деформация =================
  // Источник формул: конспект 06.10.26 (F = −kx, σ = F/S, σ = Eε, k = ES/l₀, серіппелерді қосу);
  // задачник УМК 2.116, 2.123, 2.124 (жұмыс, тізбектей/параллель серіппелер).
  var KONSP = L('Конспект 06.10.26');
  P({
    id: 'w5-hooke', world: 5, title: L('Гук заңы: серіппенің қатаңдығы'),
    source: L('{0} (F_серп = −kx)', KONSP), status: 'ok',
    gen: function (r) {
      var m = r.pick([0.1, 0.2, 0.3, 0.5]), dl = r.pick([1, 2, 2.5, 4, 5]), m2 = r.pick([0.4, 0.6, 0.8, 1]);
      var k = m * G / (dl / 100), dl2 = m2 * G / k * 100;
      return {
        text: L('Серіппеге массасы m = {0} кг жүк ілгенде, ол Δl = {1} см-ге ұзарды. Серіппенің қатаңдығын табыңыз. Осы серіппеге массасы m₂ = {2} кг жүк ілсе, ол қаншаға ұзарады? (g = 9,8 м/с²)', fmt(m), fmt(dl), fmt(m2)),
        answers: [
          { key: 'k', label: 'k', unit: L('Н/м'), value: k },
          { key: 'dl2', label: 'Δl₂', unit: L('см'), value: dl2 }
        ],
        hints: [L('Тепе-теңдікте серпімділік күші ауырлық күшін теңгереді: kΔl = mg.'), L('Δl-ді метрге айналдыруды ұмытпаңыз.')],
        steps: [L('k = mg/Δl = {0} / {1} = {2} Н/м', fmt(m * G), fmt(dl / 100), fmt(k)), L('Δl₂ = m₂g/k = {0} см', fmt(dl2))]
      };
    }
  });
  P({
    id: 'w5-stress-strain', world: 5, title: L('Кернеу, салыстырмалы ұзару, Юнг модулі'),
    source: KONSP + ' (σ = F/S, ε = Δl/l₀, E = Fl₀/(SΔl))', status: 'ok',
    gen: function (r) {
      var l0 = r.pick([2, 3, 4, 5]), S = r.pick([1, 2, 4]), F = r.pick([50, 100, 150, 200]), E = r.pick([70, 100, 120, 200]);
      var dl = Math.round(F * l0 / (E * 1e9 * S * 1e-6) * 1e5) / 100; // мм, 2 знака
      var sigma = F / (S * 1e-6), eps = dl / 1000 / l0, Ecalc = sigma / eps;
      return {
        text: L('Ұзындығы l₀ = {0} м, көлденең қимасының ауданы S = {1} мм² сымға F = {2} Н күш түсірілгенде, ол Δl = {3} мм-ге ұзарды. Механикалық кернеуді (МПа), салыстырмалы ұзаруды (%) және Юнг модулін (ГПа) табыңыз.', fmt(l0), fmt(S), fmt(F), fixed(dl, 2)),
        answers: [
          { key: 'sigma', label: 'σ', unit: L('МПа'), value: sigma / 1e6 },
          { key: 'eps', label: 'ε', unit: '%', value: eps * 100 },
          { key: 'E', label: 'E', unit: L('ГПа'), value: Ecalc / 1e9 }
        ],
        hints: [L('1 мм² = 10⁻⁶ м², 1 МПа = 10⁶ Па, 1 ГПа = 10⁹ Па.'), L('ε = Δl/l₀ (бірдей бірліктерде), E = σ/ε.')],
        steps: [L('σ = F/S = {0} / {1}·10⁻⁶ = {2} МПа', fmt(F), fmt(S), fmt(sigma / 1e6)),
          'ε = Δl/l₀ = ' + fmt(dl / 1000, 3) + ' / ' + fmt(l0) + ' = ' + fmt(eps * 100) + ' %',
          L('E = σ/ε = {0} ГПа', fmt(Ecalc / 1e9))]
      };
    }
  });
  P({
    id: 'w5-young-elong', world: 5, title: L('Сымның ұзаруы (Юнг модулі берілген)'),
    source: KONSP + ' (σ = Eε ⇒ Δl = Fl₀/(ES))', status: 'ok',
    gen: function (r) {
      var E = r.pick([70, 100, 200]), d = r.pick([1, 1.5, 2]), l0 = r.pick([1, 2, 2.5, 4]), m = r.pick([2, 5, 10]);
      var S = PI * d * d / 4 * 1e-6, F = m * G, dl = F * l0 / (E * 1e9 * S) * 1000;
      return {
        text: L('Ұзындығы l₀ = {0} м, диаметрі d = {1} мм сым тік ілінген. Оның ұшына массасы m = {2} кг жүк ілінді. Сым материалының Юнг модулі E = {3} ГПа. Механикалық кернеуді (МПа) және сымның ұзаруын (мм) табыңыз. (g = 9,8 м/с²)', fmt(l0), fmt(d), fmt(m), fmt(E)),
        answers: [
          { key: 'sigma', label: 'σ', unit: L('МПа'), value: F / S / 1e6 },
          { key: 'dl', label: 'Δl', unit: L('мм'), value: dl }
        ],
        hints: [L('S = πd²/4; d-ны метрге айналдырыңыз.'), 'σ = mg/S, Δl = σl₀/E.'],
        steps: [L('S = πd²/4 = {0} мм²;  F = mg = {1} Н', fmt(S * 1e6), fmt(F)), L('σ = F/S = {0} МПа', fmt(F / S / 1e6)), L('Δl = σl₀/E = {0} мм', fmt(dl))]
      };
    }
  });
  P({
    id: 'w5-k-from-E', world: 5, title: L('Стерженнің қатаңдығы k = ES/l₀'),
    source: KONSP + ' (F = ESΔl/l₀ = kΔl ⇒ k = ES/l₀)', status: 'ok',
    gen: function (r) {
      var E = r.pick([70, 100, 200]), S = r.pick([1, 2, 5, 10]), l0 = r.pick([0.5, 1, 2]), dl = r.pick([0.1, 0.2, 0.5]);
      var k = E * 1e9 * S * 1e-6 / l0, F = k * dl / 1000;
      return {
        text: L('Юнг модулі E = {0} ГПа материалдан жасалған ұзындығы l₀ = {1} м, көлденең қимасы S = {2} мм² стерженнің қатаңдығын (кН/м) табыңыз. Оны Δl = {3} мм-ге созу үшін қандай күш (Н) қажет?', fmt(E), fmt(l0), fmt(S), fmt(dl)),
        answers: [
          { key: 'k', label: 'k', unit: L('кН/м'), value: k / 1000 },
          { key: 'F', label: 'F', unit: L('Н'), value: F }
        ],
        hints: [L('k = ES/l₀, S-ты м²-ге айналдырыңыз (1 мм² = 10⁻⁶ м²).'), 'F = kΔl.'],
        steps: [L('k = ES/l₀ = {0} кН/м', fmt(k / 1000)), L('F = kΔl = {0} Н', fmt(F))]
      };
    }
  });
  P({
    id: 'w5-springs', world: 5, title: L('Серіппелерді тізбектей және параллель қосу'),
    source: L('{0} (1/k = 1/k₁ + 1/k₂; k = k₁ + k₂); задачник УМК 2.123, 2.124', KONSP), status: 'ok',
    gen: function (r) {
      var k1 = r.pick([100, 200, 300, 400]), k2 = r.pick([100, 150, 200, 600]), m = r.pick([0.5, 1, 2]);
      var ks = k1 * k2 / (k1 + k2), kp = k1 + k2, F = m * G;
      return {
        text: L('Қатаңдықтары k₁ = {0} Н/м және k₂ = {1} Н/м екі серіппе берілген. Оларды тізбектей және параллель қосқандағы жалпы қатаңдықты табыңыз. Массасы m = {2} кг жүкті ілгенде әр жағдайдағы ұзару қандай (см)? (g = 9,8 м/с²)', fmt(k1), fmt(k2), fmt(m)),
        answers: [
          { key: 'ks', label: L('k_тізб'), unit: L('Н/м'), value: ks },
          { key: 'kp', label: L('k_пар'), unit: L('Н/м'), value: kp },
          { key: 'xs', label: L('x_тізб'), unit: L('см'), value: F / ks * 100 },
          { key: 'xp', label: L('x_пар'), unit: L('см'), value: F / kp * 100 }
        ],
        hints: [L('Тізбектей: 1/k = 1/k₁ + 1/k₂ (күш бірдей, ұзарулар қосылады).'), L('Параллель: k = k₁ + k₂ (ұзару бірдей, күштер қосылады).')],
        steps: [L('k_тізб = k₁k₂/(k₁ + k₂) = {0} Н/м', fmt(ks)), L('k_пар = k₁ + k₂ = {0} Н/м', fmt(kp)),
          L('x = mg/k: {0} см және {1} см', fmt(F / ks * 100), fmt(F / kp * 100))]
      };
    }
  });
  P({
    id: 'w5-spring-work', world: 5, title: L('Серіппені сығу жұмысы'),
    source: L('Задачник УМК 2.116 (29,4 Н → 1 см, 20 см сығу жұмысы); E = kx²/2 – конспект'), status: 'ok',
    gen: function (r) {
      var F = r.pick([9.8, 19.6, 29.4, 49]), x1 = r.pick([0.5, 1, 2]), x2 = r.pick([5, 10, 20]);
      var k = F / (x1 / 100), A = k * (x2 / 100) * (x2 / 100) / 2;
      return {
        text: L('Вагон буферінің серіппесі F = {0} Н күштің әсерінен x₁ = {1} см-ге сығылады. Серіппенің қатаңдығын және оны x₂ = {2} см-ге сығу үшін атқарылатын жұмысты табыңыз.', fmt(F), fmt(x1), fmt(x2)),
        answers: [
          { key: 'k', label: 'k', unit: L('Н/м'), value: k },
          { key: 'A', label: 'A', unit: L('Дж'), value: A }
        ],
        hints: [L('k = F/x₁ (x₁ метрмен).'), L('Серпімділік күші x-ке пропорционал өседі, сондықтан A = kx²/2 (Fx емес!).')],
        steps: [L('k = F/x₁ = {0} / {1} = {2} Н/м', fmt(F), fmt(x1 / 100), fmt(k)), L('A = kx₂²/2 = {0}·{1}²/2 = {2} Дж', fmt(k), fmt(x2 / 100), fmt(A))]
      };
    }
  });
  P({
    id: 'w5-cut-spring', world: 5, title: L('Кесілген серіппе'),
    source: L('{0} (серіппені екіге кессе – 2k; параллель k₁ + k₂)', KONSP), status: 'ok',
    gen: function (r) {
      var k = r.pick([50, 80, 100, 120, 200]), m = r.pick([0.2, 0.4, 0.5, 1]);
      var kh = 2 * k, kpp = 4 * k, x = m * G / kpp * 100;
      return {
        text: L('Қатаңдығы k = {0} Н/м серіппені тең екі бөлікке кесті. Әр бөліктің қатаңдығы қандай? Осы екі жартыны параллель жалғап, массасы m = {1} кг жүк ілсе, жалпы қатаңдық пен ұзару (см) қандай болады? (g = 9,8 м/с²)', fmt(k), fmt(m)),
        answers: [
          { key: 'kh', label: L('k_жарты'), unit: L('Н/м'), value: kh },
          { key: 'kpp', label: L('k_пар'), unit: L('Н/м'), value: kpp },
          { key: 'x', label: 'x', unit: L('см'), value: x }
        ],
        hints: [L('Бірдей күште жарты серіппенің ұзаруы екі есе аз – демек қатаңдығы 2k.'), L('Параллель: 2k + 2k = 4k.')],
        steps: [L('k_жарты = 2k = {0} Н/м', fmt(kh)), L('k_пар = 2k + 2k = {0} Н/м', fmt(kpp)), L('x = mg/k_пар = {0} см', fmt(x))]
      };
    }
  });

  // ================= Мир 7: сұйықтар механикасы =================
  // Источники: Дәріс 10 (Sv = const, Бернулли); конспект стр. 13–15 (ρgh, Паскаль, Архимед, Стокс, Re = vl/ν, Re_кр = 2300);
  // задачник УМК §4 (4.3 – ағын қашықтығы, 4.7 – бояуыш пульт, 4.12 – тұтқырлық, 4.20 – ламинарлық шек).
  var KON7 = L('Конспект (Механика қосымша.pdf, 14–15 б.)');
  // gen – ілік септік, dat – барыс септік
  var LIQ = [{ gen: L('судың'), dat: L('суға'), rho: 1000 }, { gen: L('керосиннің'), dat: L('керосинге'), rho: 800 }, { gen: L('теңіз суының'), dat: L('теңіз суына'), rho: 1030 }, { gen: L('глицериннің'), dat: L('глицеринге'), rho: 1260 }];
  P({
    id: 'w7-hydrostatic', world: 7, title: L('Гидростатикалық қысым'),
    source: KON7 + ' (p = ρgh)', status: 'ok',
    gen: function (r) {
      var Lval = r.pick(LIQ), h = r.pick([0.5, 1.2, 2, 3.5, 5]), S = r.pick([0.02, 0.05, 0.1, 0.25]);
      var pr = Lval.rho * G * h;
      return {
        text: L('Ыдыстағы {0} (ρ = {1} кг/м³) биіктігі h = {2} м. Ыдыс түбіне түсетін гидростатикалық қысымды (кПа) және ауданы S = {3} м² түбіне түсетін қысым күшін (Н) табыңыз. Атмосфералық қысымды ескермеңіз. (g = 9,8 м/с²)', Lval.gen, fmt(Lval.rho), fmt(h), fmt(S)),
        answers: [
          { key: 'p', label: 'p', unit: L('кПа'), value: pr / 1000 },
          { key: 'F', label: 'F', unit: L('Н'), value: pr * S }
        ],
        hints: [L('p = ρgh – ыдыстың пішініне тәуелді емес.'), 'F = pS.'],
        steps: [L('p = ρgh = {0}·9,8·{1} = {2} Па = {3} кПа', fmt(Lval.rho), fmt(h), fmt(pr), fmt(pr / 1000)), L('F = pS = {0} Н', fmt(pr * S))]
      };
    }
  });
  P({
    id: 'w7-pascal', world: 7, title: L('Гидравликалық пресс (Паскаль заңы)'),
    source: KON7 + ' (F₁/S₁ = F₂/S₂, F₁l₁ = F₂l₂)', status: 'ok',
    gen: function (r) {
      var S1 = r.pick([2, 4, 5, 10]), k = r.pick([20, 50, 100, 200]), F1 = r.pick([50, 100, 150, 200]), l1 = r.pick([10, 15, 20, 30]);
      var S2 = S1 * k, F2 = F1 * S2 / S1, l2 = F1 * l1 / F2;
      return {
        text: L('Гидравликалық престің кіші поршенінің ауданы S₁ = {0} см², үлкен поршенінің ауданы S₂ = {1} см². Кіші поршеньге F₁ = {2} Н күш түсірілді. Үлкен поршень қандай күшпен әсер етеді? Кіші поршень l₁ = {3} см-ге төмен түссе, үлкен поршень қаншаға көтеріледі (мм)?', fmt(S1), fmt(S2), fmt(F1), fmt(l1)),
        answers: [
          { key: 'F2', label: 'F₂', unit: L('Н'), value: F2 },
          { key: 'l2', label: 'l₂', unit: L('мм'), value: l2 * 10 }
        ],
        hints: [L('Паскаль заңы: қысым бірдей, F₁/S₁ = F₂/S₂.'), L('Жұмыс бірдей: F₁l₁ = F₂l₂ (күштен ұтсақ, жолдан ұтыламыз).')],
        steps: [L('F₂ = F₁S₂/S₁ = {0} Н', fmt(F2)), L('l₂ = F₁l₁/F₂ = {0} см = {1} мм', fmt(l2), fmt(l2 * 10))]
      };
    }
  });
  P({
    id: 'w7-archimedes', world: 7, title: L('Архимед күші және сұйықтағы салмақ'),
    source: L('{0} (F_A = ρ_с gV)', KON7), status: 'ok',
    gen: function (r) {
      var Lval = r.pick(LIQ), V = r.pick([0.2, 0.5, 1, 2, 4]), rb = r.pick([2700, 7800, 8900, 11300]);
      var Vm = V / 1000, FA = Lval.rho * G * Vm, P0 = rb * G * Vm;
      return {
        text: L('Көлемі V = {0} дм³, тығыздығы ρ_д = {1} кг/м³ дене {2} (ρ_с = {3} кг/м³) толық батырылған. Денеге әсер ететін Архимед күшін және дененің сұйық ішіндегі салмағын табыңыз. (g = 9,8 м/с²)', fmt(V), fmt(rb), Lval.dat, fmt(Lval.rho)),
        answers: [
          { key: 'FA', label: 'F_A', unit: L('Н'), value: FA },
          { key: 'P', label: L('P_сұйықта'), unit: L('Н'), value: P0 - FA }
        ],
        hints: [L('1 дм³ = 10⁻³ м³; F_A = ρ_с gV – ρ сұйықтікі.'), L('Сұйықтағы салмақ: P = mg − F_A = (ρ_д − ρ_с)gV.')],
        steps: [L('F_A = ρ_с gV = {0} Н', fmt(FA)), L('mg = ρ_д gV = {0} Н', fmt(P0)), L('P = mg − F_A = {0} Н', fmt(P0 - FA))]
      };
    }
  });
  P({
    id: 'w7-continuity', world: 7, title: L('Үзіліссіздік теңдеуі'),
    source: L('Дәріс 10 (Sv = const); {0} (S₁v₁ = S₂v₂)', KON7), status: 'ok',
    gen: function (r) {
      var d1 = r.pick([4, 5, 6, 8, 10]), d2 = r.pick([1, 2, 2.5, 3]), v1 = r.pick([0.5, 1, 1.5, 2]);
      var S1 = PI * Math.pow(d1 / 100, 2) / 4, v2 = v1 * Math.pow(d1 / d2, 2), Q = S1 * v1 * 1000;
      return {
        text: L('Диаметрі d₁ = {0} см құбырдан су v₁ = {1} м/с жылдамдықпен ағады. Құбыр жіңішкеріп, диаметрі d₂ = {2} см болады. Жіңішке бөліктегі жылдамдықты және көлемдік шығынды (1 секундта өтетін су көлемі, л/с) табыңыз.', fmt(d1), fmt(v1), fmt(d2)),
        answers: [
          { key: 'v2', label: 'v₂', unit: L('м/с'), value: v2 },
          { key: 'Q', label: 'Q', unit: L('л/с'), value: Q }
        ],
        hints: ['S₁v₁ = S₂v₂, S = πd²/4 ⇒ v₂ = v₁(d₁/d₂)².', L('Q = S₁v₁ (м³/с), 1 м³ = 1000 л.')],
        steps: [L('v₂ = v₁(d₁/d₂)² = {0}·({1}/{2})² = {3} м/с', fmt(v1), fmt(d1), fmt(d2), fmt(v2)), L('S₁ = πd₁²/4 = {0} м²;  Q = S₁v₁ = {1} л/с', fmt(S1), fmt(Q))]
      };
    }
  });
  P({
    id: 'w7-bernoulli-pipe', world: 7, title: L('Горизонталь құбырдағы қысымдар айырымы'),
    source: L('Дәріс 10 ((57)); {0} (ρv²/2 + ρgh + p = const; S₁v₁ = S₂v₂)', KON7), status: 'ok',
    gen: function (r) {
      var v1 = r.pick([0.5, 1, 1.5, 2]), ratio = r.pick([2, 3, 4]), rho = 1000;
      var v2 = v1 * ratio, dp = rho * (v2 * v2 - v1 * v1) / 2, dh = dp / (rho * G);
      return {
        text: L('Горизонталь құбырдың кең бөлігінде су v₁ = {0} м/с жылдамдықпен ағады. Жіңішке бөлігінің көлденең қимасы S₂ = S₁/{1}. Жіңішке бөліктегі жылдамдықты, кең және жіңішке бөліктердегі қысымдар айырымын (Па) және екі манометрлік түтіктегі су деңгейлерінің айырымын (см) табыңыз. ρ = 1000 кг/м³, g = 9,8 м/с².', fmt(v1), ratio),
        answers: [
          { key: 'v2', label: 'v₂', unit: L('м/с'), value: v2 },
          { key: 'dp', label: 'p₁ − p₂', unit: L('Па'), value: dp },
          { key: 'dh', label: 'Δh', unit: L('см'), value: dh * 100 }
        ],
        hints: [L('Үзіліссіздік: v₂ = v₁S₁/S₂.'), L('h бірдей ⇒ p₁ + ρv₁²/2 = p₂ + ρv₂²/2.'), 'Δp = ρgΔh.'],
        steps: [L('v₂ = {0}v₁ = {1} м/с', ratio, fmt(v2)), L('p₁ − p₂ = ρ(v₂² − v₁²)/2 = {0} Па', fmt(dp)), L('Δh = Δp/(ρg) = {0} см', fmt(dh * 100))]
      };
    }
  });
  P({
    id: 'w7-torricelli', world: 7, title: L('Ыдыстағы тесіктен аққан су'),
    source: L('Задачник УМК 4.3 (v = √(2gh) – УМК §4 кіріспесі)'), status: 'ok',
    gen: function (r) {
      var h1 = r.pick([16, 20, 25, 36, 49]), h2 = r.pick([9, 16, 25, 36]);
      var v = Math.sqrt(2 * G * h2 / 100), x = 2 * Math.sqrt(h1 * h2);
      return {
        text: L('Стол үстінде тұрған ыдыстың бүйір бетіндегі кішкене тесік ыдыс түбінен h₁ = {0} см биіктікте, ал су деңгейінен h₂ = {1} см төменде орналасқан. Су деңгейі тұрақты. Судың тесіктен ағып шығу жылдамдығын және ағынның стол үстіне түсетін горизонталь қашықтығын (см) табыңыз. (g = 9,8 м/с²)', fmt(h1), fmt(h2)),
        answers: [
          { key: 'v', label: 'v', unit: L('м/с'), value: v },
          { key: 'x', label: 'x', unit: L('см'), value: x }
        ],
        hints: [L('Бернулли теңдеуінен v = √(2gh₂) (h₂ – тесіктен су бетіне дейін).'), L('Ағын горизонталь лақтырылған дене сияқты: t = √(2h₁/g), x = vt = 2√(h₁h₂).')],
        steps: [L('v = √(2gh₂) = {0} м/с', fmt(v)), L('t = √(2h₁/g) = {0} с', fmt(Math.sqrt(2 * h1 / 100 / G))), L('x = vt = 2√(h₁h₂) = {0} см', fmt(x))]
      };
    }
  });
  P({
    id: 'w7-sprayer', world: 7, title: L('Бояуыш пульттің қысымы'),
    source: L('Задачник УМК 4.7 (p = ρv²/2 – Бернулли теңдеуінен)'), status: 'ok',
    gen: function (r) {
      var v = r.pick([10, 15, 20, 25, 30]), rho = r.pick([800, 900, 1000, 1200]);
      var pr = rho * v * v / 2;
      return {
        text: L('Бояуыш пульттен тығыздығы ρ = {0} кг/м³ сұйық бояу v = {1} м/с жылдамдықпен ағып шығады. Компрессор жасайтын артық қысымды (кПа) табыңыз. Пульттің ішіндегі бояу жылдамдығын ескермеңіз.', fmt(rho), fmt(v)),
        answers: [{ key: 'p', label: 'p', unit: L('кПа'), value: pr / 1000 }],
        hints: [L('Бернулли: p + 0 = 0 + ρv²/2 (биіктік бірдей, ішіндегі жылдамдық ≈ 0).')],
        steps: [L('p = ρv²/2 = {0}·{1}²/2 = {2} Па = {3} кПа', fmt(rho), fmt(v), fmt(pr), fmt(pr / 1000))]
      };
    }
  });
  P({
    id: 'w7-stokes', world: 7, title: L('Тұтқырлықты Стокс әдісімен анықтау'),
    source: L('Задачник УМК 4.12; {0} (F = 6πηrv, F_A = ρgV)', KON7), status: 'ok',
    gen: function (r) {
      var d = r.pick([1, 1.5, 2, 3]), rhoB = r.pick([7800, 11300]), Lval = r.pick([{ n: L('кастор майы'), rho: 960 }, { n: L('глицерин'), rho: 1260 }]);
      var eta = r.pick([0.8, 1, 1.2, 1.5]);
      var rad = d / 2000, v = 2 * rad * rad * G * (rhoB - Lval.rho) / (9 * eta);
      var vmm = Math.round(v * 1e5) / 100; // мм/с, 2 знака
      var vr = vmm / 1000, etaC = 2 * rad * rad * G * (rhoB - Lval.rho) / (9 * vr);
      return {
        text: L('Диаметрі d = {0} мм, тығыздығы ρ_ш = {1} кг/м³ шарик {2} (ρ_с = {3} кг/м³) толтырылған кең ыдыста v = {4} мм/с тұрақты жылдамдықпен түсіп келеді. Сұйықтың динамикалық тұтқырлығын (Па·с) табыңыз. (g = 9,8 м/с²)', fmt(d), fmt(rhoB), Lval.n, fmt(Lval.rho), fixed(vmm, 2)),
        answers: [{ key: 'eta', label: 'η', unit: L('Па·с'), value: etaC }],
        hints: [L('Тұрақты жылдамдықта: mg = F_A + F_c, яғни ρ_ш gV = ρ_с gV + 6πηrv.'), L('V = (4/3)πr³ ⇒ η = 2r²g(ρ_ш − ρ_с)/(9v).')],
        steps: [L('r = d/2 = {0} мм', fmt(rad * 1000)), L('η = 2r²g(ρ_ш − ρ_с)/(9v) = {0} Па·с', fmt(etaC))]
      };
    }
  });
  P({
    id: 'w7-reynolds', world: 7, title: L('Рейнольдс саны: ламинарлық па, турбулентті ме?'),
    source: L('{0} (Re = vl/ν, Re_кр = 2300); задачник УМК 4.20', KON7), status: 'ok',
    gen: function (r) {
      var Q = r.pick([20, 50, 100, 200]), d = r.pick([1, 2, 3, 5]), nu = 1e-6;
      var S = PI * Math.pow(d / 100, 2) / 4, v = Q * 1e-6 / S, Re = v * (d / 100) / nu, dmax = 4 * Q * 1e-6 / (PI * nu * 2300);
      return {
        text: L('Диаметрі d = {0} см құбырдан 1 секундта Q = {1} см³ су ағып өтеді. Судың кинематикалық тұтқырлығы ν = 10⁻⁶ м²/с. Ағыс жылдамдығын (см/с) және Рейнольдс санын (l = d) табыңыз. Re_кр = 2300 деп алып, осы шығында ағыс ламинарлық болып қалатын құбыр диаметрінің ең кіші мәнін (см) табыңыз.', fmt(d), fmt(Q)),
        answers: [
          { key: 'v', label: 'v', unit: L('см/с'), value: v * 100 },
          { key: 'Re', label: 'Re', unit: '', value: Re },
          { key: 'dmin', label: 'd_min', unit: L('см'), value: dmax * 100 }
        ],
        hints: ['v = Q/S, S = πd²/4.', L('Re = vd/ν = 4Q/(πdν) – d артқанда Re кемиді.'), L('Re = 2300 болатын d: d = 4Q/(πν·2300).')],
        steps: [L('v = Q/S = {0} см/с', fmt(v * 100)), (Re < 2300 ? L('Re = vd/ν = {0} < 2300 – ламинарлық', fmt(Re)) : L('Re = vd/ν = {0} ≥ 2300 – турбулентті', fmt(Re))), L('d_min = 4Q/(πν·2300) = {0} см', fmt(dmax * 100))]
      };
    }
  });

  // ================= Мир 8: инерциалды емес жүйе және СТО =================
  // Источники: Дәріс 7 (a = a′ + a₀, F_и = −ma₀), Дәріс 9 (Галилей), конспект стр. 11–13 (СТО; c = 3·10⁸ м/с).
  // Ошибки конспекта (√0,51 ≈ 0,7; E = m₀c² + p²c⁴) в задачи не перенесены.
  var CL = 3e8;
  function gam(b) { return 1 / Math.sqrt(1 - b * b); }
  P({
    id: 'w8-lift', world: 8, title: L('Лифттегі салмақ және инерция күші'),
    source: L('Дәріс 7 (F_и = −ma₀); конспект (P = m(g ± a))'), status: 'ok',
    gen: function (r) {
      var m = r.pick([50, 60, 70, 80]), a = r.pick([1, 1.5, 2, 2.5, 3]), up = r.pick([true, false]);
      var Fi = m * a, P1 = m * (G + (up ? a : -a));
      return {
        text: up ? L('Массасы m = {0} кг адам лифтте таразыда тұр. Лифт жоғары қарай a = {1} м/с² үдеумен қозғала бастады. Лифтпен байланысқан (инерциалды емес) жүйеде адамға әсер ететін инерция күшінің шамасын және таразының көрсетуін (салмақты) табыңыз. (g = 9,8 м/с²)', fmt(m), fmt(a))
          : L('Массасы m = {0} кг адам лифтте таразыда тұр. Лифт төмен қарай a = {1} м/с² үдеумен қозғала бастады. Лифтпен байланысқан (инерциалды емес) жүйеде адамға әсер ететін инерция күшінің шамасын және таразының көрсетуін (салмақты) табыңыз. (g = 9,8 м/с²)', fmt(m), fmt(a)),
        answers: [
          { key: 'Fi', label: L('|F_и|'), unit: L('Н'), value: Fi },
          { key: 'P', label: 'P', unit: L('Н'), value: P1 }
        ],
        hints: [L('Инерция күші F_и = −ma₀ – лифт үдеуіне қарсы бағытталған.'), L('Лифт жүйесінде адам тыныштықта: N = mg {0} ma, салмақ P = N.', (up ? '+' : '−'))],
        steps: [(up ? L('|F_и| = ma = {0} Н (төмен бағытталған)', fmt(Fi)) : L('|F_и| = ma = {0} Н (жоғары бағытталған)', fmt(Fi))), L('P = m(g {0} a) = {1} Н', (up ? '+' : '−'), fmt(P1))]
      };
    }
  });
  P({
    id: 'w8-wagon', world: 8, title: L('Үдемелі вагондағы маятник'),
    source: L('Дәріс 7 (инерциалды емес жүйеде ma′ = F + F_и)'), status: 'ok',
    gen: function (r) {
      var a = r.pick([0.5, 1, 2, 3, 4.9]), m = r.pick([0.1, 0.2, 0.5, 1]);
      var al = Math.atan(a / G) * 180 / PI, T = m * Math.sqrt(G * G + a * a);
      return {
        text: L('Вагон горизонталь бағытта a₀ = {0} м/с² үдеумен қозғалады. Вагон төбесіне жіппен массасы m = {1} кг шар ілінген. Вагон жүйесінде шар тыныштықта. Жіптің тік сызықтан ауытқу бұрышын (градус) және жіптің керілу күшін табыңыз. (g = 9,8 м/с²)', fmt(a), fmt(m)),
        answers: [
          { key: 'al', label: 'α', unit: '°', value: al },
          { key: 'T', label: 'T', unit: L('Н'), value: T }
        ],
        hints: [L('Вагон жүйесінде шарға mg, T және инерция күші F_и = ma₀ (артқа) әсер етеді, қосындысы нөл.'), 'tg α = ma₀/(mg) = a₀/g, T = m√(g² + a₀²).'],
        steps: ['tg α = a₀/g = ' + fmt(a / G) + ' ⇒ α = ' + fmt(al) + '°', L('T = m√(g² + a₀²) = {0} Н', fmt(T))]
      };
    }
  });
  P({
    id: 'w8-galileo', world: 8, title: L('Галилей түрлендірулері'),
    source: L('Дәріс 9 ((51)–(54): x = x′ + vt, u = u′ + v)'), status: 'ok',
    gen: function (r) {
      var v = r.pick([10, 15, 20, 25]), u1 = r.pick([1, 1.5, 2]), t = r.pick([10, 20, 30, 60]), x1 = r.pick([5, 10, 20]);
      var u = v + u1, x = x1 + u1 * t + v * t;
      return {
        text: L('Поезд жерге қатысты v = {0} м/с жылдамдықпен қозғалады. Вагонның ішінде жолаушы поезд қозғалысы бағытымен вагонға қатысты u′ = {1} м/с жылдамдықпен жүріп келеді. t = 0 мезетте екі жүйенің бас нүктелері беттеседі, ал жолаушы вагон жүйесінде x′₀ = {2} м нүктеде тұр. Жолаушының жерге қатысты жылдамдығын және t = {3} с мезеттегі жердегі координатасын табыңыз.', fmt(v), fmt(u1), fmt(x1), fmt(t)),
        answers: [
          { key: 'u', label: 'u', unit: L('м/с'), value: u },
          { key: 'x', label: 'x', unit: L('м'), value: x }
        ],
        hints: [L('Галилейдің жылдамдықтарды қосу заңы: u = u′ + v.'), L('x = x′ + vt, мұндағы x′ = x′₀ + u′t.')],
        steps: [L('u = u′ + v = {0} м/с', fmt(u)), L('x′ = x′₀ + u′t = {0} м;  x = x′ + vt = {1} м', fmt(x1 + u1 * t), fmt(x))]
      };
    }
  });
  P({
    id: 'w8-length', world: 8, title: L('Ұзындықтың релятивистік қысқаруы'),
    source: L('Конспект (l = l₀√(1 − β²), η = Δl/l₀·100 %; мысал l₀ = 170 см, v = 0,5c)'), status: 'ok',
    gen: function (r) {
      var l0 = r.pick([1, 1.7, 2, 5, 10]), b = r.pick([0.5, 0.6, 0.8, 0.9, 0.95]);
      var l = l0 * Math.sqrt(1 - b * b), eta = (l0 - l) / l0 * 100;
      return {
        text: L('Тыныштықтағы ұзындығы l₀ = {0} м стержень өз бойымен v = {1}c жылдамдықпен қозғалады. Қозғалмайтын бақылаушы өлшеген стерженнің ұзындығын және ұзындықтың салыстырмалы қысқаруын (%) табыңыз.', fmt(l0), fmt(b)),
        answers: [
          { key: 'l', label: 'l', unit: L('м'), value: l },
          { key: 'eta', label: 'η', unit: '%', value: eta }
        ],
        hints: ['β = v/c, l = l₀√(1 − β²).', 'η = (l₀ − l)/l₀·100 %.'],
        steps: ['√(1 − β²) = √(1 − ' + fmt(b * b) + ') = ' + fmt(Math.sqrt(1 - b * b), 4), L('l = {0} м', fmt(l)), 'η = ' + fmt(eta) + ' %']
      };
    }
  });
  P({
    id: 'w8-time', world: 8, title: L('Уақыттың баяулауы'),
    source: L('Конспект (τ = τ₀/√(1 − β²); мысал τ = 2τ₀ ⇒ v = 0,866c)'), status: 'ok',
    gen: function (r) {
      var t0 = r.pick([1, 2, 5, 10]), b = r.pick([0.6, 0.8, 0.9, 0.99]), n = r.pick([1.25, 1.5, 2, 3, 5]);
      var t = t0 * gam(b), bn = Math.sqrt(1 - 1 / (n * n));
      return {
        text: L('Ракетадағы сағат бойынша оқиға τ₀ = {0} с созылды. Ракета Жерге қатысты v = {1}c жылдамдықпен ұшады. 1) Жердегі бақылаушы үшін оқиғаның ұзақтығы қандай? 2) Қозғалыстағы сағаттың уақыты Жердегі бақылаушы үшін n = {2} есе баяу өтуі үшін ракета жылдамдығы қандай болуы керек (c үлесімен)?', fmt(t0), fmt(b), fmt(n)),
        answers: [
          { key: 't', label: 'τ', unit: L('с'), value: t },
          { key: 'bn', label: 'v/c', unit: '', value: bn }
        ],
        hints: ['τ = τ₀/√(1 − β²).', 'τ = nτ₀ ⇒ 1 − β² = 1/n² ⇒ β = √(1 − 1/n²).'],
        steps: [L('τ = {0}/√(1 − {1}) = {2} с', fmt(t0), fmt(b * b, 4), fmt(t)), 'β = √(1 − 1/' + fmt(n * n) + ') = ' + fmt(bn, 3) + ' ⇒ v = ' + fmt(bn, 3) + 'c']
      };
    }
  });
  P({
    id: 'w8-mass', world: 8, title: L('Релятивистік масса'),
    source: L('Конспект (m = m₀/√(1 − β²); мысал m₀ = 70 кг, v = 0,7c – конспектте √0,51 қате алынған)'), status: 'ok',
    gen: function (r) {
      var m0 = r.pick([1, 10, 50, 70, 100]), b = r.pick([0.5, 0.6, 0.7, 0.8, 0.9]);
      var m = m0 * gam(b);
      return {
        text: L('Тыныштық массасы m₀ = {0} кг дене v = {1}c жылдамдықпен қозғалады. Дененің релятивистік массасын және массаның өсімшесін Δm = m − m₀ табыңыз.', fmt(m0), fmt(b)),
        answers: [
          { key: 'm', label: 'm', unit: L('кг'), value: m },
          { key: 'dm', label: 'Δm', unit: L('кг'), value: m - m0 }
        ],
        hints: ['m = m₀/√(1 − β²), β = v/c.', L('Абайлаңыз: √(1 − 0,49) = √0,51 ≈ 0,714, ал 0,7 емес!')],
        steps: ['√(1 − β²) = √' + fmt(1 - b * b, 3) + ' = ' + fmt(Math.sqrt(1 - b * b), 4), L('m = {0} кг;  Δm = {1} кг', fmt(m), fmt(m - m0))]
      };
    }
  });
  P({
    id: 'w8-energy', world: 8, title: L('Релятивистік энергия және импульс'),
    source: L('Конспект (E₀ = m₀c², E = mc², E_к = E − E₀, p = m₀v/√(1 − β²))'), status: 'ok',
    gen: function (r) {
      var m0 = r.pick([0.5, 1, 2, 5]), b = r.pick([0.6, 0.8, 0.9]);
      var g = gam(b), E0 = m0 * CL * CL, E = g * E0, pp = g * m0 * b * CL;
      return {
        text: L('Тыныштық массасы m₀ = {0} кг дене v = {1}c жылдамдықпен қозғалады (c = 3·10⁸ м/с). Тыныштық энергиясын, толық энергиясын және кинетикалық энергиясын (10¹⁶ Дж бірлігімен), импульсін (10⁸ кг·м/с бірлігімен) табыңыз.', fmt(m0), fmt(b)),
        answers: [
          { key: 'E0', label: 'E₀', unit: L('·10¹⁶ Дж'), value: E0 / 1e16 },
          { key: 'E', label: 'E', unit: L('·10¹⁶ Дж'), value: E / 1e16 },
          { key: 'Ek', label: L('E_к'), unit: L('·10¹⁶ Дж'), value: (E - E0) / 1e16 },
          { key: 'p', label: 'p', unit: L('·10⁸ кг·м/с'), value: pp / 1e8 }
        ],
        hints: ['E₀ = m₀c², E = mc² = E₀/√(1 − β²).', L('E_к = E − E₀ (mv²/2 емес!); p = m₀v/√(1 − β²).'), L('Тексеру: E² = E₀² + p²c².')],
        steps: [L('E₀ = m₀c² = {0}·10¹⁶ Дж', fmt(E0 / 1e16)), L('1/√(1 − β²) = {0} ⇒ E = {1}·10¹⁶ Дж', fmt(g, 4), fmt(E / 1e16)), L('E_к = E − E₀ = {0}·10¹⁶ Дж', fmt((E - E0) / 1e16)), L('p = {0}·10⁸ кг·м/с', fmt(pp / 1e8))]
      };
    }
  });
  P({
    id: 'w8-velocity-add', world: 8, title: L('Жылдамдықтарды релятивистік қосу'),
    source: L('Конспект (v = (v₁ + v₂)/(1 + v₁v₂/c²))'), status: 'ok',
    gen: function (r) {
      var b1 = r.pick([0.5, 0.6, 0.7, 0.8, 0.9]), b2 = r.pick([0.3, 0.5, 0.6, 0.8]);
      var bv = (b1 + b2) / (1 + b1 * b2);
      return {
        text: L('Ракета Жерге қатысты v₁ = {0}c жылдамдықпен ұшады. Ракетадан алға қарай ракетаға қатысты v₂ = {1}c жылдамдықпен зонд ұшырылды. Зондтың Жерге қатысты жылдамдығын (c үлесімен) табыңыз. Галилей заңы бойынша қандай болар еді?', fmt(b1), fmt(b2)),
        answers: [
          { key: 'v', label: 'v/c', unit: '', value: bv },
          { key: 'vg', label: L('v_Гал/c'), unit: '', value: b1 + b2 }
        ],
        hints: [L('v = (v₁ + v₂)/(1 + v₁v₂/c²) – c үлесімен: β = (β₁ + β₂)/(1 + β₁β₂).'), L('Галилей: v = v₁ + v₂ (c-дан асып кетуі мүмкін – бұл қате).')],
        steps: ['β = (' + fmt(b1) + ' + ' + fmt(b2) + ')/(1 + ' + fmt(b1 * b2) + ') = ' + fmt(bv, 3), L('Галилей бойынша: {0}c{1}', fmt(b1 + b2), (b1 + b2 > 1 ? L(' > c – мүмкін емес') : ''))]
      };
    }
  });

  function problemsFor(world) { return PROBLEMS.filter(function (p) { return p.world === world; }); }
  function problemById(id) { for (var i = 0; i < PROBLEMS.length; i++) if (PROBLEMS[i].id === id) return PROBLEMS[i]; return null; }

  // ---------- Лабораторные ----------
  var LABS = {};

  // №2 Математикалық маятник (экз. сұрақ 46)
  LABS.pendulum = {
    trueG: 9.81,           // «истинное» g, скрыто от студента
    lengths: [0.1, 0.2, 0.3, 0.4, 0.5], // м (по методичке 100…500 мм)
    N: 10,                 // число колебаний в одном опыте
    runs: 3,               // опытов на каждую длину
    sigma: 0.01,           // относительный шум секундомера/реакции (≈1 %)
    period: function (L, g) { return 2 * PI * Math.sqrt(L / (g || this.trueG)); },
    // одно измерение: время N колебаний, округлённое до 0,001 с
    measure: function (L, rng, sigma) {
      var s = sigma === undefined ? this.sigma : sigma;
      var t = this.N * this.period(L) * (1 + s * (rng ? rng.normal() : 0));
      return Math.round(t * 1000) / 1000;
    },
    // расчёт строки таблицы по измеренным временам
    row: function (L, times) {
      var tm = mean(times), T = tm / this.N, Y = T * T / (4 * PI * PI), g = 4 * PI * PI * L / (T * T);
      return { L: L, tMean: tm, T: T, Y: Y, g: g };
    },
    // итог по всем строкам
    summary: function (rows) {
      var gs = rows.map(function (r) { return r.g; });
      var e = errors(gs);
      var s = fitOrigin(rows.map(function (r) { return r.L; }), rows.map(function (r) { return r.Y; }));
      return { gMean: e.mean, deltas: e.deltas, dg: e.delta, eps: e.eps, slope: s, gGraph: 1 / s };
    }
  };

  // №1 Атвуд машинасы (экз. сұрақ 45). Массы в кг, длины в м.
  LABS.atwood = {
    trueG: 9.81,           // «истинное» g в симуляторе
    M: 0.063,              // скрытая масса грузов (по тетради ≈ 63 г)
    gCalc: 9.8,            // g, которое студент подставляет в формулы (как в методичке)
    masses: [0.0105, 0.0078, 0.0065],             // сақиналар m, кг
    pairs: [[0.15, 0.30], [0.20, 0.25], [0.30, 0.15]], // (S, L), м
    runs: 3,
    sigma: 0.01,           // шум измерения времени ≈ 1 %
    accel: function (m) { return this.trueG * m / (2 * this.M + m); },
    // время прохождения участка L с постоянной скоростью v = √(2aS)
    measure: function (m, S, L, rng, sigma) {
      var s = sigma === undefined ? this.sigma : sigma;
      var v = Math.sqrt(2 * this.accel(m) * S);
      var t = L / v * (1 + s * (rng ? rng.normal() : 0));
      return Math.round(t * 1000) / 1000;
    },
    row: function (m, S, L, times) {
      var tm = mean(times), v = L / tm, Y = v * v, a = Y / (2 * S);
      return { m: m, S: S, L: L, tMean: tm, v: v, Y: Y, a: a };
    },
    massFromA: function (m, a, g) { return m / 2 * ((g || this.gCalc) / a - 1); },
    // rows: все 9 строк. Итог по каждой массе сақина и по M
    summary: function (rows) {
      var self = this;
      var per = this.masses.map(function (m) {
        var rs = rows.filter(function (r) { return r.m === m; });
        var e = errors(rs.map(function (r) { return r.a; }));
        var slope = fitOrigin(rs.map(function (r) { return r.S; }), rs.map(function (r) { return r.Y; }));
        return { m: m, aMean: e.mean, da: e.delta, epsA: e.eps, aGraph: slope / 2, M: self.massFromA(m, e.mean) };
      });
      var eM = errors(per.map(function (p) { return p.M; }));
      per.forEach(function (p) { p.g = p.aMean * (2 * eM.mean + p.m) / p.m; });
      var eG = errors(per.map(function (p) { return p.g; }));
      return { per: per, MMean: eM.mean, dM: eM.delta, epsM: eM.eps, gMean: eG.mean, dg: eG.delta };
    }
  };

  // №4 Көлбеу жазықтық: үйкеліспен сырғанау (экз. сұрақ 49)
  LABS.friction = {
    trueG: 9.81,
    gCalc: 9.8,            // по методичке g = 9,8 м/с²
    muTrue: 0.20,          // скрытый коэффициент трения (тетрадь: μ ≈ 0,20)
    Lp: 1.0,               // полная длина плоскости, м
    S: 0.34,               // расстояние между датчиками, м
    heights: [0.28, 0.32, 0.38, 0.43], // H, м
    runs: 5,               // по тетради каждое время усреднено по 5 опытам
    sigma: 0.01,
    angle: function (H) { var s = H / this.Lp; return { sin: s, cos: Math.sqrt(1 - s * s), tg: s / Math.sqrt(1 - s * s) }; },
    accel: function (H) { var a = this.angle(H); return this.trueG * (a.sin - this.muTrue * a.cos); },
    measure: function (H, rng, sigma) {
      var s = sigma === undefined ? this.sigma : sigma;
      var t = Math.sqrt(2 * this.S / this.accel(H)) * (1 + s * (rng ? rng.normal() : 0));
      return Math.round(t * 1000) / 1000;
    },
    row: function (H, times) {
      var tm = mean(times), t2 = tm * tm, an = this.angle(H), a = 2 * this.S / t2;
      return { H: H, tMean: tm, t2: t2, tg: an.tg, cos: an.cos, a: a, mu: an.tg - a / (this.gCalc * an.cos) };
    },
    summary: function (rows) {
      var e = errors(rows.map(function (r) { return r.mu; }));
      return { muMean: e.mean, dmu: e.delta, eps: e.eps };
    }
  };

  // №5 Көлбеу жазықтық: үйкеліссіз сырғанау (экз. сұрақ 50)
  LABS.nofriction = {
    trueG: 9.81,
    gCalc: 9.8,
    // основная серия – арба 50 г; доп. серия – другие массы (проверка: a не зависит от m)
    cases: [
      { al: 1, S: 0.4, m: 0.05 }, { al: 1, S: 0.8, m: 0.05 },
      { al: 3, S: 0.4, m: 0.05 }, { al: 3, S: 0.8, m: 0.05 },
      { al: 3, S: 0.8, m: 0.10 }, { al: 3, S: 0.8, m: 0.15 }, { al: 3, S: 0.8, m: 0.20 }
    ],
    runs: 3,
    sigma: 0.01,
    accel: function (al) { return this.trueG * Math.sin(al * PI / 180); },
    measure: function (c, rng, sigma) {
      var s = sigma === undefined ? this.sigma : sigma;
      var t = Math.sqrt(2 * c.S / this.accel(c.al)) * (1 + s * (rng ? rng.normal() : 0));
      return Math.round(t * 1000) / 1000;
    },
    row: function (c, times) {
      var tm = mean(times), a = 2 * c.S / (tm * tm);
      return { al: c.al, S: c.S, m: c.m, tMean: tm, a: a, aTh: this.gCalc * Math.sin(c.al * PI / 180) };
    },
    // итог по каждому углу: ⟨a⟩, Δa, ε, теория и отклонение от неё
    summary: function (rows) {
      var self = this;
      return [1, 3].map(function (al) {
        var e = errors(rows.filter(function (r) { return r.al === al; }).map(function (r) { return r.a; }));
        var th = self.gCalc * Math.sin(al * PI / 180);
        return { al: al, aMean: e.mean, da: e.delta, eps: e.eps, aTh: th, dev: Math.abs(e.mean - th) / th * 100 };
      });
    }
  };

  // №6 Көлбеу жазықтықпен шардың домалауы (экз. сұрақ 51)
  LABS.ball = {
    trueG: 9.81,
    gCalc: 9.8,
    alpha: 3.75,           // °, по методичке
    runs: 3,               // по методичке: «үш тәжірибеден өлшеңіздер»
    sigma: 0.01,
    // 1-серия: Ø22 мм, S = 10…70 см; 2-серия: Ø 13, 22, 28, 32 мм при S = 50 см
    cases: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7].map(function (S) { return { ser: 1, d: 0.022, S: S }; })
      .concat([0.013, 0.022, 0.028, 0.032].map(function (d) { return { ser: 2, d: d, S: 0.5 }; })),
    accel: function () { return 5 / 7 * this.trueG * Math.sin(this.alpha * PI / 180); },
    aTheory: function () { return 5 / 7 * this.gCalc * Math.sin(this.alpha * PI / 180); },
    aSlide: function () { return this.gCalc * Math.sin(this.alpha * PI / 180); },
    measure: function (c, rng, sigma) {
      var s = sigma === undefined ? this.sigma : sigma;
      var t = Math.sqrt(2 * c.S / this.accel()) * (1 + s * (rng ? rng.normal() : 0));
      return Math.round(t * 1000) / 1000;
    },
    row: function (c, times) {
      var tm = mean(times), t2 = tm * tm;
      return { ser: c.ser, d: c.d, S: c.S, tMean: tm, t2: t2, a: 2 * c.S / t2 };
    },
    summary: function (rows) {
      var th = this.aTheory();
      function ser(n) {
        var rs = rows.filter(function (r) { return r.ser === n; });
        var e = errors(rs.map(function (r) { return r.a; }));
        return { aMean: e.mean, da: e.delta, eps: e.eps, dev: Math.abs(e.mean - th) / th * 100,
          aGraph: 2 * fitOrigin(rs.map(function (r) { return r.t2; }), rs.map(function (r) { return r.S; })) };
      }
      return { s1: ser(1), s2: ser(2), aTh: th, aSlide: this.aSlide() };
    }
  };

  // №3 Серіппедегі жүктер (экз. сұрақ 48)
  // Скрытые k и m₀ подобраны по временам из тетради (T₀ ≈ 0,533 с; T(1 кг) ≈ 1,154 с);
  // сами m₀ = 125 г и k ≈ 21,5 Н/м в тетради с этими временами не согласуются (см. СВЕРИТЬ.md).
  LABS.spring = {
    kTrue: 30,             // Н/м, скрыто
    m0True: 0.22,          // кг, масса пустого сосуда, скрыта
    N: 10,                 // колебаний в одном опыте
    runs: 5,               // по методичке: опыт повторить 5 раз
    sigma: 0.003,          // разброс в тетради ~0,1–0,3 %
    // 1–4: сосуд + 0, 50, 100, 150 г; 5–6: неизвестные грузы
    cases: [
      { id: 1, dm: 0 }, { id: 2, dm: 0.05 }, { id: 3, dm: 0.10 }, { id: 4, dm: 0.15 },
      { id: 5, dm: null, hidden: 0.40 }, { id: 6, dm: null, hidden: 0.78 }
    ],
    massOf: function (c) { return this.m0True + (c.dm === null ? c.hidden : c.dm); },
    period: function (c) { return 2 * PI * Math.sqrt(this.massOf(c) / this.kTrue); },
    measure: function (c, rng, sigma) {
      var s = sigma === undefined ? this.sigma : sigma;
      var t = this.N * this.period(c) * (1 + s * (rng ? rng.normal() : 0));
      return Math.round(t * 1000) / 1000;
    },
    row: function (c, times) {
      var tm = mean(times), T = tm / this.N;
      return { id: c.id, dm: c.dm, tMean: tm, T: T, Y: T * T / (4 * PI * PI) };
    },
    // rows – 6 строк по порядку случаев
    analysis: function (rows) {
      var known = rows.filter(function (r) { return r.dm !== null; });
      var fit = fitLine(known.map(function (r) { return r.dm; }), known.map(function (r) { return r.Y; }));
      var kG = 1 / fit.a, m0G = fit.b / fit.a;
      // без графика: по крайним точкам (0 и 150 г)
      var y1 = known[0].Y, y4 = known[known.length - 1].Y;
      var kA = (known[known.length - 1].dm - known[0].dm) / (y4 - y1), m0A = kA * y1 - known[0].dm;
      var unk = rows.filter(function (r) { return r.dm === null; }).map(function (r) { return kA * r.Y - m0A; });
      return { kA: kA, m0A: m0A, kG: kG, m0G: m0G, mx: unk, dev: Math.abs(kA - kG) / kG * 100 };
    }
  };

  var api = {
    makeRng: makeRng, roundSig: roundSig, fmt: fmt, fixed: fixed, parseNum: parseNum, check: check,
    mean: mean, errors: errors, fitOrigin: fitOrigin, fitLine: fitLine,
    PROBLEMS: PROBLEMS, problemsFor: problemsFor, problemById: problemById,
    LABS: LABS, G: G
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ENGINE = api;
})(typeof window !== 'undefined' ? window : this);
