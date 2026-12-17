/* Механика — AI-модуль (офлайн): Bayesian Knowledge Tracing (BKT).
   Модель оценивает вероятность того, что студент ОСВОИЛ каждую тему (экзаменационный вопрос),
   по последовательности его ответов, и сама подбирает свои параметры по истории (метод максимального правдоподобия).
   Чистые функции без DOM: работают и в браузере (window.AI), и в Node (тесты). */
(function (root) {
  'use strict';

  // Параметры по умолчанию (типичные значения из литературы по BKT)
  // p0 — знал тему заранее, pT — освоил после одной попытки, pS — «ошибся, хотя знает»
  var DEFAULT_PARAMS = { p0: 0.15, pT: 0.12, pS: 0.10 };
  var MASTERED = 0.95; // порог «тема освоена»

  // Вероятность угадать зависит от типа задания: тест из 4 вариантов угадать легко, числовую задачу — почти нельзя
  function guessFor(type, nOptions) {
    if (type === 'mcq' || type === 'fill') return Math.max(0.2, Math.min(0.5, 1 / (nOptions || 4)));
    if (type === 'match') return 0.05;
    if (type === 'order') return 0.03;
    if (type === 'problem') return 0.02;
    if (type === 'exam') return 0.10;
    return 0.2;
  }

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

  // Вероятность правильного ответа ДО наблюдения
  function pCorrect(pL, pS, pG) { return pL * (1 - pS) + (1 - pL) * pG; }

  // Одно обновление BKT. obs — доля правильности от 0 до 1 (1 = верно, 0 = неверно,
  // дробное значение — «мягкое» наблюдение, например оценка устного ответа 60 %)
  function update(pL, obs, p, pG) {
    var pc = pCorrect(pL, p.pS, pG);
    var postRight = pL * (1 - p.pS) / pc;          // формула Байеса при верном ответе
    var postWrong = pL * p.pS / (1 - pc);          // … при неверном
    var post = obs * postRight + (1 - obs) * postWrong;
    return clamp(post + (1 - post) * p.pT, 1e-4, 1 - 1e-4); // шанс научиться на этой попытке
  }

  // Прогон всей истории: возвращает освоенность каждой темы и логарифм правдоподобия
  // log — массив наблюдений { k: ключ темы, o: 0..1, g: вероятность угадать }
  function replay(log, p) {
    var m = {}, n = {}, ll = 0;
    for (var i = 0; i < log.length; i++) {
      var e = log[i];
      var pL = m[e.k] === undefined ? p.p0 : m[e.k];
      var pc = clamp(pCorrect(pL, p.pS, e.g), 1e-6, 1 - 1e-6);
      ll += e.o * Math.log(pc) + (1 - e.o) * Math.log(1 - pc);
      m[e.k] = update(pL, e.o, p, e.g);
      n[e.k] = (n[e.k] || 0) + 1;
    }
    return { mastery: m, count: n, ll: ll };
  }

  // «Обучение» модели: перебор по сетке параметров, выбирается набор с наибольшим правдоподобием.
  // Данных мало — поэтому слабо тянем к значениям по умолчанию (небольшой штраф за отклонение).
  var GRID = {
    p0: [0.05, 0.1, 0.15, 0.25, 0.35, 0.5],
    pT: [0.03, 0.06, 0.09, 0.12, 0.18, 0.25, 0.35],
    pS: [0.02, 0.05, 0.08, 0.1, 0.15, 0.2, 0.3]
  };
  var MIN_FIT = 20; // меньше наблюдений — остаёмся на параметрах по умолчанию
  function fit(log) {
    if (!log || log.length < MIN_FIT) return { params: Object.assign({}, DEFAULT_PARAMS), fitted: false, n: log ? log.length : 0 };
    var best = null;
    GRID.p0.forEach(function (p0) {
      GRID.pT.forEach(function (pT) {
        GRID.pS.forEach(function (pS) {
          var p = { p0: p0, pT: pT, pS: pS };
          var prior = -2 * (Math.pow(p0 - DEFAULT_PARAMS.p0, 2) + Math.pow(pT - DEFAULT_PARAMS.pT, 2) + Math.pow(pS - DEFAULT_PARAMS.pS, 2));
          var score = replay(log, p).ll + prior;
          if (!best || score > best.score) best = { score: score, params: p };
        });
      });
    });
    return { params: best.params, fitted: true, n: log.length };
  }

  // Состояние модели хранится внутри прогресса: { log: [...], params, fitted, fitN }
  function emptyState() { return { log: [], params: Object.assign({}, DEFAULT_PARAMS), fitted: false, fitN: 0 }; }
  var MAX_LOG = 3000;

  // Добавить наблюдение; каждые 10 новых наблюдений модель переобучается
  // itemId — какое именно задание (нужно, чтобы не давать повторно уже решённое верно)
  function observe(state, key, obs, guess, itemId) {
    var e = { k: key, o: Math.round(clamp(obs, 0, 1) * 100) / 100, g: guess };
    if (itemId) e.item = itemId;
    state.log.push(e);
    if (state.log.length > MAX_LOG) state.log.splice(0, state.log.length - MAX_LOG);
    if (state.log.length >= MIN_FIT && state.log.length - (state.fitN || 0) >= 10) {
      var f = fit(state.log);
      state.params = f.params; state.fitted = f.fitted; state.fitN = state.log.length;
    }
    return state;
  }

  function masteryMap(state) { return replay(state.log, state.params); }

  // Рекомендации: темы с наибольшим «выигрышем» = (1 − освоенность) × вес темы.
  // topics: [{ key, n, title, weight, hasItems }]. Возвращает отсортированный список с объяснением причины.
  function recommend(state, topics, limit) {
    var r = masteryMap(state);
    var list = topics.map(function (t) {
      var m = r.mastery[t.key] === undefined ? state.params.p0 : r.mastery[t.key];
      var cnt = r.count[t.key] || 0;
      var last = null;
      for (var i = state.log.length - 1; i >= 0; i--) if (state.log[i].k === t.key) { last = state.log[i].o; break; }
      var reason = cnt === 0 ? 'new' : (last !== null && last < 0.5 ? 'lastWrong' : m < 0.6 ? 'weak' : 'almost');
      return { key: t.key, n: t.n, title: t.title, mastery: m, count: cnt, reason: reason,
        priority: (1 - m) * (t.weight || 1) * (t.hasItems === false ? 0.5 : 1) };
    }).filter(function (x) { return x.mastery < MASTERED; });
    // при равенстве — сначала уже начатые темы (их проще довести до конца)
    list.sort(function (a, b) { return b.priority - a.priority || b.count - a.count || a.n - b.n; });
    return limit ? list.slice(0, limit) : list;
  }

  // Подбор заданий для адаптивной тренировки: берём 3 самые нужные темы и чередуем их задания,
  // внутри темы сначала те, на которые студент ещё не ответил верно.
  function pickItems(state, topics, items, n, rng) {
    var rec = recommend(state, topics.filter(function (t) { return t.hasItems !== false; }), 3);
    if (!rec.length) return [];
    var rightOnce = {};
    state.log.forEach(function (e) { if (e.item && e.o >= 0.5) rightOnce[e.item] = 1; });
    var queues = rec.map(function (t) {
      var pool = items.filter(function (it) { return it.key === t.key; });
      if (rng) pool = rng.shuffle(pool);
      pool.sort(function (a, b) { return (rightOnce[a.id] ? 1 : 0) - (rightOnce[b.id] ? 1 : 0); });
      return pool;
    });
    var out = [], k = 0, guard = 0;
    while (out.length < n && guard < n * 10) {
      var q = queues[k % queues.length];
      if (q.length) out.push(q.shift());
      k++; guard++;
      if (queues.every(function (x) { return !x.length; })) break;
    }
    return out;
  }

  // Прогноз балла на экзамене: средняя освоенность по теоретическим вопросам × 100
  function predictExam(state, keys) {
    var r = masteryMap(state);
    if (!keys.length) return 0;
    var s = 0;
    keys.forEach(function (k) { s += r.mastery[k] === undefined ? state.params.p0 : r.mastery[k]; });
    return Math.round(s / keys.length * 100);
  }

  var api = {
    DEFAULT_PARAMS: DEFAULT_PARAMS, MASTERED: MASTERED, MIN_FIT: MIN_FIT,
    guessFor: guessFor, pCorrect: pCorrect, update: update, replay: replay, fit: fit,
    emptyState: emptyState, observe: observe, masteryMap: masteryMap,
    recommend: recommend, pickItems: pickItems, predictExam: predictExam
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AI = api;
})(typeof window !== 'undefined' ? window : this);
