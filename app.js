/* Механика — интерфейс. Экраны переключаются через адрес после # (кнопка «назад» работает). */
(function () {
  'use strict';
  var C = window.CONTENT, E = window.ENGINE, AI = window.AI;
  var app = document.getElementById('app');

  // ================= Утилиты =================
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function avg(a) { return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : 0; }
  function pct(x) { return Math.round(x * 100); }
  function go(h) { if (location.hash === h) render(); else location.hash = h; }
  function qs(sel, el) { return (el || app).querySelector(sel); }
  function qsa(sel, el) { return Array.prototype.slice.call((el || app).querySelectorAll(sel)); }
  var rngUI = E.makeRng();

  // Мини-рендер формул: \frac{a}{b}, \sqrt{x}, ^{..}, _{..}
  function fx(src) {
    src = String(src); var i = 0;
    function group() {
      if (src[i] === '{') { i++; var o = seq('}'); i++; return o; }
      var ch = src[i++]; return ch === undefined ? '' : esc(ch);
    }
    function seq(end) {
      var out = '';
      while (i < src.length && src[i] !== end) {
        if (src.substr(i, 5) === '\\frac') { i += 5; var a = group(), b = group(); out += '<span class="fr"><span class="nu">' + a + '</span><span class="de">' + b + '</span></span>'; }
        else if (src.substr(i, 5) === '\\sqrt') { i += 5; out += '<span class="sq"><span class="sqs">√</span><span class="sqa">' + group() + '</span></span>'; }
        else if (src[i] === '^') { i++; out += '<sup>' + group() + '</sup>'; }
        else if (src[i] === '_') { i++; out += '<sub>' + group() + '</sub>'; }
        else { out += esc(src[i]); i++; }
      }
      return out;
    }
    return '<span class="fx">' + seq() + '</span>';
  }

  var toastTimer;
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1800);
  }

  // ================= Прогресс (localStorage) =================
  var KEY = 'mechanics-quest-v1';
  function defaults() {
    return { xp: 0, streak: { count: 0, last: null }, leit: {}, qstat: {}, viewed: {}, probs: {}, stars: {},
      labs: {}, exams: [], examScores: {}, theme: 'auto', bkt: AI.emptyState(), tutorUrl: '' };
  }
  // Старый прогресс без журнала BKT: восстанавливаем примерную историю из счётчиков (сначала ошибки, потом верные)
  function seedBkt(st) {
    if (st.bkt && st.bkt.log) return st;
    st.bkt = AI.emptyState();
    Object.keys(st.qstat || {}).forEach(function (n) {
      var c = st.qstat[n], i;
      for (i = 0; i < c.w; i++) AI.observe(st.bkt, 'q' + n, 0, 0.25);
      for (i = 0; i < c.r; i++) AI.observe(st.bkt, 'q' + n, 1, 0.25);
    });
    return st;
  }
  function load() {
    try { var raw = localStorage.getItem(KEY); if (raw) { var d = JSON.parse(raw); var hadBkt = !!d.bkt; return seedBkt(Object.assign(defaults(), d, hadBkt ? {} : { bkt: null })); } } catch (e) { }
    return defaults();
  }
  var S = load();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { } }
  function dayStr(d) { return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function addXP(n) {
    S.xp += n;
    var t = dayStr(new Date()), y = dayStr(new Date(Date.now() - 86400000));
    if (S.streak.last !== t) { S.streak.count = S.streak.last === y ? S.streak.count + 1 : 1; S.streak.last = t; }
    save(); toast('+' + n + ' XP');
  }
  function applyTheme() {
    if (S.theme === 'light' || S.theme === 'dark') document.documentElement.setAttribute('data-theme', S.theme);
    else document.documentElement.removeAttribute('data-theme');
  }
  applyTheme();

  // Коробки Лейтнера: ошибка → коробка 1 (повтор сразу), верно → следующая коробка (через 1, 3, 7, 14 дней)
  var INTERVAL_DAYS = [0, 0, 1, 3, 7, 14];
  function leit(id) { return S.leit[id] || { box: 1, due: 0 }; }
  function grade(item, ok) {
    var lt = leit(item.id);
    lt.box = ok ? Math.min(5, lt.box + 1) : 1;
    lt.due = Date.now() + INTERVAL_DAYS[lt.box] * 86400000;
    S.leit[item.id] = lt;
    var st = S.qstat[item.q] || { r: 0, w: 0 };
    if (ok) st.r++; else st.w++;
    S.qstat[item.q] = st;
    AI.observe(S.bkt, 'q' + item.q, ok ? 1 : 0, AI.guessFor(item.type, item.options && item.options.length), item.id);
    save();
  }
  function dueItems() {
    return C.quiz.filter(function (it) { var lt = S.leit[it.id]; return lt && lt.due <= Date.now() && lt.box < 5; });
  }

  // ================= Данные =================
  var QN = {}; C.questions.forEach(function (q) { QN[q.n] = q; });
  var QID = {}; C.questions.forEach(function (q) { QID[q.id] = q; });
  function world(id) { return C.worlds.filter(function (w) { return w.id === +id; })[0]; }
  function lab(id) { return C.labs.filter(function (l) { return l.id === id; })[0]; }
  function hasAnswer(q) { return q && q.answer && q.status !== 'todo'; }
  function badge(status) {
    if (status === 'draft') return '<span class="badge draft" title="' + L('Жалпы білім бойынша жазылған — мұғаліммен тексеру керек') + '">draft</span>';
    if (status === 'todo') return '<span class="badge todo">' + L('дайындалуда') + '</span>';
    return '';
  }

  // Готовность мира: тесты 40 %, задачи 25 %, прочитанные карточки 15 %, самооценка на «Емтихане» 20 %
  function worldReadiness(w) {
    if (!w.ready) return 0;
    var items = C.quiz.filter(function (i) { return i.world === w.id; });
    var probs = E.problemsFor(w.id);
    var qsAll = w.questions.map(function (n) { return QN[n]; }).filter(hasAnswer);
    var qScore = avg(items.map(function (i) { return S.leit[i.id] ? (S.leit[i.id].box - 1) / 4 : 0; }));
    var pScore = probs.length ? probs.filter(function (p) { return S.probs[p.id]; }).length / probs.length : 0;
    var vScore = qsAll.length ? qsAll.filter(function (q) { return S.viewed[q.id]; }).length / qsAll.length : 0;
    var eScore = avg(qsAll.map(function (q) { return (S.examScores[q.n] || 0) / 100; }));
    return 0.4 * qScore + 0.25 * pScore + 0.15 * vScore + 0.2 * eScore;
  }
  function totalReadiness() {
    var tot = 0, sum = 0;
    C.worlds.forEach(function (w) { var n = w.questions.length; tot += n; sum += n * worldReadiness(w); });
    return tot ? sum / tot : 0;
  }


  // ================= AI-слой 1: адаптивная модель BKT (офлайн) =================
  // Темы модели: теоретические экзаменационные вопросы (ключ q<n>) и «есептер» каждого мира (ключ p<id>)
  function aiTopics() {
    var list = [];
    C.worlds.filter(function (w) { return w.ready; }).forEach(function (w) {
      w.questions.forEach(function (n) {
        var q = QN[n]; if (!hasAnswer(q) || n > 44) return;
        list.push({ key: 'q' + n, n: n, title: q.title, world: w.id, weight: 1,
          hasItems: C.quiz.some(function (i) { return i.q === n; }), kind: 'q' });
      });
      if (E.problemsFor(w.id).length) list.push({ key: 'p' + w.id, n: 100 + w.id, title: L('{0} — есептер', w.title), world: w.id, weight: 1.5, hasItems: false, kind: 'p' });
    });
    return list;
  }
  function aiItems() { return C.quiz.map(function (it) { return Object.assign({ key: 'q' + it.q }, it); }); }
  function theoryKeys() { return C.questions.filter(function (q) { return q.n <= 44 && hasAnswer(q); }).map(function (q) { return 'q' + q.n; }); }
  var REASON = { new: L('әлі өтілмеген'), lastWrong: L('соңғы жауап қате'), weak: L('әлсіз меңгерілген'), almost: L('аз қалды') };
  function topicLink(t) { return t.kind === 'p' || String(t.key)[0] === 'p' ? '#/w/' + t.world + '/problems' : '#/q/q' + t.n; }
  function masteryColor(m, seen) {
    if (!seen) return 'var(--line, #ccc)';
    return m >= AI.MASTERED ? 'var(--ok)' : m >= 0.6 ? 'var(--warn)' : 'var(--bad)';
  }
  function aiCard() {
    var topics = aiTopics(), rec = AI.recommend(S.bkt, topics, 3), pe = AI.predictExam(S.bkt, theoryKeys());
    var h = '<section class="card"><div class="row" style="justify-content:space-between"><b>' + L('🤖 ЖИ-кеңесші') + '</b><span class="small muted">' + L('болжам: <b>{0}</b> / 100', pe) + '</span></div>' +
      '<p class="small muted">' + L('Модель сіздің жауаптарыңыз бойынша әр тақырыпты қаншалықты меңгергеніңізді бағалап, келесі қадамды ұсынады.') + '</p>';
    if (rec.length) h += '<div class="grid">' + rec.map(function (r) {
      var t = topics.filter(function (x) { return x.key === r.key; })[0];
      return '<button class="card tile" data-go="' + topicLink(t) + '"><span class="ico" style="color:' + masteryColor(r.mastery, r.count) + '">' + pct(r.mastery) + '%</span><span class="body"><span class="name">' +
        (t.kind === 'q' ? '№' + t.n + '. ' : '') + esc(t.title) + '</span><br><span class="small muted">' + REASON[r.reason] + '</span></span></button>';
    }).join('') + '</div>';
    else h += '<p>' + L('Барлық тақырып меңгерілді! 🎉') + '</p>';
    h += '<div class="row" style="margin-top:8px"><button class="btn primary" data-go="#/ai/train">' + L('Адаптивті жаттығу') + '</button><button class="btn" data-go="#/ai">' + L('Толық талдау') + '</button></div></section>';
    return h;
  }
  function screenAI() {
    var topics = aiTopics(), r = AI.masteryMap(S.bkt), p = S.bkt.params;
    var pe = AI.predictExam(S.bkt, theoryKeys());
    var h = topbar(L('ЖИ-талдау'), '#/') + '<h1>' + L('ЖИ-талдау: білім картасы') + '</h1>';
    h += '<section class="card"><div class="row" style="justify-content:space-between"><b>' + L('Емтихан баллының болжамы') + '</b><b style="color:' + (pe >= 70 ? 'var(--ok)' : 'var(--bad)') + '">' + pe + '</b></div>' + bar(pe / 100, true) +
      '<p class="small muted">' + L('44 теориялық сұрақты меңгеру ықтималдығының орташасы.') + '</p></section>';
    h += '<h2>' + L('Тақырыптар бойынша меңгеру') + '</h2>';
    C.worlds.filter(function (w) { return w.ready; }).forEach(function (w) {
      var ts = topics.filter(function (t) { return t.world === w.id; });
      h += '<div class="card"><b>' + w.id + '. ' + esc(w.title) + '</b><div class="mgrid">' + ts.map(function (t) {
        var m = r.mastery[t.key] === undefined ? p.p0 : r.mastery[t.key], c = r.count[t.key] || 0;
        return '<button class="mcell" data-go="' + topicLink(t) + '" title="' + L('{0} — {1}% ({2} жауап)', esc(t.title), pct(m), c) + '" style="border-color:' + masteryColor(m, c) + '">' +
          '<span>' + (t.kind === 'q' ? '№' + t.n : '∑') + '</span><b style="color:' + masteryColor(m, c) + '">' + (c ? pct(m) + '%' : '—') + '</b></button>';
      }).join('') + '</div></div>';
    });
    h += '<p class="small muted">' + L('Түстер:') + ' <span style="color:var(--ok)">■</span> ' + L('меңгерілді (≥95 %) ·') + ' <span style="color:var(--warn)">■</span> 60–95 % · <span style="color:var(--bad)">■</span> ' + L('60 %-дан төмен · сұр — әлі жауап жоқ.') + '</p>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('Модель қалай жұмыс істейді?') + '</h2>' +
      '<p>' + L('Бұл — <b>Bayesian Knowledge Tracing (BKT)</b>, интеллектуалды оқыту жүйелерінде қолданылатын ықтималдық моделі. Әр тақырып үшін «студент бұл тақырыпты меңгерді» деген ықтималдық сақталады. Әр жауаптан кейін ол Байес формуласы бойынша жаңартылады:') + '</p>' +
      '<ul class="steps"><li>' + L('дұрыс жауап ықтималдықты арттырады, қате — азайтады;') + '</li><li>' + L('тапсырманы кездейсоқ табу мүмкіндігі ескеріледі: 4 нұсқалы тестте 25 %, сандық есепте 2 % — сондықтан шешілген есеп тесттен салмақтырақ;') + '</li><li>' + L('«Емтихан» режиміндегі баға жартылай дәлел ретінде қосылады;') + '</li><li>' + L('модель параметрлерін сіздің жауаптарыңыздан өзі үйренеді (максимал шындыққа ұқсастық әдісі).') + '</li></ul>' +
      '<div class="kv"><span>' + L('Бастапқы білім p₀ = <b>{0}</b>', p.p0) + '</span><span>' + L('Үйрену pT = <b>{0}</b>', p.pT) + '</span><span>' + L('Жаңылыс pS = <b>{0}</b>', p.pS) + '</span><span>' + L('Бақылаулар: <b>{0}</b>', S.bkt.log.length) + '</span><span>' + L('Параметрлер: <b>{0}</b>', (S.bkt.fitted ? L('сіздің деректеріңізден үйренілді') : L('әдепкі (≥{0} жауап керек)', AI.MIN_FIT))) + '</span></div>' +
      '<p class="small muted">' + L('Барлық есептеу осы браузерде жүреді, деректер ешқайда жіберілмейді.') + '</p></section>';
    h += '<div class="row"><button class="btn primary" data-go="#/ai/train">' + L('Адаптивті жаттығу') + '</button></div>';
    app.innerHTML = h;
  }

  // ================= AI-слой 2: ЖИ-тәлімгер (языковая модель через сервер) =================
  // Сервер (server/tutor-server.mjs) хранит ключ API; страница отправляет ему только текст задания и ответ студента.
  // Переключатель: ЖИ-тәлімгер пока выключен (решение 2026-12-13). true — вернуть все кнопки наставника.
  var TUTOR_ENABLED = false;
  var tutor = { state: 'unknown', checking: null };
  function tutorBase() {
    if (S.tutorUrl) return S.tutorUrl.replace(/\/+$/, '');
    return /^https?:$/.test(location.protocol) ? '' : null; // открыто с сервера — тот же адрес
  }
  function tutorCheck(force) {
    var base = tutorBase();
    if (base === null) { tutor.state = 'off'; return Promise.resolve(false); }
    if (tutor.checking && !force) return tutor.checking;
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var tm = setTimeout(function () { if (ctl) ctl.abort(); }, 4000);
    tutor.checking = fetch(base + '/api/health', ctl ? { signal: ctl.signal } : {}).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { clearTimeout(tm); tutor.state = j && j.ok ? 'on' : 'off'; tutor.info = j; return tutor.state === 'on'; })
      .catch(function () { clearTimeout(tm); tutor.state = 'off'; return false; });
    return tutor.checking;
  }
  function askTutor(mode, payload) {
    return tutorCheck().then(function (on) {
      if (!on) throw new Error('offline');
      return fetch(tutorBase() + '/api/tutor', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: mode, payload: payload }) })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j && j.error || 'http'); return j; }); });
    });
  }
  var TUTOR_OFF = L('ЖИ-тәлімгер қосылмаған: ол үшін интернет және тәлімгер сервері керек (Баптаулар → ЖИ-тәлімгер). Қалған мүмкіндіктер интернетсіз жұмыс істей береді.');
  function tutorText(t) { return esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>'); }
  // Кнопка «спросить ИИ»: по нажатию собирает данные (payloadFn) и показывает ответ в box
  function tutorButton(holder, label, mode, payloadFn) {
    if (!TUTOR_ENABLED || !holder) return;
    var id = 'tb' + Math.floor(Math.random() * 1e9);
    holder.insertAdjacentHTML('beforeend', '<div class="tutor"><button class="btn tutorbtn" id="' + id + '">🤖 ' + esc(label) + '</button><div class="tutorbox" id="' + id + 'x" aria-live="polite"></div></div>');
    var btn = document.getElementById(id), box = document.getElementById(id + 'x');
    btn.onclick = function () {
      var pl = payloadFn(); if (!pl) return;
      btn.disabled = true; box.innerHTML = '<p class="muted small">' + L('ЖИ-тәлімгер ойланып жатыр…') + '</p>';
      askTutor(mode, pl).then(function (j) {
        box.innerHTML = '<div class="tutorans">' + tutorText(j.text || '') + '</div><p class="small muted">' + L('ЖИ жауабы қате болуы мүмкін — лекциямен салыстырыңыз.') + '</p>';
        btn.disabled = false;
      }, function (e) {
        box.innerHTML = '<p class="small muted">' + (e.message === 'offline' ? TUTOR_OFF : L('ЖИ-тәлімгер қазір жауап бере алмады: {0}', esc(e.message))) + '</p>';
        btn.disabled = false;
      });
    };
  }

  // ================= Общие куски разметки =================
  function topbar(title, back) {
    return '<header class="top">' +
      (back ? '<button class="iconbtn" data-go="' + back + '" aria-label="' + L('Артқа') + '">←</button>' : '') +
      '<div class="title">' + esc(title) + '</div>' +
      '<span class="pill" title="' + L('Тәжірибе ұпайы') + '">★ ' + S.xp + '</span>' +
      '<span class="pill" title="' + L('Күндер сериясы') + '">🔥 ' + (S.streak.count || 0) + '</span>' +
      (back ? '' : '<button class="iconbtn langbtn" id="langbtn" aria-label="' + L('Тілді ауыстыру (қазір: {0})', langName(I18N.lang)) + '" title="' + L('Тілді ауыстыру') + '">' + LANG_SHORT[I18N.lang] + '</button>' +
        '<button class="iconbtn" data-go="#/settings" aria-label="' + L('Баптаулар') + '">⚙</button>') +
      '</header>';
  }
  // ================= Тіл (язык интерфейса) =================
  var LANG_SHORT = { kk: L('ҚАЗ'), ru: L('РУС'), en: 'ENG' }; // коды языков на кнопке (в переводах оставить как есть)
  function langName(code) { var l = I18N.LANGS.filter(function (x) { return x.code === code; })[0]; return l ? l.name : code; }
  // следующий язык по кругу: kk → ru → en → kk
  function nextLang() { var i = I18N.LANGS.map(function (x) { return x.code; }).indexOf(I18N.lang); return I18N.LANGS[(i + 1) % I18N.LANGS.length].code; }
  document.title = 'FizikSanasy AI';
  function bar(x, big) { return '<div class="bar' + (big ? ' big' : '') + '" role="progressbar" aria-valuenow="' + pct(x) + '" aria-valuemin="0" aria-valuemax="100"><i style="width:' + pct(x) + '%"></i></div>'; }
  function starsStr(n) { return '★★★'.slice(0, n) + '☆☆☆'.slice(0, 3 - n); }

  // Делегирование кликов: data-go="#/..."
  app.addEventListener('click', function (e) {
    if (e.target.closest('#langbtn')) { I18N.setLang(nextLang()); return; }
    var el = e.target.closest('[data-go]');
    if (el) { e.preventDefault(); go(el.getAttribute('data-go')); }
  });

  // ================= Экран: карта миров =================
  function screenHome() {
    var r = totalReadiness();
    var due = dueItems().length;
    var h = topbar(C.meta.title, null);
    h += '<section class="card"><div class="row" style="justify-content:space-between">' + L('<b>Емтиханға дайындық</b><b>{0}%</b>', pct(r)) + '</div>' +
      bar(r, true) + '<p class="small muted">' + L('44 теориялық сұрақ бойынша есептеледі (тест, есептер, оқылған карточкалар, емтихан режиміндегі өзіндік баға).') + '</p></section>';
    h += aiCard();
    h += '<h2>' + L('Әлемдер') + '</h2><div class="grid two">';
    C.worlds.forEach(function (w) {
      var wr = worldReadiness(w);
      h += '<button class="card tile' + (w.ready ? '' : ' locked') + '" data-go="#/w/' + w.id + '">' +
        '<span class="ico" aria-hidden="true">' + esc(w.icon) + '</span><span class="body">' +
        '<span class="small muted">' + L('{0}-әлем · {1} сұрақ', w.id, w.questions.length) + '</span><br>' +
        '<span class="name">' + esc(w.title) + '</span>' +
        (w.ready ? bar(wr) : ' <span class="badge">' + L('жақында') + '</span>') + '</span></button>';
    });
    h += '</div><h2>' + L('Режимдер') + '</h2><div class="grid two">';
    h += modeTile('#/labs', '⚗', L('Зертхана'), L('6 виртуалды зертханалық жұмыс'));
    h += modeTile('#/exam', '🎓', L('Емтихан'), L('Кездейсоқ билет, эталон, болжамды балл'));
    h += modeTile('#/review', '↻', L('Қайталау'), due ? L('{0} тапсырма қайталауды күтуде', due) : L('Қазір қайталайтын ештеңе жоқ'));
    h += modeTile('#/stats', '📊', L('Статистика'), L('Әлсіз тұстар және прогресс'));
    h += modeTile('#/glossary', L('Аа'), L('Глоссарий'), L('Терминдер (қазақша – орысша)'));
    h += '</div>';
    app.innerHTML = h;
  }
  function modeTile(href, ico, name, sub) {
    return '<button class="card tile" data-go="' + href + '"><span class="ico" aria-hidden="true">' + ico + '</span><span class="body"><span class="name">' +
      esc(name) + '</span><br><span class="small muted">' + esc(sub) + '</span></span></button>';
  }

  // ================= Экран: мир =================
  function screenWorld(id, tab) {
    var w = world(id);
    if (!w) return go('#/');
    tab = tab || 'theory';
    var h = topbar(L('{0}-әлем', w.id), '#/');
    h += '<h1>' + esc(w.title) + '</h1>';
    if (!w.ready) {
      h += '<div class="card"><p>' + L('Бұл әлем дайындалуда. Төменде емтихан сұрақтарының тізімі.') + '</p></div>';
      h += questionList(w);
      app.innerHTML = h; return;
    }
    h += '<div class="row"><span class="small muted">' + L('Дайындық') + '</span><b>' + pct(worldReadiness(w)) + '%</b></div>' + bar(worldReadiness(w));
    var tabs = [['theory', L('Теория')], ['problems', L('Есептер')], ['sim', L('Симуляция')]];
    h += '<div class="tabs" role="tablist">' + tabs.map(function (t) {
      return '<button role="tab" aria-selected="' + (t[0] === tab) + '" data-go="#/w/' + w.id + '/' + t[0] + '">' + t[1] + '</button>';
    }).join('') + '</div><div id="tabbody"></div>';
    app.innerHTML = h;
    var body = qs('#tabbody');
    if (tab === 'theory') {
      var st = S.stars['quiz-' + w.id] || 0;
      body.innerHTML = '<div class="card"><div class="row" style="justify-content:space-between"><div><b>' + L('Тест') + '</b><br><span class="small muted">' + L('Карточкалар бойынша тапсырмалар (таңдау, бос орын, сәйкестендіру, рет)') + '</span></div>' +
        '<span class="stars" aria-label="' + L('{0} жұлдыз', st) + '">' + starsStr(st) + '</span></div><div class="row" style="margin-top:8px"><button class="btn primary" data-go="#/quiz/' + w.id + '">' + L('Тест бастау') + '</button></div></div>' +
        questionList(w);
    } else if (tab === 'problems') {
      var list = E.problemsFor(w.id);
      body.innerHTML = '<p class="muted small">' + L('Әр ашқан сайын жаңа сандар. Жауап ±2 % дәлдікпен тексеріледі; ондық бөлшекті үтірмен де, нүктемен де жазуға болады.') + '</p>' +
        '<div class="grid">' + list.map(function (p) {
          return '<button class="card tile" data-go="#/p/' + p.id + '"><span class="ico">' + (S.probs[p.id] ? '✓' : '?') + '</span><span class="body"><span class="name">' +
            esc(p.title) + '</span> ' + badge(p.status) + '<br><span class="small muted">' + esc(p.source) + '</span></span></button>';
        }).join('') + '</div>';
    } else if (tab === 'sim') {
      if (w.id === 6) simOscillator(body);
      else if (w.id === 1) simKinematics(body);
      else if (w.id === 3) simCollision(body);
      else if (w.id === 4) simRotation(body);
      else if (w.id === 5) simDeform(body);
      else if (w.id === 7) simFluid(body);
      else if (w.id === 8) simRelativity(body);
      else if (w.id === 2) simDynamics(body);
      else body.innerHTML = '<p class="muted">' + L('Симуляция дайындалуда.') + '</p>';
    }
  }
  function questionList(w) {
    return '<h2>' + L('Емтихан сұрақтары') + '</h2><div class="grid">' + w.questions.map(function (n) {
      var q = QN[n];
      var seen = S.viewed[q.id] ? '✓' : n;
      return '<button class="card tile" data-go="#/q/' + q.id + '"><span class="ico">' + seen + '</span><span class="body"><span class="small muted">№' + n +
        '</span> ' + badge(q.status) + '<br><span class="name">' + esc(q.title) + '</span></span></button>';
    }).join('') + '</div>';
  }

  // ================= Экран: карточка вопроса =================
  function screenQuestion(id) {
    var q = QID[id];
    if (!q) return go('#/');
    var w = world(q.world);
    var h = topbar('№' + q.n, '#/w/' + q.world);
    h += '<h1>№' + q.n + '. ' + esc(q.title) + '</h1>' + badge(q.status);
    if (!hasAnswer(q)) {
      h += '<div class="card"><p>' + L('Бұл сұрақтың жауабы әлі дайындалуда.') + '</p></div>';
      app.innerHTML = h; return;
    }
    S.viewed[q.id] = 1; save();
    if (q.status === 'draft') h += '<div class="feedback bad" style="background:var(--warn-soft);color:var(--warn)">' + L('Бұл жауап лекцияда жоқ тақырып бойынша жалпы физика курсынан жазылған. Мұғаліммен тексеріңіз.') + '</div>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('Қысқаша жауап') + '</h2><p>' + esc(q.answer) + '</p></section>';
    if (q.formulas && q.formulas.length) {
      h += '<section class="card"><h2 style="margin-top:0">' + L('Формулалар') + '</h2>' + q.formulas.map(function (f) {
        return '<div class="formula">' + fx(f.f) + '<span class="d">' + esc(f.d) + '</span></div>';
      }).join('') + '</section>';
    }
    h += '<section class="card"><h2 style="margin-top:0">' + L('Ауызша жауапта айту керек кілт сөздер') + '</h2><ul class="chips">' +
      q.keywords.map(function (k) { return '<li>' + esc(k) + '</li>'; }).join('') + '</ul></section>';
    if (TUTOR_ENABLED) h += '<section class="card" id="askcard"><h2 style="margin-top:0">' + L('🤖 ЖИ-тәлімгерге сұрақ') + '</h2><p class="small muted">' + L('Осы тақырып бойынша түсініксіз жерді сұраңыз (қазақша немесе орысша).') + '</p>' +
      '<textarea id="askq" rows="2" maxlength="600" aria-label="' + L('Сұрақ') + '" placeholder="' + L('Мысалы: неге период массаға тәуелді емес?') + '"></textarea></section>';
    h += '<p class="small muted">' + L('Дереккөз: {0}', esc(q.source)) + '</p>';
    var list = w.questions, idx = list.indexOf(q.n);
    h += '<div class="row">';
    if (C.quiz.some(function (i) { return i.q === q.n; })) h += '<button class="btn primary" data-go="#/quiz/' + q.world + '/' + q.n + '">' + L('Осы сұрақ бойынша тест') + '</button>';
    if (q.lab) h += '<button class="btn" data-go="#/lab/' + q.lab + '">' + L('Зертханаға өту') + '</button>';
    h += '</div><div class="row" style="justify-content:space-between;margin-top:12px">';
    h += idx > 0 ? '<button class="btn ghost" data-go="#/q/q' + list[idx - 1] + '">← №' + list[idx - 1] + '</button>' : '<span></span>';
    h += idx < list.length - 1 ? '<button class="btn ghost" data-go="#/q/q' + list[idx + 1] + '">№' + list[idx + 1] + ' →</button>' : '';
    h += '</div>';
    app.innerHTML = h;
    tutorButton(qs('#askcard'), L('Сұрау'), 'ask', function () {
      var t = qs('#askq').value.trim();
      if (t.length < 3) { toast(L('Алдымен сұрақ жазыңыз')); return null; }
      return { topic: '№' + q.n + '. ' + q.title, reference: q.answer, formulas: (q.formulas || []).map(function (f) { return f.f + ' — ' + f.d; }), question: t };
    });
  }

  // ================= Экран: тест =================
  // Сессия: до 10 заданий; сначала новые и «слабые» (низкая коробка Лейтнера)
  function screenQuiz(worldId, qn, reviewMode) {
    var pool, aiMode = reviewMode === 'ai';
    if (aiMode) pool = AI.pickItems(S.bkt, aiTopics(), aiItems(), 10, rngUI);
    else if (reviewMode) pool = dueItems();
    else pool = C.quiz.filter(function (i) { return i.world === +worldId && (!qn || i.q === +qn); });
    if (!pool.length) {
      app.innerHTML = topbar(L('Тест'), reviewMode ? '#/' : '#/w/' + worldId) + '<div class="card"><p>' + (aiMode ? L('Тест тапсырмалары бар барлық тақырып меңгерілді! Енді есептер мен емтихан режиміне өтіңіз.') : L('Қазір тапсырма жоқ.')) + '</p></div>';
      return;
    }
    if (!aiMode) pool = rngUI.shuffle(pool).sort(function (a, b) {
      var la = S.leit[a.id], lb = S.leit[b.id];
      return (la ? la.box : 0) - (lb ? lb.box : 0);
    }).slice(0, 10);
    // done[k] — снимок уже проверенного задания k (чтобы можно было вернуться назад и перечитать)
    var sess = { items: pool, i: 0, right: 0, hearts: 5, done: [] };
    var back = reviewMode ? '#/' : (qn ? '#/q/q' + qn : '#/w/' + worldId);
    var title = aiMode ? L('Адаптивті жаттығу') : reviewMode ? L('Қайталау') : L('Тест');

    function header(k) {
      var it = sess.items[k];
      return topbar(title, back) + '<div class="row" style="justify-content:space-between"><span class="small muted">' + L('{0} / {1} · №{2} сұрақ', (k + 1), sess.items.length, it.q) + '</span><span class="hearts" aria-label="' + L('Жүректер: {0}', sess.hearts) + '">' + '♥♥♥♥♥'.slice(0, sess.hearts) + '♡♡♡♡♡'.slice(0, 5 - sess.hearts) + '</span></div>' +
        '<div class="progress"><i style="width:' + (sess.done.length / sess.items.length * 100) + '%"></i></div>';
    }
    function prevBtn(k) { return k > 0 ? '<button class="btn ghost" id="prev">' + L('← Алдыңғы') + '</button>' : '<span></span>'; }
    // Просмотр уже проверенного задания (только чтение)
    function view(k) {
      if (k >= sess.i && !sess.done[sess.i]) return show();
      app.innerHTML = header(k) + '<section class="card quizpast">' + sess.done[k] + '</section>' +
        '<div class="row" style="justify-content:space-between">' + prevBtn(k) + '<button class="btn primary" id="next">' + (k >= sess.items.length - 1 ? L('Нәтиже') : L('Келесі →')) + '</button></div>';
      if (k > 0) qs('#prev').onclick = function () { view(k - 1); };
      qs('#next').onclick = function () {
        if (k < sess.i) return view(k + 1);
        sess.i++; show(); // это было текущее (уже проверенное) задание — идём дальше
      };
      qs('#next').focus();
    }
    function show() {
      if (sess.i >= sess.items.length) return finish();
      if (sess.done[sess.i]) return view(sess.i);
      var it = sess.items[sess.i];
      var h = header(sess.i);
      h += '<section class="card"><div id="qcard"><p><b>' + esc(it.text).replace('___', '<span class="blank" id="blank">&nbsp;</span>') + '</b></p><div id="qbody"></div><div id="fb"></div></div>' +
        '<div class="row" style="justify-content:space-between">' + prevBtn(sess.i) + '<button class="btn primary" id="check" disabled>' + L('Тексеру') + '</button></div></section>';
      app.innerHTML = h;
      if (sess.i > 0) qs('#prev').onclick = function () { view(sess.i - 1); };
      var api = renderItem(it, qs('#qbody'), function (ready) { qs('#check').disabled = !ready; });
      qs('#check').onclick = function () {
        var ok = api.check();
        grade(it, ok);
        if (ok) { sess.right++; addXP(10); } else sess.hearts = Math.max(0, sess.hearts - 1);
        var fb = '<div class="feedback ' + (ok ? 'ok' : 'bad') + '">' + (ok ? L('Дұрыс!') : L('Қате. {0}', api.correctText())) +
          (!ok && sess.hearts === 0 ? '<span class="explain">' + L('Жүректер таусылды — бірақ тоқтамаймыз. Қате тапсырмалар «Қайталау» бөліміне қосылды.') + '</span>' : '') + '</div>' +
          explainHtml(it, api.shownOrder());
        qs('#fb').innerHTML = fb;
        if (!ok) tutorButton(qs('#fb'), L('ЖИ-тәлімгер: неге қате?'), 'quiz_explain', function () {
          var q = QN[it.q];
          return { topic: '№' + it.q + '. ' + q.title, reference: q.answer, task: it.text, options: it.options || it.steps || (it.pairs || []).map(function (x) { return x[0] + ' — ?'; }),
            student: api.answerText(), correct: api.correctText().replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'), explain: it.explain || '' };
        });
        // снимок для кнопки «Алдыңғы»; блоки ИИ-наставника в снимок не берём
        var snap = qs('#qcard').cloneNode(true);
        qsa('.tutor', snap).forEach(function (x) { x.remove(); });
        sess.done[sess.i] = snap.innerHTML;
        this.textContent = sess.i >= sess.items.length - 1 ? L('Нәтиже') : L('Келесі →');
        this.disabled = false;
        this.onclick = function () { sess.i++; show(); };
        this.focus();
      };
    }
    function finish() {
      var ratio = sess.right / sess.items.length;
      var stars = ratio >= 0.9 ? 3 : ratio >= 0.7 ? 2 : ratio >= 0.5 ? 1 : 0;
      if (!reviewMode && !qn && !aiMode) { var key = 'quiz-' + worldId; S.stars[key] = Math.max(S.stars[key] || 0, stars); save(); }
      app.innerHTML = topbar(L('Нәтиже'), back) + '<section class="card" style="text-align:center"><h1>' + sess.right + ' / ' + sess.items.length + '</h1>' +
        '<div class="stars" aria-label="' + L('{0} жұлдыз', stars) + '">' + starsStr(stars) + '</div><p class="muted">' +
        (ratio >= 0.7 ? L('Жақсы нәтиже!') : L('Қате тапсырмалар жиірек қайталанады — тағы бір рет өтіп көріңіз.')) + '</p>' +
        (aiMode ? '<p class="small muted">' + L('ЖИ-модель жауаптарыңызды ескеріп, келесі жаттығуды қайта құрастырады. Емтихан баллының болжамы: <b>{0}</b>', AI.predictExam(S.bkt, theoryKeys())) + '</p>' : '') +
        '<div class="row" style="justify-content:center"><button class="btn primary" id="again">' + L('Тағы да') + '</button><button class="btn" data-go="' + back + '">' + L('Артқа') + '</button></div></section>';
      qs('#again').onclick = function () { screenQuiz(worldId, qn, reviewMode); };
    }
    show();
  }

  // Түсіндірме после проверки: общий разбор, «мұндағы» (что значат буквы) и разбор КАЖДОГО варианта.
  // Тексты лежат в explain.js (window.EXPLAIN[id]): full, where, why[] (по вариантам / парам / шагам в исходном порядке)
  function explainHtml(it, shown) {
    var ex = (window.EXPLAIN || {})[it.id] || {};
    var h = '<div class="explainbox"><h3>' + L('Түсіндірме') + '</h3>';
    var full = ex.full || it.explain;
    if (full) h += '<p>' + esc(full) + '</p>';
    if (ex.where) h += '<p class="where">' + L('<b>Мұндағы:</b> {0}', esc(ex.where)) + '</p>';
    var why = ex.why || [];
    if ((it.type === 'mcq' || it.type === 'fill') && why.length) {
      h += '<h4>' + L('Әр нұсқа бойынша') + '</h4><ul class="whylist">' + (shown.order || it.options.map(function (_, i) { return i; })).map(function (oi) {
        var ok = oi === it.correct, mine = oi === shown.chosen;
        return '<li class="' + (ok ? 'r' : 'w') + '"><span class="mark">' + (ok ? '✓' : '✗') + '</span><div><b>' + esc(it.options[oi]) + '</b>' + (mine ? ' <span class="small muted">' + L('(сіздің таңдауыңыз)') + '</span>' : '') +
          '<br>' + esc(why[oi] || '') + '</div></li>';
      }).join('') + '</ul>';
    } else if (it.type === 'match' && why.length) {
      h += '<h4>' + L('Әр жұп бойынша') + '</h4><ul class="whylist">' + it.pairs.map(function (p, i) {
        return '<li class="r"><span class="mark">✓</span><div><b>' + esc(p[0]) + ' — ' + esc(p[1]) + '</b><br>' + esc(why[i] || '') + '</div></li>';
      }).join('') + '</ul>';
    } else if (it.type === 'order' && why.length) {
      h += '<h4>' + L('Әр қадам бойынша') + '</h4><ol class="whylist steps">' + it.steps.map(function (st, i) {
        return '<li><div><b>' + esc(st) + '</b><br>' + esc(why[i] || '') + '</div></li>';
      }).join('') + '</ol>';
    }
    return h + '</div>';
  }

  // Рендер одного задания. Возвращает {check(), correctText()}
  function renderItem(it, el, onReady) {
    if (it.type === 'mcq' || it.type === 'fill') {
      var order = rngUI.shuffle(it.options.map(function (_, i) { return i; }));
      var chosen = null;
      el.innerHTML = '<div class="opts">' + order.map(function (oi) {
        return '<button class="opt" data-i="' + oi + '" aria-pressed="false">' + esc(it.options[oi]) + '</button>';
      }).join('') + '</div>';
      qsa('.opt', el).forEach(function (b) {
        b.onclick = function () {
          if (el.dataset.done) return;
          qsa('.opt', el).forEach(function (x) { x.setAttribute('aria-pressed', 'false'); });
          b.setAttribute('aria-pressed', 'true'); chosen = +b.dataset.i;
          var bl = document.getElementById('blank'); if (bl) bl.textContent = it.options[chosen];
          onReady(true);
        };
      });
      return {
        check: function () {
          el.dataset.done = 1;
          qsa('.opt', el).forEach(function (b) {
            var i = +b.dataset.i;
            if (i === it.correct) b.classList.add('right'); else if (i === chosen) b.classList.add('wrong');
          });
          return chosen === it.correct;
        },
        correctText: function () { return L('Дұрыс жауап: {0}', esc(it.options[it.correct])); },
        answerText: function () { return chosen === null ? '' : it.options[chosen]; },
        shownOrder: function () { return { order: order, chosen: chosen }; }
      };
    }
    if (it.type === 'match') {
      var rights = rngUI.shuffle(it.pairs.map(function (p) { return p[1]; }));
      el.innerHTML = it.pairs.map(function (p, i) {
        return '<div class="match-row"><b>' + esc(p[0]) + '</b><select data-i="' + i + '" aria-label="' + esc(p[0]) + '"><option value="">' + L('— таңдаңыз —') + '</option>' +
          rights.map(function (r) { return '<option>' + esc(r) + '</option>'; }).join('') + '</select></div>';
      }).join('');
      var sels = qsa('select', el);
      sels.forEach(function (s) { s.onchange = function () { onReady(sels.every(function (x) { return x.value; })); }; });
      return {
        check: function () {
          var all = true;
          sels.forEach(function (s, i) { var ok = s.value === it.pairs[i][1]; s.classList.add(ok ? 'right' : 'wrong'); s.disabled = true; if (!ok) all = false; });
          return all;
        },
        correctText: function () { return L('Дұрысы: {0}', it.pairs.map(function (p) { return esc(p[0]) + ' — ' + esc(p[1]); }).join('; ')); },
        answerText: function () { return it.pairs.map(function (p, i) { return p[0] + ' — ' + sels[i].value; }).join('; '); },
        shownOrder: function () { return {}; }
      };
    }
    if (it.type === 'order') {
      var pool = rngUI.shuffle(it.steps.map(function (_, i) { return i; }));
      var seq = [];
      function draw() {
        el.innerHTML = '<p class="small muted">' + L('Қадамдарды дұрыс ретпен басыңыз. Қатені түзету үшін төменгі тізімдегі қадамды басыңыз.') + '</p>' +
          '<div class="pool" aria-label="' + L('Қадамдар') + '">' + pool.filter(function (i) { return seq.indexOf(i) < 0; }).map(function (i) {
            return '<button class="chipbtn" data-p="' + i + '">' + esc(it.steps[i]) + '</button>';
          }).join('') + '</div><div class="seq" aria-label="' + L('Сіздің ретіңіз') + '">' + seq.map(function (i, k) {
            return '<button class="chipbtn" data-s="' + k + '">' + (k + 1) + '. ' + esc(it.steps[i]) + '</button>';
          }).join('') + '</div>';
        qsa('[data-p]', el).forEach(function (b) { b.onclick = function () { if (el.dataset.done) return; seq.push(+b.dataset.p); draw(); }; });
        qsa('[data-s]', el).forEach(function (b) { b.onclick = function () { if (el.dataset.done) return; seq.splice(+b.dataset.s, 1); draw(); }; });
        onReady(seq.length === it.steps.length);
      }
      draw();
      return {
        check: function () {
          el.dataset.done = 1;
          var ok = seq.every(function (v, k) { return v === k; });
          qsa('[data-s]', el).forEach(function (b, k) { b.classList.add(seq[k] === k ? 'right' : 'wrong'); b.style.borderColor = seq[k] === k ? 'var(--ok)' : 'var(--bad)'; });
          return ok;
        },
        correctText: function () { return L('Дұрыс рет: {0}', it.steps.map(function (s, k) { return (k + 1) + ') ' + esc(s); }).join(' ')); },
        answerText: function () { return seq.map(function (i, k) { return (k + 1) + ') ' + it.steps[i]; }).join(' '); },
        shownOrder: function () { return {}; }
      };
    }
    el.textContent = '?';
    return { check: function () { return false; }, correctText: function () { return ''; }, answerText: function () { return ''; }, shownOrder: function () { return {}; } };
  }

  // ================= Экран: задача =================
  function screenProblem(id) {
    var p = E.problemById(id);
    if (!p) return go('#/');
    var inst = p.gen(E.makeRng());
    var hintN = 0, solvedNow = false, observed = false, tutorShown = false;
    var h = topbar(L('Есеп'), '#/w/' + p.world + '/problems');
    h += '<h1>' + esc(p.title) + '</h1>' + badge(p.status);
    h += '<section class="card"><p>' + esc(inst.text) + '</p>' + inst.answers.map(function (a, i) {
      return '<div class="ans"><label for="a' + i + '">' + fx(a.label) + ' =</label><input type="text" inputmode="decimal" id="a' + i + '" autocomplete="off"><span class="muted">' + esc(a.unit) + '</span></div>';
    }).join('') + '<div id="fb"></div><div class="row"><button class="btn primary" id="chk">' + L('Тексеру') + '</button><button class="btn" id="hint">' + L('Кеңес') + '</button>' +
      '<button class="btn" id="sol">' + L('Шешімі') + '</button><button class="btn ghost" id="new">' + L('Жаңа сандар') + '</button></div><div id="tutorhold"></div><div id="extra"></div></section>' +
      '<p class="small muted">' + L('Дереккөз: {0}', esc(p.source)) + '</p>';
    app.innerHTML = h;
    qs('#chk').onclick = function () {
      var all = true;
      inst.answers.forEach(function (a, i) {
        var inp = qs('#a' + i);
        var ok = E.check(inp.value, a.value, a.rel, a.abs);
        inp.classList.remove('right', 'wrong'); inp.classList.add(ok ? 'right' : 'wrong');
        if (!ok) all = false;
      });
      qs('#fb').innerHTML = all ? '<div class="feedback ok">' + L('Барлығы дұрыс!') + '</div>' : '<div class="feedback bad">' + L('Кейбір жауап дұрыс емес. Кеңесті қараңыз немесе қайта есептеңіз.') + '</div>';
      // в модель идёт только первая проверка этих чисел (повторные попытки после подсказок — не доказательство знания)
      if (!observed) { observed = true; AI.observe(S.bkt, 'p' + p.world, all ? 1 : 0, AI.guessFor('problem'), p.id + ':' + hintN); save(); }
      if (all && !solvedNow) { solvedNow = true; S.probs[p.id] = (S.probs[p.id] || 0) + 1; save(); addXP(15); }
      if (!all && !tutorShown) {
        tutorShown = true;
        tutorButton(qs('#tutorhold'), L('ЖИ-тәлімгер: қатем қайда?'), 'problem_help', function () {
          return { title: p.title, task: inst.text,
            answers: inst.answers.map(function (a, i) { return { label: a.label.replace(/[{}\\]/g, ''), unit: a.unit, student: qs('#a' + i).value, correct: E.fmt(a.value) }; }),
            solution: inst.steps };
        });
      }
    };
    qs('#hint').onclick = function () {
      if (hintN < inst.hints.length) hintN++;
      qs('#extra').innerHTML = '<h3>' + L('Кеңес') + '</h3><ul class="steps">' + inst.hints.slice(0, hintN).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    };
    qs('#sol').onclick = function () {
      qs('#extra').innerHTML = '<h3>' + L('Шешімі') + '</h3><ol class="steps">' + inst.steps.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol>' +
        '<p>' + L('<b>Жауап:</b> {0}', inst.answers.map(function (a) { return fx(a.label) + ' ≈ ' + E.fmt(a.value) + ' ' + esc(a.unit); }).join('; ')) + '</p>';
    };
    qs('#new').onclick = function () { screenProblem(id); };
  }

  // ================= Canvas: помощники =================
  function setupCanvas(cv, cssH) {
    var dpr = window.devicePixelRatio || 1;
    var w = cv.clientWidth || 320;
    cv.style.height = cssH + 'px';
    cv.width = Math.round(w * dpr); cv.height = Math.round(cssH * dpr);
    var ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: w, h: cssH };
  }
  function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  function colors() {
    return { text: cssVar('--text'), muted: cssVar('--muted'), line: cssVar('--line'), accent: cssVar('--accent'), ok: cssVar('--ok'), bad: cssVar('--bad'), gold: cssVar('--gold'), surface: cssVar('--surface') };
  }
  function alive(el) { return document.body.contains(el); }
  // Рисунок маятника: точка подвеса (x0,y0), длина в пикселях, угол
  function drawPendulum(ctx, x0, y0, Lpx, th, col, r) {
    var bx = x0 + Lpx * Math.sin(th), by = y0 + Lpx * Math.cos(th);
    ctx.strokeStyle = col.muted; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(bx, by); ctx.stroke();
    var g = ctx.createRadialGradient(bx - r / 3, by - r / 3, 1, bx, by, r);
    g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#6b7684');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(bx, by, r, 0, 2 * Math.PI); ctx.fill();
  }

  // ================= Симуляция мира 6: маятник и пружина =================
  function simOscillator(body) {
    var st = { mode: 'pend', l: 1, ang: 10, m: 0.5, k: 20, A: 0.1, run: true, t: 0, hist: [] };
    body.innerHTML = '<div class="seg" role="group" aria-label="' + L('Режим') + '"><button data-m="pend" aria-pressed="true">' + L('Математикалық маятник') + '</button><button data-m="spring" aria-pressed="false">' + L('Серіппелі маятник') + '</button></div>' +
      '<div class="ctrl" id="sliders"></div><canvas id="cv"></canvas><div class="card"><div class="kv" id="out"></div></div>' +
      '<div class="row"><button class="btn" id="pp">' + L('⏸ Тоқтату') + '</button><button class="btn ghost" id="rs">' + L('Басынан') + '</button></div>' +
      '<p class="small muted">' + L('Жоғарыда – қондырғы, ортада – x(t) графигі, оң жақта – энергия бағандары (Eк – көк, Eп – сары). Параметрлерді өзгертіп, периодтың неге тәуелді екенін бақылаңыз.') + '</p>';
    function slider(key, label, min, max, step, unit) {
      return '<div><label for="s-' + key + '">' + label + ': <b id="v-' + key + '">' + E.fmt(st[key]) + '</b> ' + unit + '</label><input type="range" id="s-' + key + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + st[key] + '"></div>';
    }
    function sliders() {
      var s = st.mode === 'pend'
        ? slider('l', L('Жіптің ұзындығы l'), 0.1, 2, 0.05, L('м')) + slider('ang', L('Амплитуда (бұрыш)'), 2, 15, 1, '°')
        : slider('m', L('Масса m'), 0.1, 2, 0.05, L('кг')) + slider('k', L('Қатаңдық k'), 5, 200, 5, L('Н/м')) + slider('A', L('Амплитуда A'), 0.02, 0.2, 0.01, L('м'));
      qs('#sliders', body).innerHTML = s;
      qsa('input[type=range]', body).forEach(function (r) {
        r.oninput = function () { var k = r.id.slice(2); st[k] = +r.value; qs('#v-' + k, body).textContent = E.fmt(st[k]); st.hist = []; };
      });
    }
    qsa('[data-m]', body).forEach(function (b) {
      b.onclick = function () { st.mode = b.dataset.m; qsa('[data-m]', body).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); st.t = 0; st.hist = []; sliders(); };
    });
    qs('#pp', body).onclick = function () { st.run = !st.run; this.textContent = st.run ? L('⏸ Тоқтату') : L('▶ Жалғастыру'); };
    qs('#rs', body).onclick = function () { st.t = 0; st.hist = []; };
    sliders();
    var cv = qs('#cv', body), c = setupCanvas(cv, 320), last = null;
    window.addEventListener('resize', function onR() { if (!alive(cv)) return window.removeEventListener('resize', onR); c = setupCanvas(cv, 320); });
    function frame(ts) {
      if (!alive(cv)) return;
      var dt = last ? Math.min(0.05, (ts - last) / 1000) : 0; last = ts;
      if (st.run) st.t += dt;
      var w, A, Tp, txt;
      if (st.mode === 'pend') { w = Math.sqrt(9.8 / st.l); A = st.ang * Math.PI / 180; }
      else { w = Math.sqrt(st.k / st.m); A = st.A; }
      Tp = 2 * Math.PI / w;
      var ph = w * st.t, xr = Math.sin(ph); // x/A
      if (st.run) { st.hist.push([st.t, xr]); if (st.hist.length > 600) st.hist.shift(); }
      var ctx = c.ctx, W = c.w, H = c.h, col = colors();
      ctx.clearRect(0, 0, W, H);
      var topH = H * 0.58, ax = W * 0.36;
      // Установка
      ctx.fillStyle = col.muted; ctx.fillRect(ax - 60, 14, 120, 6);
      if (st.mode === 'pend') {
        var Lpx = (topH - 50) * Math.min(1, 0.35 + st.l / 3);
        drawPendulum(ctx, ax, 20, Lpx, A * xr, col, 12);
        ctx.setLineDash([4, 4]); ctx.strokeStyle = col.line; ctx.beginPath(); ctx.moveTo(ax, 20); ctx.lineTo(ax, 20 + Lpx + 14); ctx.stroke(); ctx.setLineDash([]);
        txt = { T: Tp, nu: 1 / Tp, w: w, E: null };
      } else {
        var y0 = 20, yEq = topH * 0.62, dy = xr * (topH * 0.22) * (st.A / 0.2);
        var yb = yEq + dy, coils = 14;
        ctx.strokeStyle = col.text; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(ax, y0);
        for (var i = 1; i <= coils; i++) { var yy = y0 + (yb - y0 - 18) * i / coils; ctx.lineTo(ax + (i % 2 ? 12 : -12), yy); }
        ctx.lineTo(ax, yb - 18); ctx.stroke();
        ctx.fillStyle = col.accent; ctx.fillRect(ax - 22, yb - 18, 44, 36);
        ctx.setLineDash([4, 4]); ctx.strokeStyle = col.line; ctx.beginPath(); ctx.moveTo(ax - 50, yEq); ctx.lineTo(ax + 50, yEq); ctx.stroke(); ctx.setLineDash([]);
        txt = { T: Tp, nu: 1 / Tp, w: w, E: st.k * st.A * st.A / 2 };
      }
      // Энергия
      var ek = Math.pow(Math.cos(ph), 2), ep = Math.pow(Math.sin(ph), 2), bx = W * 0.72, bh = topH - 50;
      ctx.fillStyle = col.line; ctx.fillRect(bx, 20, 26, bh); ctx.fillRect(bx + 40, 20, 26, bh);
      ctx.fillStyle = col.accent; ctx.fillRect(bx, 20 + bh * (1 - ek), 26, bh * ek);
      ctx.fillStyle = col.gold; ctx.fillRect(bx + 40, 20 + bh * (1 - ep), 26, bh * ep);
      ctx.fillStyle = col.text; ctx.font = '13px system-ui'; ctx.fillText(L('Eк'), bx + 5, 20 + bh + 16); ctx.fillText(L('Eп'), bx + 45, 20 + bh + 16);
      // График x(t) за последние 2 периода
      var gy = topH + 10, gh = H - gy - 10, span = 2 * Tp;
      ctx.strokeStyle = col.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(10, gy + gh / 2); ctx.lineTo(W - 10, gy + gh / 2); ctx.stroke();
      ctx.fillStyle = col.muted; ctx.fillText('x(t)', 12, gy + 12);
      ctx.strokeStyle = col.accent; ctx.lineWidth = 2; ctx.beginPath();
      var t0 = st.t - span, started = false;
      st.hist.forEach(function (pnt) {
        if (pnt[0] < t0) return;
        var px = 10 + (pnt[0] - t0) / span * (W - 20), py = gy + gh / 2 - pnt[1] * gh * 0.42;
        if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
      });
      ctx.stroke();
      qs('#out', body).innerHTML = L('T = <b>{0}</b> с · ν = <b>{1}</b> Гц · ω = <b>{2}</b> рад/с{3}', E.fmt(txt.T), E.fmt(txt.nu), E.fmt(txt.w), (txt.E !== null ? ' ' + L('· E = kA²/2 = <b>{0}</b> Дж', E.fmt(txt.E)) : ' · <span class="muted">' + L('T массаға тәуелді емес') + '</span>'));
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // ================= Симуляция мира 2: наклонная плоскость и машина Атвуда =================
  function simDynamics(body) {
    var st = { mode: 'incline', al: 30, mu: 0.2, m1: 0.3, m2: 0.4, t: 0, run: true };
    body.innerHTML = '<div class="seg" role="group" aria-label="' + L('Режим') + '"><button data-m="incline" aria-pressed="true">' + L('Көлбеу жазықтық') + '</button><button data-m="atwood" aria-pressed="false">' + L('Атвуд машинасы') + '</button></div>' +
      '<div class="ctrl" id="sliders"></div><canvas id="cv"></canvas><div class="card"><div class="kv" id="out"></div></div>' +
      '<div class="row"><button class="btn primary" id="go">' + L('▶ Жіберу') + '</button><button class="btn ghost" id="rs">' + L('Басына қайтару') + '</button></div>' +
      '<p class="small muted" id="note"></p>';
    function slider(key, label, min, max, step, unit) {
      return '<div><label for="s-' + key + '">' + label + ': <b id="v-' + key + '">' + E.fmt(st[key]) + '</b> ' + unit + '</label><input type="range" id="s-' + key + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + st[key] + '"></div>';
    }
    function sliders() {
      qs('#sliders', body).innerHTML = st.mode === 'incline'
        ? slider('al', L('Көлбеулік бұрышы α'), 0, 60, 1, '°') + slider('mu', L('Үйкеліс коэффициенті μ'), 0, 0.8, 0.01, '')
        : slider('m1', L('Сол жақ жүк m₁'), 0.1, 1, 0.01, L('кг')) + slider('m2', L('Оң жақ жүк m₂'), 0.1, 1, 0.01, L('кг'));
      qs('#note', body).textContent = st.mode === 'incline'
        ? L('Көрсеткілер: mg – ауырлық күші (қызыл), N – тірек реакциясы (көк), Fүйк – үйкеліс (сары). tg α ≤ μ болса, дене орнынан қозғалмайды (тыныштық үйкелісі).')
        : L('Жіп пен блок салмақсыз, үйкеліс жоқ. Үдеу a = g(m₂ − m₁)/(m₁ + m₂), керілу T = 2m₁m₂g/(m₁ + m₂).');
      qsa('input[type=range]', body).forEach(function (r) {
        r.oninput = function () { var k = r.id.slice(2); st[k] = +r.value; qs('#v-' + k, body).textContent = E.fmt(st[k]); st.t = 0; st.run = false; };
      });
    }
    qsa('[data-m]', body).forEach(function (b) {
      b.onclick = function () { st.mode = b.dataset.m; qsa('[data-m]', body).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); st.t = 0; st.run = false; sliders(); };
    });
    qs('#go', body).onclick = function () { st.t = 0; st.run = true; };
    qs('#rs', body).onclick = function () { st.t = 0; st.run = false; };
    sliders(); st.run = false;
    var cv = qs('#cv', body), c = setupCanvas(cv, 300), last = null;
    window.addEventListener('resize', function onR() { if (!alive(cv)) return window.removeEventListener('resize', onR); c = setupCanvas(cv, 300); });
    function arrow(ctx, x, y, dx, dy, color, label) {
      var len = Math.hypot(dx, dy); if (len < 2) return;
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx, y + dy); ctx.stroke();
      var ux = dx / len, uy = dy / len;
      ctx.beginPath(); ctx.moveTo(x + dx, y + dy); ctx.lineTo(x + dx - 9 * ux + 5 * uy, y + dy - 9 * uy - 5 * ux); ctx.lineTo(x + dx - 9 * ux - 5 * uy, y + dy - 9 * uy + 5 * ux); ctx.fill();
      ctx.font = 'bold 13px system-ui'; ctx.fillText(label, x + dx + 4, y + dy - 4);
    }
    function frame(ts) {
      if (!alive(cv)) return;
      var dt = last ? Math.min(0.05, (ts - last) / 1000) : 0; last = ts;
      if (st.run) st.t += dt;
      var ctx = c.ctx, W = c.w, H = c.h, col = colors(), g = 9.8;
      ctx.clearRect(0, 0, W, H);
      if (st.mode === 'incline') {
        var ar = st.al * Math.PI / 180, moving = Math.tan(ar) > st.mu + 1e-9;
        var a = moving ? g * (Math.sin(ar) - st.mu * Math.cos(ar)) : 0;
        var Lm = 2; // длина плоскости 2 м
        var s = Math.min(Lm, a * st.t * st.t / 2);
        if (s >= Lm) st.run = false;
        var x0 = 30, y0 = H - 30, len = Math.min(W - 60, (H - 60) / Math.max(0.2, Math.sin(ar))) ;
        var x1 = x0 + len * Math.cos(ar), y1 = y0 - len * Math.sin(ar);
        ctx.fillStyle = col.line; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x1, y0); ctx.closePath(); ctx.fill();
        ctx.fillStyle = col.muted; ctx.font = '13px system-ui'; ctx.fillText('α = ' + st.al + '°', x0 + 34, y0 - 6);
        // брусок: стартует сверху, едет вниз
        var pos = 1 - s / Lm, bw = 44, bh = 26;
        var cx = x0 + (len - 30) * pos * Math.cos(ar) + 15 * Math.cos(ar), cy = y0 - (len - 30) * pos * Math.sin(ar) - 15 * Math.sin(ar);
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(-ar);
        ctx.fillStyle = col.accent; ctx.fillRect(-bw / 2, -bh, bw, bh); ctx.restore();
        // центр бруска
        var mx = cx - (bh / 2) * Math.sin(ar), my = cy - (bh / 2) * Math.cos(ar), sc = 7;
        arrow(ctx, mx, my, 0, g * sc, col.bad, 'mg');
        arrow(ctx, mx, my, -g * Math.cos(ar) * Math.sin(ar) * sc, -g * Math.cos(ar) * Math.cos(ar) * sc, col.accent, 'N');
        var ff = moving ? st.mu * g * Math.cos(ar) : g * Math.sin(ar);
        arrow(ctx, mx, my, ff * Math.cos(ar) * sc, -ff * Math.sin(ar) * sc, col.gold, L('Fүйк'));
        qs('#out', body).innerHTML = L('{0} · N = mg cos α · t = <b>{1}</b> с · s = <b>{2}</b> м', (moving ? L('a = g(sin α − μ cos α) = <b>{0}</b> м/с²', E.fmt(a)) : L('<b>Дене тыныштықта</b> (tg α = {0} ≤ μ)', E.fmt(Math.tan(ar)))), E.fixed(st.t, 2), E.fixed(s, 2));
      } else {
        var m1 = st.m1, m2 = st.m2, aa = g * (m2 - m1) / (m1 + m2), T = 2 * m1 * m2 * g / (m1 + m2);
        var maxS = 1, sh = aa * st.t * st.t / 2;
        if (Math.abs(sh) >= maxS) { sh = Math.sign(sh) * maxS; st.run = false; }
        var px = W / 2, py = 40, r = 26, scale = (H - 120) / 2;
        ctx.strokeStyle = col.text; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.stroke();
        ctx.fillStyle = col.muted; ctx.fillRect(px - 3, 6, 6, py - 6);
        var yL = py + 90 - sh * scale, yR = py + 90 + sh * scale;
        ctx.strokeStyle = col.muted; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(px - r, py); ctx.lineTo(px - r, yL); ctx.moveTo(px + r, py); ctx.lineTo(px + r, yR); ctx.stroke();
        function box(x, y, m, lab) { var hh = 20 + m * 40; ctx.fillStyle = col.accent; ctx.fillRect(x - 18, y, 36, hh); ctx.fillStyle = col.text; ctx.font = '12px system-ui'; ctx.fillText(lab, x + 24, y + hh / 2 + 4); }
        box(px - r, yL, m1, 'm₁'); box(px + r, yR, m2, 'm₂');
        qs('#out', body).innerHTML = L('a = <b>{0}</b> м/с² · T = <b>{1}</b> Н · t = <b>{2}</b> с{3}', E.fmt(Math.abs(aa)), E.fmt(T), E.fixed(st.t, 2), (Math.abs(aa) < 1e-9 ? ' · <span class="muted">' + L('m₁ = m₂ – тепе-теңдік') + '</span>' : ''));
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // ================= Симуляция мира 1: бросок тела =================
  function simKinematics(body) {
    var st = { v0: 20, al: 45, h0: 0, t: 0, run: false, traces: [] };
    var g = 9.8;
    body.innerHTML = '<div class="ctrl" id="sliders"></div><canvas id="cv"></canvas><div class="card"><div class="kv" id="out"></div></div>' +
      '<div class="row"><button class="btn primary" id="go">' + L('▶ Лақтыру') + '</button><button class="btn ghost" id="clr">' + L('Іздерді өшіру') + '</button></div>' +
      '<p class="small muted">' + L('Ауа кедергісі жоқ. Горизонталь бойымен – бірқалыпты қозғалыс (vₓ = v₀ cos α = const), вертикаль бойымен – g үдеумен бірқалыпты үдемелі. Көк көрсеткі – жылдамдық, үзік сызықтар – оның vₓ және v_y құраушылары. α = 0 – горизонталь лақтыру, α = 90° – вертикаль жоғары. Бұрыштарды салыстырыңыз: 45° кезінде (h₀ = 0) қашықтық ең үлкен.') + '</p>';
    function slider(key, label, min, max, step, unit) {
      return '<div><label for="s-' + key + '">' + label + ': <b id="v-' + key + '">' + E.fmt(st[key]) + '</b> ' + unit + '</label><input type="range" id="s-' + key + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + st[key] + '"></div>';
    }
    qs('#sliders', body).innerHTML = slider('v0', L('Бастапқы жылдамдық v₀'), 1, 40, 1, L('м/с')) + slider('al', L('Лақтыру бұрышы α'), 0, 90, 1, '°') + slider('h0', L('Бастапқы биіктік h₀'), 0, 40, 1, L('м'));
    qsa('input[type=range]', body).forEach(function (r) {
      r.oninput = function () { var k = r.id.slice(2); st[k] = +r.value; qs('#v-' + k, body).textContent = E.fmt(st[k]); st.t = 0; st.run = false; };
    });
    // параметры полёта по формулам
    function flight(v0, al, h0) {
      var ar = al * Math.PI / 180, vx = v0 * Math.cos(ar), vy = v0 * Math.sin(ar);
      var T = (vy + Math.sqrt(vy * vy + 2 * g * h0)) / g;
      return { vx: vx, vy: vy, T: T, L: vx * T, H: h0 + vy * vy / (2 * g) };
    }
    qs('#go', body).onclick = function () { st.t = 0; st.run = true; };
    qs('#clr', body).onclick = function () { st.traces = []; };
    var cv = qs('#cv', body), c = setupCanvas(cv, 300), last = null;
    window.addEventListener('resize', function onR() { if (!alive(cv)) return window.removeEventListener('resize', onR); c = setupCanvas(cv, 300); });
    function frame(ts) {
      if (!alive(cv)) return;
      var dt = last ? Math.min(0.05, (ts - last) / 1000) : 0; last = ts;
      var f = flight(st.v0, st.al, st.h0);
      if (st.run) { st.t += dt; if (st.t >= f.T) { st.t = f.T; st.run = false; st.traces.push({ v0: st.v0, al: st.al, h0: st.h0 }); if (st.traces.length > 6) st.traces.shift(); } }
      var ctx = c.ctx, W = c.w, H = c.h, col = colors();
      ctx.clearRect(0, 0, W, H);
      // масштаб: помещаем все траектории (и не меньше 10 м)
      var maxL = Math.max(10, f.L), maxH = Math.max(5, f.H);
      st.traces.forEach(function (q) { var ff = flight(q.v0, q.al, q.h0); maxL = Math.max(maxL, ff.L); maxH = Math.max(maxH, ff.H); });
      var pl = 34, pb = 26, pt = 14, sc = Math.min((W - pl - 14) / maxL, (H - pb - pt) / maxH);
      function X(x) { return pl + x * sc; } function Y(y) { return H - pb - y * sc; }
      // земля и сетка
      ctx.strokeStyle = col.line; ctx.lineWidth = 1; ctx.fillStyle = col.muted; ctx.font = '11px system-ui';
      var stepM = maxL > 80 ? 20 : maxL > 30 ? 10 : 5;
      for (var xm = 0; xm <= maxL + 0.01; xm += stepM) { ctx.beginPath(); ctx.moveTo(X(xm), Y(0)); ctx.lineTo(X(xm), Y(0) + 4); ctx.stroke(); ctx.fillText(xm + '', X(xm) - 4, H - 8); }
      ctx.strokeStyle = col.text; ctx.beginPath(); ctx.moveTo(pl - 10, Y(0)); ctx.lineTo(W - 6, Y(0)); ctx.stroke();
      ctx.fillText(L('x, м'), W - 34, Y(0) - 6);
      if (st.h0 > 0) { ctx.fillStyle = col.line; ctx.fillRect(pl - 12, Y(st.h0), 12, st.h0 * sc); }
      // прошлые траектории
      function path(q, color, upTo, dash) {
        var ff = flight(q.v0, q.al, q.h0), n = 60, tEnd = upTo === undefined ? ff.T : upTo;
        ctx.setLineDash(dash || []); ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.beginPath();
        for (var i = 0; i <= n; i++) { var tt = tEnd * i / n, x = ff.vx * tt, y = q.h0 + ff.vy * tt - g * tt * tt / 2; if (i) ctx.lineTo(X(x), Y(y)); else ctx.moveTo(X(x), Y(y)); }
        ctx.stroke(); ctx.setLineDash([]);
      }
      st.traces.forEach(function (q) { path(q, col.muted, undefined, [4, 4]); });
      path(st, col.accent, st.t);
      // тело и вектор скорости
      var x = f.vx * st.t, y = st.h0 + f.vy * st.t - g * st.t * st.t / 2, vyNow = f.vy - g * st.t, vs = 2.2;
      var bx = X(x), by = Y(y);
      ctx.strokeStyle = col.accent; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + f.vx * vs, by - vyNow * vs); ctx.stroke();
      ctx.setLineDash([3, 3]); ctx.strokeStyle = col.gold;
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + f.vx * vs, by); ctx.moveTo(bx, by); ctx.lineTo(bx, by - vyNow * vs); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = col.bad; ctx.beginPath(); ctx.arc(bx, by, 6, 0, 7); ctx.fill();
      // высшая точка
      if (f.vy > 0) { var tH = f.vy / g; ctx.fillStyle = col.muted; ctx.fillText('h_max', X(f.vx * tH) - 14, Y(f.H) - 6); }
      qs('#out', body).innerHTML = L('t = <b>{0}</b> с · x = <b>{1}</b> м · y = <b>{2}</b> м · vₓ = {3} м/с · v_y = {4} м/с<br>Ұшу уақыты T = <b>{5}</b> с · ұшу қашықтығы L = <b>{6}</b> м · ең үлкен биіктік h_max = <b>{7}</b> м', E.fixed(st.t, 2), E.fixed(x, 1), E.fixed(y, 1), E.fmt(f.vx), E.fmt(vyNow), E.fmt(f.T), E.fmt(f.L), E.fmt(f.H));
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // ================= Симуляция мира 3: центральный удар двух тел =================
  function simCollision(body) {
    var st = { mode: 'elastic', m1: 2, m2: 1, v1: 3, v2: -1, t: 0, run: false };
    body.innerHTML = '<div class="seg" role="group" aria-label="' + L('Соққы түрі') + '"><button data-m="elastic" aria-pressed="true">' + L('Серпімді соққы') + '</button><button data-m="inelastic" aria-pressed="false">' + L('Серпімсіз соққы') + '</button></div>' +
      '<div class="ctrl" id="sliders"></div><canvas id="cv"></canvas><div class="card"><div class="kv" id="out"></div></div>' +
      '<div class="row"><button class="btn primary" id="go">' + L('▶ Жіберу') + '</button><button class="btn ghost" id="rs">' + L('Басына қайтару') + '</button></div>' +
      '<p class="small muted">' + L('Үйкеліс жоқ, соққы центрлік. Оң бағыт – оңға. Бағандар: p – жүйенің импульсі, Eк – кинетикалық энергия, соққыға дейін және кейін. Серпімді соққыда екеуі де сақталады; серпімсізде импульс сақталады, ал Eк-ның бір бөлігі жылуға (Q) айналады.') + '</p>';
    function slider(key, label, min, max, step, unit) {
      return '<div><label for="s-' + key + '">' + label + ': <b id="v-' + key + '">' + E.fmt(st[key]) + '</b> ' + unit + '</label><input type="range" id="s-' + key + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + st[key] + '"></div>';
    }
    qs('#sliders', body).innerHTML = slider('m1', L('Сол жақ дене m₁'), 0.5, 5, 0.5, L('кг')) + slider('v1', L('Оның жылдамдығы v₁'), 0, 5, 0.5, L('м/с')) +
      slider('m2', L('Оң жақ дене m₂'), 0.5, 5, 0.5, L('кг')) + slider('v2', L('Оның жылдамдығы v₂'), -5, 5, 0.5, L('м/с'));
    function reset() { st.t = 0; st.run = false; }
    qsa('input[type=range]', body).forEach(function (r) { r.oninput = function () { var k = r.id.slice(2); st[k] = +r.value; qs('#v-' + k, body).textContent = E.fmt(st[k]); reset(); }; });
    qsa('[data-m]', body).forEach(function (b) { b.onclick = function () { st.mode = b.dataset.m; qsa('[data-m]', body).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); reset(); }; });
    qs('#go', body).onclick = function () { st.t = 0; st.run = true; };
    qs('#rs', body).onclick = reset;
    // скорости после удара по формулам
    function after() {
      var m1 = st.m1, m2 = st.m2, v1 = st.v1, v2 = st.v2;
      if (st.mode === 'inelastic') { var u = (m1 * v1 + m2 * v2) / (m1 + m2); return [u, u]; }
      return [((m1 - m2) * v1 + 2 * m2 * v2) / (m1 + m2), ((m2 - m1) * v2 + 2 * m1 * v1) / (m1 + m2)];
    }
    var cv = qs('#cv', body), c = setupCanvas(cv, 260), last = null;
    window.addEventListener('resize', function onR() { if (!alive(cv)) return window.removeEventListener('resize', onR); c = setupCanvas(cv, 260); });
    function frame(ts) {
      if (!alive(cv)) return;
      var dt = last ? Math.min(0.05, (ts - last) / 1000) : 0; last = ts;
      if (st.run) st.t += dt;
      var ctx = c.ctx, W = c.w, H = c.h, col = colors();
      ctx.clearRect(0, 0, W, H);
      var trackY = 100, Lm = 10, sc = (W - 20) / Lm; // дорожка 10 м
      var w1 = 18 + st.m1 * 6, w2 = 18 + st.m2 * 6; // размер тел зависит от массы (в метрах на рисунке)
      var x1 = 2.5, x2 = 6.5, gap = x2 - x1 - (w1 + w2) / (2 * sc);
      var rel = st.v1 - st.v2, tc = rel > 0 ? gap / rel : Infinity; // момент удара
      var p1, p2, u = after(), hit = st.t >= tc;
      if (!hit) { p1 = x1 + st.v1 * st.t; p2 = x2 + st.v2 * st.t; }
      else { var dt2 = st.t - tc; p1 = x1 + st.v1 * tc + u[0] * dt2; p2 = x2 + st.v2 * tc + u[1] * dt2; }
      if (st.run && (p1 < -1 && p2 < -1 || p1 > Lm + 1 && p2 > Lm + 1 || st.t > 8)) st.run = false;
      ctx.strokeStyle = col.text; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, trackY); ctx.lineTo(W, trackY); ctx.stroke();
      function block(p, w, color, lab, v) {
        var x = 10 + p * sc; ctx.fillStyle = color; ctx.fillRect(x - w / 2, trackY - w, w, w);
        ctx.fillStyle = col.text; ctx.font = '12px system-ui'; ctx.fillText(lab, x - 8, trackY - w - 6);
        if (Math.abs(v) > 1e-9) { var len = v * 12; ctx.strokeStyle = col.gold; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x, trackY + 14); ctx.lineTo(x + len, trackY + 14); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(x + len, trackY + 14); ctx.lineTo(x + len - 7 * Math.sign(len), trackY + 9); ctx.lineTo(x + len - 7 * Math.sign(len), trackY + 19); ctx.fillStyle = col.gold; ctx.fill(); }
      }
      block(p1, w1, col.accent, 'm₁', hit ? u[0] : st.v1);
      block(p2, w2, col.bad, 'm₂', hit ? u[1] : st.v2);
      // бағандар: импульс и энергия до/после
      var pB = st.m1 * st.v1 + st.m2 * st.v2, pA = st.m1 * u[0] + st.m2 * u[1];
      var eB = st.m1 * st.v1 * st.v1 / 2 + st.m2 * st.v2 * st.v2 / 2, eA = st.m1 * u[0] * u[0] / 2 + st.m2 * u[1] * u[1] / 2;
      var maxV = Math.max(1, Math.abs(pB), eB), base = H - 18, bh = 90;
      var bars = [[L('p дейін'), pB, col.accent], [L('p кейін'), pA, col.accent], [L('Eк дейін'), eB, col.ok], [L('Eк кейін'), eA, col.ok]];
      if (st.mode === 'inelastic') bars.push(['Q', eB - eA, col.gold]);
      var bw = Math.min(56, (W - 20) / bars.length - 10);
      bars.forEach(function (b, i) {
        var x = 14 + i * (bw + 10), hgt = Math.abs(b[1]) / maxV * (bh - 20);
        ctx.fillStyle = b[2]; ctx.globalAlpha = (i === 1 || i === 3) && !hit ? 0.35 : 1;
        ctx.fillRect(x, base - hgt, bw, hgt); ctx.globalAlpha = 1;
        ctx.fillStyle = col.muted; ctx.font = '11px system-ui'; ctx.fillText(b[0], x, base + 13); ctx.fillStyle = col.text; ctx.fillText(E.fmt(b[1]), x, base - hgt - 4);
      });
      qs('#out', body).innerHTML = L('{0} · p = {1} кг·м/с{2}', (rel > 0 ? L('Соққыдан кейін: u₁ = <b>{0}</b> м/с, u₂ = <b>{1}</b> м/с', E.fmt(u[0]), E.fmt(u[1])) : L('<b>Денелер кездеспейді</b> (v₁ ≤ v₂)')), E.fmt(pB), (st.mode === 'inelastic' ? ' ' + L('· Q = <b>{0}</b> Дж', E.fmt(eB - eA)) : ' ' + L('· Eк = {0} Дж', E.fmt(eB))));
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // ================= Симуляция мира 4: домалау жарысы / айналатын орындық =================
  function simRotation(body) {
    var st = { mode: 'race', al: 20, r: 0.9, t: 0, run: false, phi: 0 };
    var g = 9.8, Lm = 2;
    var racers = [
      { name: L('Сырғанайтын брусок (үйкеліссіз)'), k: 0 }, { name: L('Тұтас шар'), k: 2 / 5 },
      { name: L('Тұтас диск'), k: 1 / 2 }, { name: L('Жұқа құрсау'), k: 1 }
    ];
    var I0 = 2, mHand = 2, w0 = 2, Lmom = (I0 + 2 * mHand * 0.9 * 0.9) * w0; // орындық: L тұрақты
    body.innerHTML = '<div class="seg" role="group" aria-label="' + L('Режим') + '"><button data-m="race" aria-pressed="true">' + L('Домалау жарысы') + '</button><button data-m="chair" aria-pressed="false">' + L('Айналатын орындық') + '</button></div>' +
      '<div class="ctrl" id="sliders"></div><canvas id="cv"></canvas><div class="card"><div class="kv" id="out"></div></div>' +
      '<div class="row" id="btns"><button class="btn primary" id="go">' + L('▶ Жіберу') + '</button><button class="btn ghost" id="rs">' + L('Басына қайтару') + '</button></div><p class="small muted" id="note"></p>';
    function slider(key, label, min, max, step, unit) {
      return '<div><label for="s-' + key + '">' + label + ': <b id="v-' + key + '">' + E.fmt(st[key]) + '</b> ' + unit + '</label><input type="range" id="s-' + key + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + st[key] + '"></div>';
    }
    function ui() {
      var race = st.mode === 'race';
      qs('#sliders', body).innerHTML = race ? slider('al', L('Көлбеулік бұрышы α'), 2, 45, 1, '°') : slider('r', L('Жүктерден оське дейінгі қашықтық r'), 0.15, 0.9, 0.05, L('м'));
      qs('#btns', body).style.display = race ? '' : 'none';
      qs('#note', body).textContent = race
        ? L('Барлық денелер бір биіктіктен тыныштықтан қозғалады, жазықтықтың ұзындығы 2 м. Домалайтын денелердің үдеуі a = g sin α/(1 + I/(mR²)) – масса мен радиусқа тәуелді емес, тек пішінге (массаның осьтен қалай үлестірілгеніне) тәуелді. Энергияның бір бөлігі айналуға кететіндіктен, домалайтын денелер сырғанайтын брусоктан баяу.')
        : L('Жоғарыдан қарағандағы көрініс: орындықтағы адам екі қолында m = 2 кг жүк ұстап тұр, орындық пен адамның өз инерция моменті 2 кг·м². Үйкеліс жоқ, сыртқы күш моменті нөлге тең, сондықтан L = Iω = const. Жүктерді оське жақындатыңыз (r кемиді): I кемиді, ω артады. Кинетикалық энергия Iω²/2 = L²/(2I) артады – оны адамның бұлшықеттерінің жұмысы береді.');
      qsa('input[type=range]', body).forEach(function (r) { r.oninput = function () { var k = r.id.slice(2); st[k] = +r.value; qs('#v-' + k, body).textContent = E.fmt(st[k]); if (k === 'al') { st.t = 0; st.run = false; } }; });
    }
    qsa('[data-m]', body).forEach(function (b) { b.onclick = function () { st.mode = b.dataset.m; qsa('[data-m]', body).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); st.t = 0; st.run = false; ui(); }; });
    qs('#go', body).onclick = function () { st.t = 0; st.run = true; };
    qs('#rs', body).onclick = function () { st.t = 0; st.run = false; };
    ui();
    var cv = qs('#cv', body), c = setupCanvas(cv, 280), last = null;
    window.addEventListener('resize', function onR() { if (!alive(cv)) return window.removeEventListener('resize', onR); c = setupCanvas(cv, 280); });
    function frame(ts) {
      if (!alive(cv)) return;
      var dt = last ? Math.min(0.05, (ts - last) / 1000) : 0; last = ts;
      var ctx = c.ctx, W = c.w, H = c.h, col = colors();
      ctx.clearRect(0, 0, W, H);
      if (st.mode === 'race') {
        if (st.run) st.t += dt;
        var sa = Math.sin(st.al * Math.PI / 180), x0 = 12, x1 = W - 24, lane = (H - 20) / 4, html = [];
        var allDone = true;
        racers.forEach(function (rc, i) {
          var a = g * sa / (1 + rc.k), tEnd = Math.sqrt(2 * Lm / a), s = Math.min(Lm, a * st.t * st.t / 2);
          if (s < Lm) allDone = false;
          var y = 14 + i * lane + lane * 0.62, px = x0 + (x1 - x0) * s / Lm, R = 13;
          ctx.strokeStyle = col.line; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x0, y + R); ctx.lineTo(x1 + 12, y + R); ctx.stroke();
          ctx.strokeStyle = col.bad; ctx.beginPath(); ctx.moveTo(x1 + R, y - R - 4); ctx.lineTo(x1 + R, y + R); ctx.stroke();
          if (rc.k === 0) { ctx.fillStyle = col.gold; ctx.fillRect(px - R + R, y - R, 2 * R, 2 * R); }
          else {
            var cx = px + R, rot = s / 0.13; // поворот колеса (условный радиус)
            ctx.fillStyle = rc.k === 1 ? 'transparent' : col.accent; ctx.strokeStyle = col.accent; ctx.lineWidth = rc.k === 1 ? 4 : 2;
            ctx.beginPath(); ctx.arc(cx, y, R, 0, 7); if (rc.k !== 1) ctx.fill(); ctx.stroke();
            ctx.strokeStyle = col.surface || '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx, y); ctx.lineTo(cx + R * Math.cos(rot), y + R * Math.sin(rot)); ctx.stroke();
            if (rc.k === 1) { ctx.strokeStyle = col.accent; ctx.beginPath(); ctx.moveTo(cx, y); ctx.lineTo(cx + R * Math.cos(rot), y + R * Math.sin(rot)); ctx.stroke(); }
          }
          ctx.fillStyle = col.text; ctx.font = '12px system-ui'; ctx.fillText(L('{0} · a = {1} м/с²', rc.name, E.fmt(a)), x0, y - R - 6);
          html.push(L('{0}: t = <b>{1}</b> с', rc.name, E.fmt(tEnd)));
        });
        if (st.run && allDone) st.run = false;
        qs('#out', body).innerHTML = L('t = <b>{0}</b> с · мәре уақыттары: {1}', E.fixed(st.t, 2), html.join(' · '));
      } else {
        var I = I0 + 2 * mHand * st.r * st.r, w = Lmom / I;
        st.phi += w * dt;
        var cx2 = W / 2, cy2 = H / 2, sc = Math.min(W, H) / 2.4;
        ctx.strokeStyle = col.line; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx2, cy2, 0.45 * sc, 0, 7); ctx.stroke();
        ctx.fillStyle = col.accent; ctx.beginPath(); ctx.arc(cx2, cy2, 0.22 * sc, 0, 7); ctx.fill();
        [0, Math.PI].forEach(function (off) {
          var ang = st.phi + off, hx = cx2 + st.r * sc * Math.cos(ang), hy = cy2 + st.r * sc * Math.sin(ang);
          ctx.strokeStyle = col.text; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(cx2 + 0.2 * sc * Math.cos(ang), cy2 + 0.2 * sc * Math.sin(ang)); ctx.lineTo(hx, hy); ctx.stroke();
          ctx.fillStyle = col.gold; ctx.beginPath(); ctx.arc(hx, hy, 11, 0, 7); ctx.fill();
        });
        ctx.fillStyle = col.muted; ctx.font = '12px system-ui'; ctx.fillText('ω', cx2 + 0.5 * sc, cy2 - 0.5 * sc);
        qs('#out', body).innerHTML = L('I = <b>{0}</b> кг·м² · ω = <b>{1}</b> рад/с · L = Iω = <b>{2}</b> кг·м²/с (тұрақты) · Eк = Iω²/2 = <b>{3}</b> Дж', E.fmt(I), E.fmt(w), E.fmt(Lmom), E.fmt(I * w * w / 2));
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // ================= Симуляция мира 5: серіппелерді қосу / сымның созылуы =================
  // Зигзаг-пружина между (x, y1) и (x, y2)
  function drawSpring(ctx, x, y1, y2, coils, wd, color) {
    var n = coils * 2, lead = 6, len = y2 - y1 - 2 * lead;
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y1); ctx.lineTo(x, y1 + lead);
    for (var i = 1; i <= n; i++) ctx.lineTo(x + (i === n ? 0 : (i % 2 ? wd : -wd)), y1 + lead + len * i / n);
    ctx.lineTo(x, y2); ctx.stroke();
  }
  function simDeform(body) {
    var st = { mode: 'springs', conn: 'single', k1: 60, k2: 120, m: 0.5, E: 200, d: 1, l0: 2, mw: 10, x: 0 };
    var g = 9.8, L0 = 0.25; // м, бос серіппенің ұзындығы (сурет үшін)
    body.innerHTML = '<div class="seg" role="group" aria-label="' + L('Режим') + '"><button data-m="springs" aria-pressed="true">' + L('Серіппелер') + '</button><button data-m="wire" aria-pressed="false">' + L('Сымның созылуы') + '</button></div>' +
      '<div id="conn"></div><div class="ctrl" id="sliders"></div><canvas id="cv"></canvas><div class="card"><div class="kv" id="out"></div></div><p class="small muted" id="note"></p>';
    function slider(key, label, min, max, step, unit) {
      return '<div><label for="s-' + key + '">' + label + ': <b id="v-' + key + '">' + E.fmt(st[key]) + '</b> ' + unit + '</label><input type="range" id="s-' + key + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + st[key] + '"></div>';
    }
    function kEq() { return st.conn === 'single' ? st.k1 : st.conn === 'series' ? st.k1 * st.k2 / (st.k1 + st.k2) : st.k1 + st.k2; }
    function ui() {
      var sp = st.mode === 'springs';
      qs('#conn', body).innerHTML = sp ? '<div class="seg" role="group" aria-label="' + L('Қосу тәсілі') + '"><button data-c="single" aria-pressed="' + (st.conn === 'single') + '">' + L('Бір серіппе') + '</button><button data-c="series" aria-pressed="' + (st.conn === 'series') + '">' + L('Тізбектей') + '</button><button data-c="parallel" aria-pressed="' + (st.conn === 'parallel') + '">' + L('Параллель') + '</button></div>' : '';
      qs('#sliders', body).innerHTML = sp
        ? slider('k1', L('Қатаңдық k₁'), 20, 200, 10, L('Н/м')) + (st.conn === 'single' ? '' : slider('k2', L('Қатаңдық k₂'), 20, 200, 10, L('Н/м'))) + slider('m', L('Жүктің массасы m'), 0.1, 1, 0.1, L('кг'))
        : slider('E', L('Юнг модулі E'), 50, 220, 10, L('ГПа')) + slider('d', L('Сымның диаметрі d'), 0.5, 2, 0.1, L('мм')) + slider('l0', L('Бастапқы ұзындық l₀'), 0.5, 3, 0.5, L('м')) + slider('mw', L('Жүктің массасы m'), 1, 20, 1, L('кг'));
      qs('#note', body).textContent = sp
        ? L('Тепе-теңдікте серпімділік күші ауырлық күшін теңгереді: k·x = mg (Гук заңы F = −kx). Тізбектей қосқанда әр серіппеге бірдей күш mg түседі, ұзарулар қосылады: 1/k = 1/k₁ + 1/k₂. Параллель қосқанда ұзару бірдей, күштер қосылады: k = k₁ + k₂ (конспект 06.10).')
        : L('Сымға ілінген жүк: σ = F/S = mg/(πd²/4), ε = σ/E, Δl = εl₀ (σ = Eε – Гук заңы). Нақты ұзару миллиметрдің бөлігі ғана, сондықтан суретте ол үлкейтіліп көрсетілген. Гук заңы тек кіші деформацияларда (пропорционалдық шегіне дейін) орындалады; бұл шек материалға тәуелді.');
      qsa('input[type=range]', body).forEach(function (r) { r.oninput = function () { var k = r.id.slice(2); st[k] = +r.value; qs('#v-' + k, body).textContent = E.fmt(st[k]); }; });
      qsa('[data-c]', body).forEach(function (b) { b.onclick = function () { st.conn = b.dataset.c; ui(); }; });
    }
    qsa('[data-m]', body).forEach(function (b) { b.onclick = function () { st.mode = b.dataset.m; qsa('[data-m]', body).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); ui(); }; });
    ui();
    var cv = qs('#cv', body), c = setupCanvas(cv, 300), last = null;
    window.addEventListener('resize', function onR() { if (!alive(cv)) return window.removeEventListener('resize', onR); c = setupCanvas(cv, 300); });
    function block(ctx, cx, y, col, label) {
      ctx.fillStyle = col.gold; ctx.fillRect(cx - 22, y, 44, 30);
      ctx.fillStyle = '#222'; ctx.font = '12px system-ui'; ctx.textAlign = 'center'; ctx.fillText(label, cx, y + 19); ctx.textAlign = 'left';
    }
    function frame(ts) {
      if (!alive(cv)) return;
      var dt = last ? Math.min(0.05, (ts - last) / 1000) : 0; last = ts;
      var ctx = c.ctx, W = c.w, H = c.h, col = colors();
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = col.line; ctx.fillRect(10, 8, W - 20, 6); // потолок
      if (st.mode === 'springs') {
        var k = kEq(), F = st.m * g, xT = F / k;
        st.x += (xT - st.x) * Math.min(1, dt * 6); // плавно к равновесию
        var sc = (H - 70) / (2 * L0 + 1), cx = W * 0.42, top = 14, x1, x2;
        if (st.conn === 'single') {
          var yb = top + (L0 + st.x) * sc;
          drawSpring(ctx, cx, top, yb, 8, 10, col.accent); block(ctx, cx, yb, col, L('{0} кг', E.fmt(st.m)));
          x1 = st.x;
        } else if (st.conn === 'series') {
          var r1 = st.x * k / st.k1, ym = top + (L0 + r1) * sc, yb2 = ym + (L0 + st.x - r1) * sc;
          drawSpring(ctx, cx, top, ym, 7, 10, col.accent);
          ctx.fillStyle = col.text; ctx.fillRect(cx - 6, ym - 2, 12, 4);
          drawSpring(ctx, cx, ym, yb2, 7, 10, col.ok); block(ctx, cx, yb2, col, L('{0} кг', E.fmt(st.m)));
          x1 = r1; x2 = st.x - r1;
          ctx.fillStyle = col.muted; ctx.font = '12px system-ui'; ctx.fillText('k₁', cx + 16, (top + ym) / 2); ctx.fillText('k₂', cx + 16, (ym + yb2) / 2);
        } else {
          var yb3 = top + (L0 + st.x) * sc;
          drawSpring(ctx, cx - 26, top, yb3, 8, 8, col.accent); drawSpring(ctx, cx + 26, top, yb3, 8, 8, col.ok);
          ctx.fillStyle = col.text; ctx.fillRect(cx - 36, yb3 - 3, 72, 5);
          ctx.strokeStyle = col.text; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx, yb3); ctx.lineTo(cx, yb3 + 8); ctx.stroke();
          block(ctx, cx, yb3 + 8, col, L('{0} кг', E.fmt(st.m)));
          ctx.fillStyle = col.muted; ctx.font = '12px system-ui'; ctx.fillText('k₁', cx - 52, top + 30); ctx.fillText('k₂', cx + 38, top + 30);
          x1 = st.x;
        }
        // шкала бос ұзындығы
        var y0 = top + (st.conn === 'series' ? 2 * L0 : L0) * sc;
        ctx.setLineDash([4, 4]); ctx.strokeStyle = col.muted; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(cx + 50, y0); ctx.lineTo(W - 14, y0); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = col.muted; ctx.font = '11px system-ui'; ctx.fillText(L('бос күй'), W - 64, y0 - 4);
        var o = L('mg = <b>{0}</b> Н · k = <b>{1}</b> Н/м · x = mg/k = <b>{2}</b> см', E.fmt(F), E.fmt(k), E.fmt(xT * 100));
        if (st.conn === 'series') o += ' ' + L('· x₁ = mg/k₁ = <b>{0}</b> см, x₂ = mg/k₂ = <b>{1}</b> см', E.fmt(F / st.k1 * 100), E.fmt(F / st.k2 * 100));
        if (st.conn === 'parallel') o += ' ' + L('· F₁ = k₁x = <b>{0}</b> Н, F₂ = k₂x = <b>{1}</b> Н', E.fmt(st.k1 * xT), E.fmt(st.k2 * xT));
        o += ' ' + L('· Eп = kx²/2 = <b>{0}</b> Дж', E.fmt(k * xT * xT / 2));
        qs('#out', body).innerHTML = o;
      } else {
        var S = Math.PI * st.d * st.d / 4 * 1e-6, Fw = st.mw * g, sg = Fw / S, eps = sg / (st.E * 1e9), dl = eps * st.l0;
        var lpx0 = (H - 110) * st.l0 / 3, MAG = 250; // ұзару ×250 үлкейтіледі
        var dlpx = Math.min(H - 50 - 14 - lpx0, dl * MAG * (lpx0 / st.l0)), clipped = dl * MAG * (lpx0 / st.l0) > dlpx;
        var cx2 = W * 0.4, wpx = Math.max(1.5, st.d * 2.5);
        ctx.strokeStyle = col.muted; ctx.lineWidth = wpx; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(cx2 - 30, 14); ctx.lineTo(cx2 - 30, 14 + lpx0); ctx.stroke(); ctx.setLineDash([]);
        ctx.strokeStyle = col.accent; ctx.beginPath(); ctx.moveTo(cx2, 14); ctx.lineTo(cx2, 14 + lpx0 + dlpx); ctx.stroke();
        block(ctx, cx2, 14 + lpx0 + dlpx, col, L('{0} кг', E.fmt(st.mw)));
        ctx.strokeStyle = col.bad; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(cx2 - 40, 14 + lpx0); ctx.lineTo(cx2 + 60, 14 + lpx0); ctx.stroke();
        ctx.fillStyle = col.muted; ctx.font = '11px system-ui'; ctx.fillText('l₀', cx2 - 48, 14 + lpx0 / 2); ctx.fillText('Δl ×' + MAG + (clipped ? ' ' + L('(сыймады)') : ''), cx2 + 30, 14 + lpx0 + Math.max(12, dlpx / 2));
        qs('#out', body).innerHTML = L('S = πd²/4 = <b>{0}</b> мм² · F = mg = <b>{1}</b> Н · σ = F/S = <b>{2}</b> МПа · ε = σ/E = <b>{3}</b> % · Δl = εl₀ = <b>{4}</b> мм', E.fmt(S * 1e6), E.fmt(Fw), E.fmt(sg / 1e6), E.fmt(eps * 100), E.fmt(dl * 1000)) + (sg > 2e8 ? '<br><span class="small" style="color:var(--bad)">' + L('σ > 200 МПа: көп металдар үшін бұл пропорционалдық шегіне жақын немесе одан жоғары – Гук заңы орындалмауы мүмкін.') + '</span>' : '');
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // ================= Симуляция мира 7: Бернулли құбыры / Торричелли ағыны =================
  function simFluid(body) {
    var st = { mode: 'pipe', v1: 0.6, ratio: 0.5, H: 60, h1: 20 };
    var g = 9.8, BASE = 0.35; // м – кең бөліктегі манометр деңгейі (сурет үшін)
    body.innerHTML = '<div class="seg" role="group" aria-label="' + L('Режим') + '"><button data-m="pipe" aria-pressed="true">' + L('Бернулли құбыры') + '</button><button data-m="jet" aria-pressed="false">' + L('Тесіктен аққан су') + '</button></div>' +
      '<div class="ctrl" id="sliders"></div><canvas id="cv"></canvas><div class="card"><div class="kv" id="out"></div></div><p class="small muted" id="note"></p>';
    function slider(key, label, min, max, step, unit) {
      return '<div><label for="s-' + key + '">' + label + ': <b id="v-' + key + '">' + E.fmt(st[key]) + '</b> ' + unit + '</label><input type="range" id="s-' + key + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + st[key] + '"></div>';
    }
    function ui() {
      var pipe = st.mode === 'pipe';
      qs('#sliders', body).innerHTML = pipe
        ? slider('v1', L('Кең бөліктегі жылдамдық v₁'), 0.2, 1, 0.1, L('м/с')) + slider('ratio', L('Қималар қатынасы S₂/S₁'), 0.4, 1, 0.05, '')
        : slider('H', L('Су деңгейі (стол үстінен) H'), 20, 100, 5, L('см')) + slider('h1', L('Тесіктің биіктігі h₁'), 0, 100, 5, L('см'));
      qs('#note', body).textContent = pipe
        ? L('Су (ρ = 1000 кг/м³, идеал сұйық) горизонталь құбырмен ағады. Үзіліссіздік теңдеуі S₁v₁ = S₂v₂: жіңішке жерде ағыс жылдамырақ (бөлшектерді қараңыз). Бернулли теңдеуі ρv²/2 + p = const (h бірдей): жылдамдық артқан жерде статикалық қысым кемиді – манометрлік түтікте су деңгейі төмен (Δp = ρgΔh).')
        : L('Су деңгейі тұрақты ұсталады. Бернулли теңдеуінен тесіктен ағып шығу жылдамдығы v = √(2gh₂), мұндағы h₂ = H − h₁ – тесіктен су бетіне дейінгі тереңдік. Ағын горизонталь лақтырылған дене сияқты қозғалады: x = 2√(h₁h₂) (задачник УМК 4.3). Ең алыс ағын – тесік H/2 биіктікте болғанда.');
      qsa('input[type=range]', body).forEach(function (r) { r.oninput = function () { var k = r.id.slice(2); st[k] = +r.value; qs('#v-' + k, body).textContent = E.fmt(st[k]); }; });
    }
    qsa('[data-m]', body).forEach(function (b) { b.onclick = function () { st.mode = b.dataset.m; qsa('[data-m]', body).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); ui(); }; });
    ui();
    var cv = qs('#cv', body), c = setupCanvas(cv, 300), last = null, parts = [], drops = [];
    for (var i = 0; i < 70; i++) parts.push({ x: Math.random(), y: Math.random() * 2 - 1 });
    window.addEventListener('resize', function onR() { if (!alive(cv)) return window.removeEventListener('resize', onR); c = setupCanvas(cv, 300); });
    function frame(ts) {
      if (!alive(cv)) return;
      var dt = last ? Math.min(0.05, (ts - last) / 1000) : 0; last = ts;
      var ctx = c.ctx, W = c.w, H = c.h, col = colors();
      ctx.clearRect(0, 0, W, H);
      if (st.mode === 'pipe') {
        var v2 = st.v1 / st.ratio, dp = 1000 * (v2 * v2 - st.v1 * st.v1) / 2, dh = dp / (1000 * g);
        var cy = H - 70, R1 = 34, R2 = R1 * Math.sqrt(st.ratio); // дөңгелек құбыр: радиус ~ √S
        function rad(f) { // f – құбыр бойындағы үлес 0..1
          if (f < 0.35 || f > 0.75) return R1;
          if (f < 0.45) return R1 + (R2 - R1) * (f - 0.35) / 0.1;
          if (f > 0.65) return R2 + (R1 - R2) * (f - 0.65) / 0.1;
          return R2;
        }
        // құбыр қабырғалары
        ctx.fillStyle = 'rgba(80,150,255,0.18)'; ctx.strokeStyle = col.text; ctx.lineWidth = 2;
        ctx.beginPath(); for (var k = 0; k <= 100; k++) { var f = k / 100; ctx.lineTo(10 + f * (W - 20), cy - rad(f)); }
        for (k = 100; k >= 0; k--) { f = k / 100; ctx.lineTo(10 + f * (W - 20), cy + rad(f)); } ctx.closePath(); ctx.fill();
        ctx.beginPath(); for (k = 0; k <= 100; k++) { f = k / 100; ctx.lineTo(10 + f * (W - 20), cy - rad(f)); } ctx.stroke();
        ctx.beginPath(); for (k = 0; k <= 100; k++) { f = k / 100; ctx.lineTo(10 + f * (W - 20), cy + rad(f)); } ctx.stroke();
        // бөлшектер: жылдамдық v(f) = v₁·S₁/S(f)
        var SPX = 0.25; // экран ені/с үлесі 1 м/с үшін
        parts.forEach(function (p) {
          var r0 = rad(p.x), vloc = st.v1 * (R1 * R1) / (r0 * r0);
          p.x += vloc * SPX * dt; if (p.x > 1) { p.x -= 1; p.y = Math.random() * 2 - 1; }
          ctx.fillStyle = col.accent; ctx.beginPath(); ctx.arc(10 + p.x * (W - 20), cy + p.y * (rad(p.x) - 4), 2.5, 0, 7); ctx.fill();
        });
        // манометрлік түтіктер: кең (0,2), жіңішке (0,55), кең (0,88)
        var sc = (cy - R1 - 20) / (BASE + 0.05);
        [[0.2, BASE, 'p₁'], [0.55, BASE - dh, 'p₂'], [0.88, BASE, 'p₁']].forEach(function (m) {
          var x = 10 + m[0] * (W - 20), top = cy - rad(m[0]), lvl = top - Math.max(0, m[1]) * sc;
          ctx.strokeStyle = col.text; ctx.lineWidth = 1.5; ctx.strokeRect(x - 6, 12, 12, top - 12);
          ctx.fillStyle = 'rgba(80,150,255,0.55)'; ctx.fillRect(x - 5, lvl, 10, top - lvl);
          ctx.fillStyle = col.muted; ctx.font = '12px system-ui'; ctx.fillText(m[2], x + 9, lvl + 4);
        });
        var xL = 10 + 0.2 * (W - 20), xN = 10 + 0.55 * (W - 20), yL = cy - R1 - BASE * sc, yN = cy - R2 - (BASE - dh) * sc;
        ctx.setLineDash([4, 4]); ctx.strokeStyle = col.bad; ctx.beginPath(); ctx.moveTo(xL, yL); ctx.lineTo(xN + 30, yL); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = col.bad; ctx.fillText('Δh', xN + 12, (yL + yN) / 2 + 4);
        qs('#out', body).innerHTML = L('v₂ = v₁S₁/S₂ = <b>{0}</b> м/с · p₁ − p₂ = ρ(v₂² − v₁²)/2 = <b>{1}</b> Па · Δh = Δp/(ρg) = <b>{2}</b> см', E.fmt(v2), E.fmt(dp), E.fmt(dh * 100));
      } else {
        var Hm = st.H / 100, h1 = Math.min(st.h1, st.H - 5) / 100, h2 = Hm - h1, v = Math.sqrt(2 * g * h2), xr = 2 * Math.sqrt(h1 * h2);
        var tableY = H - 24, tx = 20, tw = 56, scl = Math.min((H - 50) / 1.05, (W - tx - tw - 24) / 1.02);
        ctx.fillStyle = col.line; ctx.fillRect(0, tableY, W, 4);
        ctx.strokeStyle = col.text; ctx.lineWidth = 2; ctx.strokeRect(tx, tableY - 1.05 * scl, tw, 1.05 * scl);
        ctx.fillStyle = 'rgba(80,150,255,0.35)'; ctx.fillRect(tx + 1, tableY - Hm * scl, tw - 2, Hm * scl);
        var hx = tx + tw, hy = tableY - h1 * scl;
        ctx.fillStyle = col.bad; ctx.fillRect(hx - 2, hy - 3, 4, 6);
        // траектория
        ctx.strokeStyle = 'rgba(80,150,255,0.8)'; ctx.lineWidth = 3; ctx.beginPath();
        var tEnd = Math.sqrt(2 * h1 / g);
        for (var j = 0; j <= 40; j++) { var tt = tEnd * j / 40; ctx.lineTo(hx + v * tt * scl, hy + g * tt * tt / 2 * scl); } ctx.stroke();
        if (Math.random() < 0.6) drops.push({ t: 0 });
        drops = drops.filter(function (d) { d.t += dt * 0.5; return d.t < tEnd; });
        ctx.fillStyle = col.accent; drops.forEach(function (d) { ctx.beginPath(); ctx.arc(hx + v * d.t * scl, hy + g * d.t * d.t / 2 * scl, 2.5, 0, 7); ctx.fill(); });
        ctx.fillStyle = col.muted; ctx.font = '12px system-ui';
        ctx.fillText('h₂', tx + tw + 6, (tableY - Hm * scl + hy) / 2); ctx.fillText('h₁', tx + tw + 6, (hy + tableY) / 2 + 4);
        ctx.fillStyle = col.bad; ctx.fillText(L('x = {0} см', E.fmt(xr * 100)), hx + xr * scl - 30, tableY + 18 > H ? tableY - 6 : tableY + 18);
        qs('#out', body).innerHTML = L('h₂ = H − h₁ = <b>{0}</b> см · v = √(2gh₂) = <b>{1}</b> м/с · t = √(2h₁/g) = <b>{2}</b> с · x = 2√(h₁h₂) = <b>{3}</b> см{4}', E.fmt(h2 * 100), E.fmt(v), E.fmt(tEnd), E.fmt(xr * 100), (st.h1 > st.H - 5 ? ' <span class="small" style="color:var(--bad)">' + L('(тесік су деңгейінен төмен болуы керек: h₁ ≤ H − 5 см алынды)') + '</span>' : ''));
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // ================= Симуляция мира 8: үдемелі вагон / лифт / СТО =================
  function simRelativity(body) {
    var st = { mode: 'wagon', a: 2, la: 2, m: 60, beta: 0.6, th: 0, om: 0, t: 0, x: 0, v: 0, ly: 0, lv: 0 };
    var g = 9.8;
    body.innerHTML = '<div class="seg" role="group" aria-label="' + L('Режим') + '"><button data-m="wagon" aria-pressed="true">' + L('Үдемелі вагон') + '</button><button data-m="lift" aria-pressed="false">' + L('Лифт') + '</button><button data-m="sto" aria-pressed="false">' + L('СТО') + '</button></div>' +
      '<div class="ctrl" id="sliders"></div><canvas id="cv"></canvas><div class="card"><div class="kv" id="out"></div></div><p class="small muted" id="note"></p>';
    function slider(key, label, min, max, step, unit) {
      return '<div><label for="s-' + key + '">' + label + ': <b id="v-' + key + '">' + E.fmt(st[key]) + '</b> ' + unit + '</label><input type="range" id="s-' + key + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + st[key] + '"></div>';
    }
    function ui() {
      var m = st.mode;
      qs('#sliders', body).innerHTML = m === 'wagon' ? slider('a', L('Вагон үдеуі a₀'), -5, 5, 0.5, L('м/с²'))
        : m === 'lift' ? slider('la', L('Лифт үдеуі a (+ жоғары)'), -9.8, 5, 0.2, L('м/с²')) + slider('m', L('Адамның массасы m'), 40, 100, 5, L('кг'))
        : slider('beta', L('Жылдамдық β = v/c'), 0, 0.99, 0.01, '');
      qs('#note', body).textContent = m === 'wagon'
        ? L('Вагонмен байланысқан жүйе инерциалды емес. Онда шарға mg, жіптің керілуі T және инерция күші F_и = −ma₀ (вагон үдеуіне қарсы) әсер етеді. Тепе-теңдікте жіп tg α = a₀/g бұрышқа ауытқиды (Дәріс 7). Вагон тежелсе (a₀ < 0), шар алға ауытқиды.')
        : m === 'lift' ? L('Лифт жүйесінде адамға mg, тірек реакциясы N және инерция күші F_и = −ma әсер етеді. Таразы салмақты көрсетеді: P = N = m(g + a). a > 0 (жоғары үдеу немесе төмен тежелу) – асқын салмақ; a = −g – салмақсыздық.')
        : L('Арнайы салыстырмалылық теориясы (конспект): қозғалыстағы ракетаның ұзындығы l = l₀√(1 − β²) қысқарады, оның сағаты τ = τ₀/√(1 − β²) баяу жүреді, массасы m = m₀/√(1 − β²) артады. β → 1 болғанда γ = 1/√(1 − β²) шексіз өседі – денені жарық жылдамдығына дейін үдету мүмкін емес. Жоғарғы сағат – Жердегі, төменгісі – ракетадағы (Жерден қарағанда).');
      qsa('input[type=range]', body).forEach(function (r) { r.oninput = function () { var k = r.id.slice(2); st[k] = +r.value; qs('#v-' + k, body).textContent = E.fmt(st[k]); }; });
    }
    qsa('[data-m]', body).forEach(function (b) { b.onclick = function () { st.mode = b.dataset.m; qsa('[data-m]', body).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); st.t = 0; ui(); }; });
    ui();
    var cv = qs('#cv', body), c = setupCanvas(cv, 300), last = null;
    window.addEventListener('resize', function onR() { if (!alive(cv)) return window.removeEventListener('resize', onR); c = setupCanvas(cv, 300); });
    function arrow(ctx, x1, y1, x2, y2, color, label) {
      var an = Math.atan2(y2 - y1, x2 - x1);
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x2 - 9 * Math.cos(an - 0.4), y2 - 9 * Math.sin(an - 0.4)); ctx.lineTo(x2 - 9 * Math.cos(an + 0.4), y2 - 9 * Math.sin(an + 0.4)); ctx.fill();
      if (label) { ctx.font = '12px system-ui'; ctx.fillText(label, x2 + (x2 >= x1 ? 4 : -34), y2 - 4); }
    }
    function clock(ctx, cx, cy, R, ang, col, label) {
      ctx.strokeStyle = col.text; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.stroke();
      ctx.strokeStyle = col.bad; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + R * 0.85 * Math.sin(ang), cy - R * 0.85 * Math.cos(ang)); ctx.stroke();
      ctx.fillStyle = col.muted; ctx.font = '11px system-ui'; ctx.fillText(label, cx + R + 6, cy + 4);
    }
    function frame(ts) {
      if (!alive(cv)) return;
      var dt = last ? Math.min(0.05, (ts - last) / 1000) : 0; last = ts;
      var ctx = c.ctx, W = c.w, H = c.h, col = colors();
      ctx.clearRect(0, 0, W, H);
      if (st.mode === 'wagon') {
        // маятник в вагоне: θ'' = −(g cosθ·sinθ... ) – упругое затухающее приближение к равновесию α = atan(a₀/g)
        var eq = Math.atan(st.a / g), Lp = 1;
        var acc = -(Math.sqrt(g * g + st.a * st.a) / Lp) * Math.sin(st.th - eq) - 1.5 * st.om;
        st.om += acc * dt; st.th += st.om * dt;
        var wx = W / 2 - 110, wy = 50, ww = 220, wh = 170;
        ctx.strokeStyle = col.text; ctx.lineWidth = 2; ctx.strokeRect(wx, wy, ww, wh);
        ctx.fillStyle = col.line; ctx.fillRect(0, wy + wh + 14, W, 3);
        [wx + 40, wx + ww - 40].forEach(function (x) { ctx.strokeStyle = col.text; ctx.beginPath(); ctx.arc(x, wy + wh + 7, 7, 0, 7); ctx.stroke(); });
        var px = W / 2, py = wy + 4, Lpx = 110, bx = px - Lpx * Math.sin(st.th), by = py + Lpx * Math.cos(st.th);
        ctx.setLineDash([4, 4]); ctx.strokeStyle = col.muted; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, py + Lpx + 20); ctx.stroke(); ctx.setLineDash([]);
        ctx.strokeStyle = col.text; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(bx, by); ctx.stroke();
        ctx.fillStyle = col.gold; ctx.beginPath(); ctx.arc(bx, by, 11, 0, 7); ctx.fill();
        arrow(ctx, bx, by, bx, by + 45, col.accent, 'mg');
        if (Math.abs(st.a) > 0.01) arrow(ctx, bx, by, bx - st.a * 9, by, col.bad, L('F_и'));
        if (Math.abs(st.a) > 0.01) arrow(ctx, wx + ww / 2 - st.a * 8, wy - 18, wx + ww / 2 + st.a * 8, wy - 18, col.ok, 'a₀');
        qs('#out', body).innerHTML = L('tg α = a₀/g = <b>{0}</b> · α = <b>{1}</b>° {2} · F_и/m = <b>{3}</b> Н/кг', E.fmt(st.a / g, 3), E.fmt(Math.abs(eq) * 180 / Math.PI, 3), (st.a > 0 ? L('(артқа)') : st.a < 0 ? L('(алға)') : ''), E.fmt(Math.abs(st.a)));
      } else if (st.mode === 'lift') {
        var Pw = st.m * (g + st.la);
        st.t += dt;
        var lx = W / 2 - 60, ly = 30, lw = 120, lh = 220;
        ctx.strokeStyle = col.text; ctx.lineWidth = 2; ctx.strokeRect(lx, ly, lw, lh);
        ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, ly); ctx.stroke();
        ctx.fillStyle = col.line; ctx.fillRect(lx + 25, ly + lh - 14, lw - 50, 10); // таразы
        var hx = W / 2, hy = ly + lh - 14, fl = Pw <= 0.5 ? -20 - 6 * Math.sin(st.t * 2) : 0;
        ctx.strokeStyle = col.text; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(hx, hy - 82 + fl, 10, 0, 7); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(hx, hy - 72 + fl); ctx.lineTo(hx, hy - 35 + fl); ctx.lineTo(hx - 12, hy + fl); ctx.moveTo(hx, hy - 35 + fl); ctx.lineTo(hx + 12, hy + fl); ctx.moveTo(hx - 16, hy - 60 + fl); ctx.lineTo(hx + 16, hy - 60 + fl); ctx.stroke();
        if (Math.abs(st.la) > 0.01) arrow(ctx, lx + lw + 25, ly + lh / 2, lx + lw + 25, ly + lh / 2 - st.la * 7, col.ok, 'a');
        if (Math.abs(st.la) > 0.01) arrow(ctx, lx - 25, ly + lh / 2, lx - 25, ly + lh / 2 + st.la * 7, col.bad, L('F_и'));
        ctx.fillStyle = col.text; ctx.font = 'bold 14px system-ui'; ctx.fillText(L('{0} Н', E.fmt(Math.max(0, Pw))), lx + 30, ly + lh + 22);
        qs('#out', body).innerHTML = L('mg = <b>{0}</b> Н · F_и = −ma = <b>{1}</b> Н · таразы: P = m(g + a) = <b>{2}</b> Н{3}', E.fmt(st.m * g), E.fmt(-st.m * st.la), E.fmt(Math.max(0, Pw)), (Pw <= 0.5 ? ' ' + L('– <b>салмақсыздық</b>') : Pw > st.m * g + 0.5 ? ' ' + L('– асқын салмақ') : Pw < st.m * g - 0.5 ? ' ' + L('– салмақ кеміді') : ''));
      } else {
        var b = st.beta, gm = 1 / Math.sqrt(1 - b * b);
        st.t += dt;
        var L0 = Math.min(220, W - 80), Lr = L0 / gm, ry = 50;
        st.x = (st.x + b * 120 * dt) % (W + Lr);
        var rx = st.x - Lr;
        ctx.fillStyle = col.muted; ctx.font = '11px system-ui'; ctx.fillText(L('l₀ (тыныштықта)'), 10, 20);
        ctx.strokeStyle = col.muted; ctx.setLineDash([4, 4]); ctx.strokeRect(10, 26, L0, 18); ctx.setLineDash([]);
        ctx.fillStyle = col.accent; ctx.beginPath(); ctx.moveTo(rx, ry + 10); ctx.lineTo(rx + Lr - 18, ry + 10); ctx.lineTo(rx + Lr, ry + 19); ctx.lineTo(rx + Lr - 18, ry + 28); ctx.lineTo(rx, ry + 28); ctx.closePath(); ctx.fill();
        ctx.fillStyle = col.muted; ctx.fillText('l = l₀√(1 − β²)', 10, ry + 46);
        clock(ctx, 40, 124, 20, st.t * 2 * Math.PI / 4, col, L('Жердегі сағат τ₀'));
        clock(ctx, 40, 176, 20, st.t / gm * 2 * Math.PI / 4, col, L('ракетадағы сағат (Жерден қарағанда)'));
        // γ(β) графигі
        var gx = 20, gy = H - 14, gw = W - 40, gh = 80, gmax = 7.1;
        ctx.strokeStyle = col.line; ctx.lineWidth = 1; ctx.strokeRect(gx, gy - gh, gw, gh);
        ctx.strokeStyle = col.ok; ctx.lineWidth = 2; ctx.beginPath();
        for (var i = 0; i <= 99; i++) { var bb = i / 100, gg = 1 / Math.sqrt(1 - bb * bb); ctx.lineTo(gx + bb * gw, gy - Math.min(gmax, gg) / gmax * gh); } ctx.stroke();
        ctx.fillStyle = col.bad; ctx.beginPath(); ctx.arc(gx + b * gw, gy - Math.min(gmax, gm) / gmax * gh, 5, 0, 7); ctx.fill();
        ctx.fillStyle = col.muted; ctx.fillText('γ = 1/√(1 − β²)', gx + 4, gy - gh + 12); ctx.fillText('β → 1', gx + gw - 34, gy - 4);
        qs('#out', body).innerHTML = L('γ = 1/√(1 − β²) = <b>{0}</b> · l/l₀ = <b>{1}</b> · τ/τ₀ = m/m₀ = <b>{2}</b> · v = <b>{3}</b>·10⁸ м/с', E.fmt(gm, 4), E.fmt(1 / gm, 3), E.fmt(gm, 3), E.fmt(b * 3e8 / 1e8, 3));
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // ================= Общие помощники лабораторных =================
  // Сравнить поля ввода с ожидаемыми значениями: items = [{el, exp, rel, abs}]
  function checkInputs(items) {
    var ok = 0;
    items.forEach(function (it) {
      var good = it.exp !== undefined && E.check(it.el.value, it.exp, it.rel, it.abs);
      it.el.classList.remove('right', 'wrong'); it.el.classList.add(good ? 'right' : 'wrong');
      if (good) ok++;
    });
    return { ok: ok, total: items.length };
  }
  // График «точки + прямая через начало координат», прямую задаёт студент касанием
  function lineGraph(cv, o) {
    var g = setupCanvas(cv, o.height || 280), p = 46;
    function toPx(x, y) { return [p + x / o.xmax * (g.w - p - 14), g.h - 30 - y / o.ymax * (g.h - 44)]; }
    function fromPx(px, py) { return [(px - p) / (g.w - p - 14) * o.xmax, (g.h - 30 - py) / (g.h - 44) * o.ymax]; }
    function draw(showFit) {
      var ctx = g.ctx, col = colors(), pts = o.points();
      ctx.clearRect(0, 0, g.w, g.h);
      ctx.strokeStyle = col.line; ctx.fillStyle = col.muted; ctx.font = '11px system-ui'; ctx.lineWidth = 1;
      for (var i = 0; i <= o.xticks; i++) { var x = o.xmax * i / o.xticks, a = toPx(x, 0), b = toPx(x, o.ymax); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.fillText(E.fmt(x, 2), a[0] - 8, g.h - 14); }
      for (var j = 0; j <= o.yticks; j++) { var y = o.ymax * j / o.yticks, c1 = toPx(0, y), c2 = toPx(o.xmax, y); ctx.beginPath(); ctx.moveTo(c1[0], c1[1]); ctx.lineTo(c2[0], c2[1]); ctx.stroke(); ctx.fillText(E.fmt(y, 2), 2, c1[1] + 4); }
      ctx.fillStyle = col.text; ctx.fillText(o.xLabel, g.w - 40, g.h - 2); ctx.fillText(o.yLabel, 6, 12);
      pts.forEach(function (q) { var pp = toPx(q[0], q[1]); ctx.fillStyle = col.accent; ctx.beginPath(); ctx.arc(pp[0], pp[1], 5, 0, 7); ctx.fill(); });
      function line(s, color, dash) {
        var end = Math.min(o.xmax, o.ymax / s), o0 = toPx(0, 0), e = toPx(end, s * end);
        ctx.setLineDash(dash || []); ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(o0[0], o0[1]); ctx.lineTo(e[0], e[1]); ctx.stroke(); ctx.setLineDash([]);
      }
      var s = o.getSlope();
      if (s) line(s, col.bad);
      if (showFit && pts.length >= 2) line(E.fitOrigin(pts.map(function (q) { return q[0]; }), pts.map(function (q) { return q[1]; })), col.ok, [6, 5]);
      if (o.onDraw) o.onDraw(s, pts);
    }
    var dragging = false;
    function pointer(e) { var r = cv.getBoundingClientRect(), d = fromPx(e.clientX - r.left, e.clientY - r.top); if (d[0] > o.xmax * 0.04 && d[1] > 0) { o.setSlope(d[1] / d[0]); draw(); } }
    cv.addEventListener('pointerdown', function (e) { dragging = true; cv.setPointerCapture(e.pointerId); pointer(e); });
    cv.addEventListener('pointermove', function (e) { if (dragging) pointer(e); });
    cv.addEventListener('pointerup', function () { dragging = false; });
    return { draw: draw };
  }
  function bindInputs(ids, store) {
    ids.forEach(function (id) {
      var el = qs('#' + id); if (!el) return;
      el.value = store[id] || '';
      el.addEventListener('input', function () { store[id] = el.value; save(); });
    });
  }
  function labHeader(LB) {
    return '<h1>' + esc(LB.title) + '</h1><p class="small muted">' + L('Емтихан сұрағы №{0} · {1}', LB.examQuestion, esc(LB.source)) + '</p>' +
      '<details><summary>' + L('Мақсаты және қысқаша теория') + '</summary><p>' + L('<b>Мақсаты:</b> {0}', esc(LB.goal)) + '</p><p>' + esc(LB.theory) + '</p>' +
      LB.formulas.map(function (f) { return '<div class="formula">' + fx(f) + '</div>'; }).join('') + '</details>';
  }
  function labControl(LB) {
    return '<section class="card"><h2 style="margin-top:0">' + L('Бақылау сұрақтары') + '</h2>' + LB.control.map(function (c, i) {
      return '<details><summary>' + (i + 1) + '. ' + esc(c.q) + ' ' + badge(c.status) + '</summary><p>' + esc(c.a) + '</p></details>';
    }).join('') + '</section>';
  }
  function fb(id, ok, msg) { qs('#' + id).innerHTML = '<div class="feedback ' + (ok ? 'ok' : 'bad') + '">' + msg + '</div>'; }

  // ================= Лабораторная: машина Атвуда =================
  function screenLabAtwood() {
    var LB = lab('atwood'), A = E.LABS.atwood;
    var st = S.labs.atwood || (S.labs.atwood = { times: {}, inputs: {}, slopes: {}, finished: false });
    var selM = st.selM !== undefined ? st.selM : 0, selP = st.selP !== undefined ? st.selP : 0, graphM = 0;
    var rng = E.makeRng(), running = false;
    function key(mi, pi) { return mi + '-' + pi; }
    function times(mi, pi) { return st.times[key(mi, pi)] || []; }
    function allRows() {
      var out = [];
      A.masses.forEach(function (m, mi) { A.pairs.forEach(function (pr, pi) { var t = times(mi, pi); if (t.length >= A.runs) out.push(A.row(m, pr[0], pr[1], t)); }); });
      return out;
    }
    function rowFor(mi, pi) { var t = times(mi, pi); return t.length >= A.runs ? A.row(A.masses[mi], A.pairs[pi][0], A.pairs[pi][1], t) : null; }
    function full() { return allRows().length === 9; }
    function gram(x) { return E.fmt(x * 1000, 3); }

    var h = topbar(L('Зертхана №{0}', LB.n), '#/labs') + labHeader(LB);
    h += '<section class="card"><h2 style="margin-top:0">' + L('1. Өлшеу') + '</h2><p class="small muted">' + L('Сақинаның массасын m және (S, L) жұбын таңдап, «Жіберу» басыңыз. Уақыт өлшеуіш жүктің L бөлікті (сақина алынғаннан кейін) жүру уақытын көрсетеді. Әр жағдайды 3 рет қайталаңыз (барлығы 9 жағдай).') + '</p>' +
      '<p class="small"><b>' + L('Сақина m:') + '</b></p><div class="seg" id="ms">' + A.masses.map(function (m, i) { return '<button data-i="' + i + '" aria-pressed="' + (i === selM) + '">' + L('{0} г', gram(m)) + '</button>'; }).join('') + '</div>' +
      '<p class="small"><b>' + L('S және L, мм:') + '</b></p><div class="seg" id="ps">' + A.pairs.map(function (p, i) { return '<button data-i="' + i + '" aria-pressed="' + (i === selP) + '">S = ' + p[0] * 1000 + ' · L = ' + p[1] * 1000 + '</button>'; }).join('') + '</div>' +
      '<canvas id="acv" style="margin-top:10px"></canvas><div class="row" style="margin-top:10px"><span class="display" id="disp">' + L('t = {0} с', E.fixed(0, 3)) + '</span><button class="btn primary" id="run">' + L('Жіберу ▶') + '</button><span class="small muted" id="cnt"></span></div></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('2. Өлшеу кестесі') + '</h2><p class="small muted">' + L('⟨t⟩ = (t₁+t₂+t₃)/3; v = L/⟨t⟩; Y = v²; a = v²/(2S). S пен L метрмен.') + '</p>' +
      '<div class="tblwrap"><table><thead><tr><th>' + L('m, г') + '</th><th>' + L('S, м') + '</th><th>' + L('L, м') + '</th><th>t₁</th><th>t₂</th><th>t₃</th><th>' + L('⟨t⟩, с') + '</th><th>' + L('v, м/с') + '</th><th>' + L('Y = v², м²/с²') + '</th><th>' + L('a, м/с²') + '</th></tr></thead><tbody id="tb"></tbody></table></div>' +
      '<div class="row"><button class="btn primary" id="chkT">' + L('Кестені тексеру') + '</button></div><div id="fbT"></div></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('3. График Y = v² (S)') + '</h2><p class="small muted">' + L('Әр сақина үшін үш нүкте координата басынан өтетін түзуде жатуы керек – бұл қозғалыстың бірқалыпты үдемелі екенін дәлелдейді. Түзу жүргізіңіз (графикті басыңыз): көлбеу tg α = 2a, сондықтан a = tg α / 2.') + '</p>' +
      '<div class="seg" id="gms">' + A.masses.map(function (m, i) { return '<button data-i="' + i + '" aria-pressed="' + (i === 0) + '">' + L('m = {0} г', gram(m)) + '</button>'; }).join('') + '</div>' +
      '<canvas id="gcv" style="margin-top:8px"></canvas><p id="slopeTxt" class="small"></p>' +
      '<div class="ans"><label for="aG">' + L('a<sub>граф</sub> =') + '</label><input type="text" inputmode="decimal" id="aG"><span class="muted">' + L('м/с²') + '</span></div>' +
      '<div class="row"><button class="btn primary" id="chkG">' + L('Графикті тексеру') + '</button></div><div id="fbG"></div></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('4. Үдеу, масса M және қателіктер') + '</h2><p class="small muted">' + L('Әр сақина үшін: ⟨a⟩ – үш a мәнінің орташасы, Δa – ауытқулардың орташасы. M = (m/2)(g/⟨a⟩ − 1), g = 9,8 м/с², M-ді граммен жазыңыз.') + '</p>' +
      '<div class="tblwrap"><table style="min-width:520px"><thead><tr><th>' + L('m, г') + '</th><th>' + L('⟨a⟩, м/с²') + '</th><th>' + L('Δa, м/с²') + '</th><th>' + L('M, г') + '</th><th>g = ⟨a⟩(2⟨M⟩+m)/m</th></tr></thead><tbody>' +
      A.masses.map(function (m, i) { return '<tr><td><b>' + gram(m) + '</b></td><td><input id="aM' + i + '" inputmode="decimal"></td><td><input id="dA' + i + '" inputmode="decimal"></td><td><input id="Mi' + i + '" inputmode="decimal"></td><td><input id="gi' + i + '" inputmode="decimal"></td></tr>'; }).join('') +
      '</tbody></table></div>' +
      '<div class="ans"><label for="MM">⟨M⟩ =</label><input type="text" inputmode="decimal" id="MM"><span class="muted">' + L('г') + '</span></div>' +
      '<div class="ans"><label for="dM">ΔM =</label><input type="text" inputmode="decimal" id="dM"><span class="muted">' + L('г') + '</span></div>' +
      '<div class="ans"><label for="eM">ε =</label><input type="text" inputmode="decimal" id="eM"><span class="muted">%</span></div>' +
      '<p><b>' + L('Нәтижені жазыңыз:') + '</b></p><div class="result">M = ( <input type="text" inputmode="decimal" id="r1" aria-label="' + L('орташа масса') + '"> ± <input type="text" inputmode="decimal" id="r2" aria-label="' + L('абсолютті қателік') + '"> ) ' + L('г') + '</div>' +
      '<div class="row" style="margin-top:8px"><button class="btn primary" id="chkE">' + L('Тексеру') + '</button></div><div id="fbE"></div></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('5. Қорытынды') + '</h2><div id="concl" class="muted">' + L('Алдымен кесте мен есептеулерді толтырыңыз.') + '</div></section>';
    h += labControl(LB);
    h += '<div class="row"><button class="btn" id="auto">' + L('Автотолтыру (тексеруге)') + '</button><button class="btn ghost" id="reset">' + L('Жұмысты басынан бастау') + '</button></div>' +
      '<p class="small muted">' + L('«Автотолтыру» барлық 27 өлшеуді жасап, дұрыс есептеулерді қояды.') + '</p>';
    app.innerHTML = h;

    // --- таблица ---
    var F = ['tm', 'v', 'Y', 'a'];
    function drawTable() {
      var rows = '';
      A.masses.forEach(function (m, mi) {
        A.pairs.forEach(function (pr, pi) {
          var k = key(mi, pi), t = times(mi, pi), inp = st.inputs[k] || {};
          rows += '<tr class="' + (mi === selM && pi === selP ? 'sel' : '') + '"><td><b>' + gram(m) + '</b></td><td>' + E.fmt(pr[0]) + '</td><td>' + E.fmt(pr[1]) + '</td>' +
            [0, 1, 2].map(function (i) { return '<td class="meas">' + (t[i] !== undefined ? E.fixed(t[i], 3) : '—') + '</td>'; }).join('') +
            F.map(function (f) { return '<td><input data-k="' + k + '" data-f="' + f + '" inputmode="decimal" value="' + esc(inp[f] || '') + '"' + (t.length < A.runs ? ' disabled' : '') + ' aria-label="' + f + '"></td>'; }).join('') + '</tr>';
        });
      });
      qs('#tb').innerHTML = rows;
      qsa('#tb input').forEach(function (el) { el.oninput = function () { (st.inputs[el.dataset.k] = st.inputs[el.dataset.k] || {})[el.dataset.f] = el.value; save(); }; });
      var done = allRows().length;
      qs('#cnt').textContent = L('Дайын: {0} / 9 жағдай · осы жағдай: {1} / 3', done, times(selM, selP).length);
    }
    qs('#chkT').onclick = function () {
      var items = [];
      qsa('#tb input').forEach(function (el) {
        var p = el.dataset.k.split('-'), r = rowFor(+p[0], +p[1]); if (!r) return;
        var f = el.dataset.f;
        items.push({ el: el, exp: { tm: r.tMean, v: r.v, Y: r.Y, a: r.a }[f], rel: { tm: 0.003, v: 0.006, Y: 0.012, a: 0.015 }[f] });
      });
      if (!items.length) return fb('fbT', false, L('Алдымен өлшеулерді жасаңыз.'));
      var res = checkInputs(items), good = res.ok === res.total && full();
      fb('fbT', good, L('Дұрыс: {0} / {1}{2}', res.ok, res.total, (full() ? '' : ' ' + L('(барлық 9 жағдайды өлшеңіз)'))));
      if (good && !st.tableOk) { st.tableOk = true; save(); addXP(20); }
      graph.draw(); conclusion();
    };

    // --- установка ---
    var ac = qs('#acv'), acc = setupCanvas(ac, 300);
    function drawRig(shift, mi, pi, ringOn) {
      var ctx = acc.ctx, W = acc.w, H = acc.h, col = colors();
      ctx.clearRect(0, 0, W, H);
      var px = W / 2, py = 34, r = 22, top = py + 40, scale = (H - top - 40) / 0.5; // 0,5 м по высоте
      var S = A.pairs[pi][0], Lp = A.pairs[pi][1];
      // стойка с линейкой
      ctx.fillStyle = col.muted; ctx.fillRect(px - 3, 8, 6, py - 8); ctx.fillRect(px + 60, 20, 8, H - 30); ctx.fillRect(px + 20, H - 14, 100, 8);
      ctx.strokeStyle = col.text; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.stroke();
      // отметки: старт, кольцеуловитель (после S), датчик (после S+L)
      var yStart = top, yRing = top + S * scale, yEnd = top + (S + Lp) * scale;
      ctx.strokeStyle = col.bad; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
      [yStart, yRing, yEnd].forEach(function (y) { ctx.beginPath(); ctx.moveTo(px + r - 30, y); ctx.lineTo(px + 66, y); ctx.stroke(); });
      ctx.setLineDash([]);
      ctx.fillStyle = col.text; ctx.font = '11px system-ui';
      ctx.fillText('S', px + 72, (yStart + yRing) / 2 + 4); ctx.fillText('L', px + 72, (yRing + yEnd) / 2 + 4);
      ctx.fillStyle = col.accent; ctx.fillRect(px + r - 22, yRing - 2, 44, 4); // сақина ұстағыш
      var yR = top + shift * scale, yLft = top + 0.5 * scale - shift * scale - 40;
      ctx.strokeStyle = col.muted; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(px + r, py); ctx.lineTo(px + r, yR - 30); ctx.moveTo(px - r, py); ctx.lineTo(px - r, yLft); ctx.stroke();
      ctx.fillStyle = col.text; ctx.fillRect(px + r - 12, yR - 30, 24, 30); ctx.fillRect(px - r - 12, yLft, 24, 30);
      ctx.fillText('M', px - r - 30, yLft + 18); ctx.fillText('M', px + r + 14, yR - 12);
      if (ringOn) { ctx.fillStyle = col.gold; ctx.fillRect(px + r - 16, yR - 36, 32, 6); ctx.fillStyle = col.text; ctx.fillText('m', px + r - 32, yR - 30); }
      else { ctx.fillStyle = col.gold; ctx.fillRect(px + r - 16, yRing - 8, 32, 6); }
    }
    drawRig(0, selM, selP, true);
    function setDisp(t) { qs('#disp').textContent = L('t = {0} с', E.fixed(t, 3)); }
    qsa('#ms button').forEach(function (b) { b.onclick = function () { if (running) return; selM = +b.dataset.i; st.selM = selM; save(); qsa('#ms button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); drawRig(0, selM, selP, true); drawTable(); setDisp(0); }; });
    qsa('#ps button').forEach(function (b) { b.onclick = function () { if (running) return; selP = +b.dataset.i; st.selP = selP; save(); qsa('#ps button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); drawRig(0, selM, selP, true); drawTable(); setDisp(0); }; });
    qs('#run').onclick = function () {
      if (running) return;
      if (times(selM, selP).length >= A.runs) { toast(L('Бұл жағдай үшін 3 өлшеу жасалды — басқасын таңдаңыз')); return; }
      var m = A.masses[selM], S = A.pairs[selP][0], Lp = A.pairs[selP][1];
      var tMeas = A.measure(m, S, Lp, rng), a = A.accel(m), t1 = Math.sqrt(2 * S / a), v = Math.sqrt(2 * a * S);
      var vShown = Lp / tMeas; // скорость на участке L — согласована с измеренным временем
      running = true; var btn = this; btn.disabled = true;
      var start = null, speed = 1;
      function step(ts) {
        if (!alive(ac)) return;
        if (!start) start = ts;
        var tt = (ts - start) / 1000 * speed, shift, ring = true, shownT = 0;
        if (tt < t1) { shift = a * tt * tt / 2; }
        else { ring = false; var t2 = tt - t1; shownT = Math.min(tMeas, t2); shift = S + vShown * shownT; }
        drawRig(Math.min(shift, S + Lp), selM, selP, ring); setDisp(shownT);
        if (tt < t1 + tMeas) return requestAnimationFrame(step);
        setDisp(tMeas);
        (st.times[key(selM, selP)] = st.times[key(selM, selP)] || []).push(tMeas); save();
        running = false; btn.disabled = false; drawTable(); graph.draw();
        if (full() && times(selM, selP).length === A.runs) toast(L('Барлық өлшеулер жасалды!'));
      }
      requestAnimationFrame(step);
      void v;
    };

    // --- график ---
    var graph = lineGraph(qs('#gcv'), {
      xmax: 0.35, ymax: 0.6, xticks: 7, yticks: 6, xLabel: L('S, м'), yLabel: L('v², м²/с²'),
      points: function () { return allRows().filter(function (r) { return r.m === A.masses[graphM]; }).map(function (r) { return [r.S, r.Y]; }); },
      getSlope: function () { return st.slopes[graphM]; },
      setSlope: function (s) { st.slopes[graphM] = s; save(); },
      onDraw: function (s, pts) {
        qs('#slopeTxt').innerHTML = s ? L('Сіздің түзуіңіз: tg α = {0} м/с² → a = tg α / 2 = <b>{1}</b> м/с²', E.fmt(s, 3), E.fmt(s / 2, 3))
          : (pts.length < 2 ? L('Осы сақина үшін кемінде 2 жағдайды өлшеңіз.') : L('Түзу жүргізу үшін графикті басыңыз.'));
      }
    });
    qsa('#gms button').forEach(function (b) {
      b.onclick = function () { graphM = +b.dataset.i; qsa('#gms button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); qs('#aG').value = (st.inputs['aG' + graphM] || ''); qs('#fbG').innerHTML = ''; graph.draw(); };
    });
    qs('#aG').value = st.inputs['aG0'] || '';
    qs('#aG').addEventListener('input', function () { st.inputs['aG' + graphM] = qs('#aG').value; save(); });
    qs('#chkG').onclick = function () {
      var pts = allRows().filter(function (r) { return r.m === A.masses[graphM]; });
      if (pts.length < 3) return fb('fbG', false, L('Осы сақина үшін барлық 3 жағдайды өлшеңіз.'));
      var sFit = E.fitOrigin(pts.map(function (r) { return r.S; }), pts.map(function (r) { return r.Y; }));
      var s = st.slopes[graphM], lineOk = s && Math.abs(s - sFit) / sFit < 0.04;
      var aOk = checkInputs([{ el: qs('#aG'), exp: (s || sFit) / 2, rel: 0.02 }]).ok === 1;
      graph.draw(true);
      fb('fbG', lineOk && aOk, L('{0} Ең кіші квадраттар әдісі бойынша a = {1} м/с².{2}', (lineOk ? L('Түзу нүктелерге жақсы сәйкес келеді – қозғалыс бірқалыпты үдемелі.') : L('Түзуді нүктелерге жақынырақ жүргізіңіз (жасыл үзік сызық – ең жақсы түзу).')), E.fmt(sFit / 2, 3), (aOk ? '' : ' ' + L('a<sub>граф</sub> = tg α / 2 – өз түзуіңіз бойынша.'))));
      if (lineOk && aOk) { st['graphOk' + graphM] = true; save(); if ([0, 1, 2].every(function (i) { return st['graphOk' + i]; }) && !st.graphXP) { st.graphXP = true; save(); addXP(20); } }
    };

    // --- итоги ---
    var ids = ['MM', 'dM', 'eM', 'r1', 'r2'];
    A.masses.forEach(function (_, i) { ids.push('aM' + i, 'dA' + i, 'Mi' + i, 'gi' + i); });
    bindInputs(ids, st.inputs);
    function summary() { return full() ? A.summary(allRows()) : null; }
    qs('#chkE').onclick = function () {
      var sm = summary();
      if (!sm) return fb('fbE', false, L('Алдымен барлық 9 жағдайды өлшеңіз.'));
      var items = [];
      sm.per.forEach(function (p, i) {
        items.push({ el: qs('#aM' + i), exp: p.aMean, rel: 0.01 }, { el: qs('#dA' + i), exp: p.da, rel: 0.15, abs: 0.003 },
          { el: qs('#Mi' + i), exp: p.M * 1000, rel: 0.02 }, { el: qs('#gi' + i), exp: p.g, rel: 0.015 });
      });
      items.push({ el: qs('#MM'), exp: sm.MMean * 1000, rel: 0.015 }, { el: qs('#dM'), exp: sm.dM * 1000, rel: 0.15, abs: 0.15 },
        { el: qs('#eM'), exp: sm.epsM, rel: 0.15, abs: 0.3 }, { el: qs('#r1'), exp: sm.MMean * 1000, rel: 0.015 }, { el: qs('#r2'), exp: sm.dM * 1000, rel: 0.15, abs: 0.15 });
      var res = checkInputs(items), all = res.ok === res.total;
      fb('fbE', all, all ? L('Барлығы дұрыс!') : L('Дұрыс: {0} / {1}. Есіңізде болсын: M граммен, Δ – ауытқулардың орташасы.', res.ok, res.total));
      if (all && !st.errOk) { st.errOk = true; st.finished = true; save(); addXP(30); }
      conclusion();
    };
    function conclusion() {
      var sm = summary(); if (!sm) return;
      qs('#concl').classList.remove('muted');
      qs('#concl').innerHTML = '<p>' + L('Үлгі қорытынды: «Үш түрлі сақина үшін v²(S) тәуелділігі координата басынан өтетін түзу болды, демек жүктер бірқалыпты үдемелі қозғалады. Үдеулер: {0}. Сақинаның массасы азайғанда үдеу кемиді, бұл a = g·m/(2M + m) формуласына сәйкес. Жүктің белгісіз массасы M = ({1} ± {2}) г, ε ≈ {3} %.»', sm.per.map(function (p) { return L('m = {0} г кезінде ⟨a⟩ = {1} м/с²', gram(p.m), E.fmt(p.aMean, 3)); }).join('; '), E.fmt(sm.MMean * 1000, 3), E.fmt(sm.dM * 1000, 2), E.fmt(sm.epsM, 2)) + '</p>' +
        '<p class="small muted">' + L('Ескерту: g = ⟨a⟩(2⟨M⟩+m)/m есебі M-ді g = 9,8 арқылы тапқандықтан шамамен 9,8 береді (тетрадьтағы 3-тапсырма бойынша). Мұғаліммен нақтылаңыз.') + '</p>';
    }

    qs('#auto').onclick = function () {
      A.masses.forEach(function (m, mi) { A.pairs.forEach(function (pr, pi) { var t = st.times[key(mi, pi)] = st.times[key(mi, pi)] || []; while (t.length < A.runs) t.push(A.measure(m, pr[0], pr[1], rng)); }); });
      A.masses.forEach(function (m, mi) { A.pairs.forEach(function (pr, pi) { var r = rowFor(mi, pi); st.inputs[key(mi, pi)] = { tm: E.fixed(r.tMean, 3), v: E.fixed(r.v, 4), Y: E.fixed(r.Y, 4), a: E.fixed(r.a, 4) }; }); });
      var sm = summary();
      sm.per.forEach(function (p, i) {
        st.slopes[i] = p.aGraph * 2; st.inputs['aG' + i] = E.fixed(p.aGraph, 4);
        st.inputs['aM' + i] = E.fixed(p.aMean, 4); st.inputs['dA' + i] = E.fixed(p.da, 4); st.inputs['Mi' + i] = E.fixed(p.M * 1000, 2); st.inputs['gi' + i] = E.fixed(p.g, 3);
      });
      st.inputs.MM = E.fixed(sm.MMean * 1000, 2); st.inputs.dM = E.fixed(sm.dM * 1000, 2); st.inputs.eM = E.fixed(sm.epsM, 2);
      st.inputs.r1 = E.fixed(sm.MMean * 1000, 1); st.inputs.r2 = E.fixed(sm.dM * 1000, 1);
      save(); screenLabAtwood();
      setTimeout(function () { qs('#chkT').click(); qs('#chkG').click(); qs('#chkE').click(); }, 0);
    };
    qs('#reset').onclick = function () {
      if (!confirm(L('Барлық өлшеулер мен енгізілген мәндер өшіріледі. Жалғастырамыз ба?'))) return;
      S.labs.atwood = { times: {}, inputs: {}, slopes: {}, finished: false }; save(); screenLabAtwood();
    };
    drawTable(); graph.draw(); conclusion();
  }

  // ================= Помощник: рисунок наклонной плоскости с двумя датчиками =================
  // o: {ang – угол на рисунке (°), pos – положение тела (доля длины от верха), s0, s1 – датчики, label, loads – число грузов на арбе}
  function drawIncline(c, o) {
    var ctx = c.ctx, W = c.w, H = c.h, col = colors(), ar = o.ang * Math.PI / 180;
    ctx.clearRect(0, 0, W, H);
    var x0 = 16, y0 = H - 26, len = Math.min(W - 40, (H - 90) / Math.sin(ar));
    var cs = Math.cos(ar), sn = Math.sin(ar), x1 = x0 + len * cs, y1 = y0 - len * sn;
    ctx.fillStyle = col.line; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x1, y0); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = col.text; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    function P(f) { return [x1 - f * len * cs, y1 + f * len * sn]; }
    // датчики
    [o.s0, o.s1].forEach(function (f) { var p = P(f); ctx.fillStyle = col.bad; ctx.beginPath(); ctx.arc(p[0] - 10 * sn, p[1] - 10 * cs, 5, 0, 7); ctx.fill(); });
    var pa = P(o.s0), pb = P(o.s1);
    ctx.strokeStyle = col.bad; ctx.lineWidth = 1; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(pa[0] + 14 * sn, pa[1] + 14 * cs); ctx.lineTo(pb[0] + 14 * sn, pb[1] + 14 * cs); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = col.bad; ctx.font = '12px system-ui'; ctx.fillText('S', (pa[0] + pb[0]) / 2 + 18 * sn, (pa[1] + pb[1]) / 2 + 22 * cs);
    // тело
    var p = P(o.pos);
    ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(-ar);
    if (o.ballR) {
      // шар со «спицей», чтобы было видно вращение
      ctx.fillStyle = col.accent; ctx.beginPath(); ctx.arc(0, -o.ballR, o.ballR, 0, 7); ctx.fill();
      ctx.strokeStyle = col.surface || '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, -o.ballR); ctx.lineTo(o.ballR * Math.cos(-(o.rot || 0)), -o.ballR + o.ballR * Math.sin(-(o.rot || 0))); ctx.stroke();
    }
    else if (o.loads === undefined) { ctx.fillStyle = col.accent; ctx.fillRect(-20, -22, 40, 22); }
    else {
      ctx.fillStyle = col.accent; ctx.fillRect(-22, -12, 44, 12);
      for (var i = 0; i < o.loads; i++) { ctx.fillStyle = col.gold; ctx.fillRect(-12, -20 - i * 8, 24, 7); }
    }
    ctx.restore();
    ctx.fillStyle = col.muted; ctx.font = '12px system-ui'; ctx.fillText(o.label, x0 + 30, y0 + 18);
  }

  // Анимация пуска: тело проходит S за измеренное время tMeas (s ∝ t²), табло показывает время
  function runIncline(cv, draw, tMeas, setDisp, done) {
    var start = null;
    function step(ts) {
      if (!alive(cv)) return;
      if (!start) start = ts;
      var tt = Math.min(tMeas, (ts - start) / 1000);
      draw(Math.pow(tt / tMeas, 2)); setDisp(tt);
      if (tt < tMeas) return requestAnimationFrame(step);
      done();
    }
    requestAnimationFrame(step);
  }

  // ================= Лабораторная №4: үйкеліспен сырғанау =================
  function screenLabFriction() {
    var LB = lab('friction'), F = E.LABS.friction;
    var st = S.labs.friction || (S.labs.friction = { times: {}, inputs: {}, finished: false });
    var sel = st.sel || 0, rng = E.makeRng(), running = false;
    function times(i) { return st.times[i] || []; }
    function rowFor(i) { var t = times(i); return t.length >= F.runs ? F.row(F.heights[i], t) : null; }
    function allRows() { return F.heights.map(function (_, i) { return rowFor(i); }).filter(Boolean); }
    function full() { return allRows().length === F.heights.length; }
    var cm = function (x) { return E.fmt(x * 100, 3); };

    var h = topbar(L('Зертхана №{0}', LB.n), '#/labs') + labHeader(LB);
    h += '<section class="card"><h2 style="margin-top:0">' + L('1. Өлшеу') + '</h2><p class="small muted">' + L('Жазықтықтың биіктігін H таңдап, «Жіберу» басыңыз: дене бірінші датчиктен тыныштықтан қозғалады, уақыт өлшеуіш S = 34 см аралықты жүру уақытын көрсетеді. Әр биіктік үшін 5 рет қайталаңыз. L = 1 м.') + '</p>' +
      '<p class="small"><b>' + L('Биіктік H:') + '</b></p><div class="seg" id="hs">' + F.heights.map(function (H, i) { return '<button data-i="' + i + '" aria-pressed="' + (i === sel) + '">' + L('{0} см', cm(H)) + '</button>'; }).join('') + '</div>' +
      '<canvas id="icv" style="margin-top:10px"></canvas><div class="row" style="margin-top:10px"><span class="display" id="disp">' + L('t = {0} с', E.fixed(0, 3)) + '</span><button class="btn primary" id="run">' + L('Жіберу ▶') + '</button><span class="small muted" id="cnt"></span></div></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('2. Өлшеу кестесі') + '</h2><p class="small muted">' + L('⟨t⟩ – 5 өлшеудің орташасы; sin α = H/L, cos α = √(1 − (H/L)²), tg α = sin α / cos α; a = 2S/⟨t⟩²; μ = tg α − a/(g cos α), g = 9,8 м/с².') + '</p>' +
      '<div class="tblwrap"><table><thead><tr><th>' + L('H, м') + '</th><th>t₁</th><th>t₂</th><th>t₃</th><th>t₄</th><th>t₅</th><th>' + L('⟨t⟩, с') + '</th><th>' + L('⟨t⟩², с²') + '</th><th>tg α</th><th>cos α</th><th>' + L('a, м/с²') + '</th><th>μ</th></tr></thead><tbody id="tb"></tbody></table></div>' +
      '<div class="row"><button class="btn primary" id="chkT">' + L('Кестені тексеру') + '</button></div><div id="fbT"></div></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('3. Орташа мән және қателіктер') + '</h2><p class="small muted">' + L('⟨μ⟩ – төрт μ мәнінің орташасы; Δμ = |⟨μ⟩ − μᵢ| ауытқуларының орташасы; ε = Δμ/⟨μ⟩·100 %.') + '</p>' +
      '<div class="ans"><label for="mM">⟨μ⟩ =</label><input type="text" inputmode="decimal" id="mM"></div>' +
      '<div class="ans"><label for="dM">Δμ =</label><input type="text" inputmode="decimal" id="dM"></div>' +
      '<div class="ans"><label for="eM">ε =</label><input type="text" inputmode="decimal" id="eM"><span class="muted">%</span></div>' +
      '<p><b>' + L('Нәтижені жазыңыз:') + '</b></p><div class="result">μ = <input type="text" inputmode="decimal" id="r1" aria-label="' + L('орташа мән') + '"> ± <input type="text" inputmode="decimal" id="r2" aria-label="' + L('абсолютті қателік') + '"></div>' +
      '<div class="row" style="margin-top:8px"><button class="btn primary" id="chkE">' + L('Тексеру') + '</button></div><div id="fbE"></div></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('4. Қорытынды') + '</h2><div id="concl" class="muted">' + L('Алдымен кесте мен есептеулерді толтырыңыз.') + '</div></section>';
    h += labControl(LB);
    h += '<div class="row"><button class="btn" id="auto">' + L('Автотолтыру (тексеруге)') + '</button><button class="btn ghost" id="reset">' + L('Жұмысты басынан бастау') + '</button></div>' +
      '<p class="small muted">' + L('«Автотолтыру» барлық 20 өлшеуді жасап, дұрыс есептеулерді қояды.') + '</p>';
    app.innerHTML = h;

    var COLS = ['tm', 't2', 'tg', 'cos', 'a', 'mu'];
    function drawTable() {
      qs('#tb').innerHTML = F.heights.map(function (H, i) {
        var t = times(i), inp = st.inputs['row' + i] || {};
        return '<tr class="' + (i === sel ? 'sel' : '') + '"><td><b>' + E.fmt(H) + '</b></td>' +
          [0, 1, 2, 3, 4].map(function (k) { return '<td class="meas">' + (t[k] !== undefined ? E.fixed(t[k], 3) : '—') + '</td>'; }).join('') +
          COLS.map(function (f) { return '<td><input data-i="' + i + '" data-f="' + f + '" inputmode="decimal" value="' + esc(inp[f] || '') + '"' + (t.length < F.runs ? ' disabled' : '') + ' aria-label="' + f + '"></td>'; }).join('') + '</tr>';
      }).join('');
      qsa('#tb input').forEach(function (el) { el.oninput = function () { var k = 'row' + el.dataset.i; (st.inputs[k] = st.inputs[k] || {})[el.dataset.f] = el.value; save(); }; });
      qs('#cnt').textContent = L('Дайын: {0} / 4 биіктік · осы биіктік: {1} / 5', allRows().length, times(sel).length);
    }
    qs('#chkT').onclick = function () {
      var items = [];
      qsa('#tb input').forEach(function (el) {
        var r = rowFor(+el.dataset.i); if (!r) return;
        var f = el.dataset.f;
        items.push({ el: el, exp: { tm: r.tMean, t2: r.t2, tg: r.tg, cos: r.cos, a: r.a, mu: r.mu }[f], rel: { tm: 0.003, t2: 0.006, tg: 0.01, cos: 0.005, a: 0.012, mu: 0.03 }[f], abs: f === 'mu' ? 0.004 : undefined });
      });
      if (!items.length) return fb('fbT', false, L('Алдымен өлшеулерді жасаңыз.'));
      var res = checkInputs(items), good = res.ok === res.total && full();
      fb('fbT', good, L('Дұрыс: {0} / {1}{2}', res.ok, res.total, (full() ? '' : ' ' + L('(барлық 4 биіктікті өлшеңіз)'))));
      if (good && !st.tableOk) { st.tableOk = true; save(); addXP(20); }
      conclusion();
    };

    // --- установка ---
    var cv = qs('#icv'), c = setupCanvas(cv, 240);
    function pic(pos) { var H = F.heights[sel], al = Math.asin(H / F.Lp) * 180 / Math.PI; drawIncline(c, { ang: al, pos: 0.25 + 0.34 * pos, s0: 0.25, s1: 0.59, label: L('H = {0} см, α ≈ {1}°', cm(H), E.fmt(al, 3)) }); }
    function setDisp(t) { qs('#disp').textContent = L('t = {0} с', E.fixed(t, 3)); }
    pic(0);
    qsa('#hs button').forEach(function (b) { b.onclick = function () { if (running) return; sel = +b.dataset.i; st.sel = sel; save(); qsa('#hs button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); pic(0); setDisp(0); drawTable(); }; });
    qs('#run').onclick = function () {
      if (running) return;
      if (times(sel).length >= F.runs) { toast(L('Бұл биіктік үшін 5 өлшеу жасалды — басқасын таңдаңыз')); return; }
      var tMeas = F.measure(F.heights[sel], rng), btn = this; running = true; btn.disabled = true;
      runIncline(cv, pic, tMeas, setDisp, function () {
        setDisp(tMeas); (st.times[sel] = st.times[sel] || []).push(tMeas); save();
        running = false; btn.disabled = false; drawTable();
        if (full() && times(sel).length === F.runs) toast(L('Барлық өлшеулер жасалды!'));
      });
    };

    // --- итоги ---
    bindInputs(['mM', 'dM', 'eM', 'r1', 'r2'], st.inputs);
    function summary() { return full() ? F.summary(allRows()) : null; }
    qs('#chkE').onclick = function () {
      var sm = summary();
      if (!sm) return fb('fbE', false, L('Алдымен барлық 4 биіктікті өлшеңіз.'));
      var items = [{ el: qs('#mM'), exp: sm.muMean, rel: 0.02, abs: 0.003 }, { el: qs('#dM'), exp: sm.dmu, rel: 0.3, abs: 0.0015 },
        { el: qs('#eM'), exp: sm.eps, rel: 0.3, abs: 0.6 }, { el: qs('#r1'), exp: sm.muMean, rel: 0.02, abs: 0.003 }, { el: qs('#r2'), exp: sm.dmu, rel: 0.3, abs: 0.0015 }];
      var res = checkInputs(items), all = res.ok === res.total;
      fb('fbE', all, all ? L('Барлығы дұрыс!') : L('Дұрыс: {0} / {1}. Δμ – ауытқулардың орташасы.', res.ok, res.total));
      if (all && !st.errOk) { st.errOk = true; st.finished = true; save(); addXP(30); }
      conclusion();
    };
    function conclusion() {
      var sm = summary(); if (!sm) return;
      var rows = allRows();
      qs('#concl').classList.remove('muted');
      qs('#concl').innerHTML = '<p>' + L('Үлгі қорытынды: «Көлбеулік бұрышының төрт мәні үшін дененің сырғанау уақыты өлшенді. Бұрыш артқан сайын үдеу өсті ({0} м/с²), ал үйкеліс коэффициенті іс жүзінде өзгермеді ({1}) – μ бұрышқа тәуелді емес, ол беттердің материалы мен күйіне байланысты. Дюралюминийдің ағашпен сырғанау үйкелісінің коэффициенті μ = {2} ± {3}, ε ≈ {4} %.»', rows.map(function (r) { return E.fmt(r.a, 3); }).join('; '), rows.map(function (r) { return E.fmt(r.mu, 3); }).join('; '), E.fmt(sm.muMean, 3), E.fmt(sm.dmu, 2), E.fmt(sm.eps, 2)) + '</p>';
    }

    qs('#auto').onclick = function () {
      F.heights.forEach(function (H, i) { var t = st.times[i] = st.times[i] || []; while (t.length < F.runs) t.push(F.measure(H, rng)); });
      F.heights.forEach(function (H, i) { var r = rowFor(i); st.inputs['row' + i] = { tm: E.fixed(r.tMean, 4), t2: E.fixed(r.t2, 4), tg: E.fixed(r.tg, 4), cos: E.fixed(r.cos, 4), a: E.fixed(r.a, 4), mu: E.fixed(r.mu, 4) }; });
      var sm = summary();
      st.inputs.mM = E.fixed(sm.muMean, 4); st.inputs.dM = E.fixed(sm.dmu, 4); st.inputs.eM = E.fixed(sm.eps, 2);
      st.inputs.r1 = E.fixed(sm.muMean, 3); st.inputs.r2 = E.fixed(sm.dmu, 4);
      save(); screenLabFriction();
      setTimeout(function () { qs('#chkT').click(); qs('#chkE').click(); }, 0);
    };
    qs('#reset').onclick = function () {
      if (!confirm(L('Барлық өлшеулер мен енгізілген мәндер өшіріледі. Жалғастырамыз ба?'))) return;
      S.labs.friction = { times: {}, inputs: {}, finished: false }; save(); screenLabFriction();
    };
    drawTable(); conclusion();
  }

  // ================= Лабораторная №5: үйкеліссіз сырғанау =================
  function screenLabNoFriction() {
    var LB = lab('nofriction'), N = E.LABS.nofriction;
    var st = S.labs.nofriction || (S.labs.nofriction = { times: {}, inputs: {}, finished: false });
    var sel = st.sel || 0, rng = E.makeRng(), running = false;
    function times(i) { return st.times[i] || []; }
    function rowFor(i) { var t = times(i); return t.length >= N.runs ? N.row(N.cases[i], t) : null; }
    function allRows() { return N.cases.map(function (_, i) { return rowFor(i); }).filter(Boolean); }
    function full() { return allRows().length === N.cases.length; }
    function gram(m) { return Math.round(m * 1000); }
    function caseLabel(c, i) { return L('№{0}: α = {1}°, S = {2} мм, m = {3} г', (i + 1), c.al, Math.round(c.S * 1000), gram(c.m)); }

    var h = topbar(L('Зертхана №{0}', LB.n), '#/labs') + labHeader(LB);
    h += '<section class="card"><h2 style="margin-top:0">' + L('1. Өлшеу') + '</h2><p class="small muted">' + L('№1–4 – негізгі серия (арба 50 г): екі бұрыш және екі арақашықтық. №5–7 – арбаға жүктер қойылған (массаның әсерін тексеру). Әр жағдайды 3 рет өлшеңіз.') + '</p>' +
      '<div class="seg" id="cs" style="flex-wrap:wrap">' + N.cases.map(function (cc, i) { return '<button data-i="' + i + '" aria-pressed="' + (i === sel) + '">' + caseLabel(cc, i) + '</button>'; }).join('') + '</div>' +
      '<canvas id="icv" style="margin-top:10px"></canvas><div class="row" style="margin-top:10px"><span class="display" id="disp">' + L('t = {0} с', E.fixed(0, 3)) + '</span><button class="btn primary" id="run">' + L('Жіберу ▶') + '</button><span class="small muted" id="cnt"></span></div></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('2. Өлшеу кестесі') + '</h2><p class="small muted">' + L('⟨t⟩ – үш өлшеудің орташасы; a = 2S/⟨t⟩² (S метрмен); a<sub>теор</sub> = g sin α, g = 9,8 м/с².') + '</p>' +
      '<div class="tblwrap"><table><thead><tr><th>№</th><th>α</th><th>' + L('S, м') + '</th><th>' + L('m, г') + '</th><th>t₁</th><th>t₂</th><th>t₃</th><th>' + L('⟨t⟩, с') + '</th><th>' + L('a, м/с²') + '</th><th>' + L('a<sub>теор</sub>, м/с²') + '</th></tr></thead><tbody id="tb"></tbody></table></div>' +
      '<div class="row"><button class="btn primary" id="chkT">' + L('Кестені тексеру') + '</button></div><div id="fbT"></div></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('3. Әр бұрыш үшін орташа үдеу және қателіктер') + '</h2><p class="small muted">' + L('Бір бұрышқа жататын барлық жолдардың a мәндерін алыңыз (1° – №1–2, 3° – №3–7). ⟨a⟩ – орташа, Δa – ауытқулардың орташасы, ε = Δa/⟨a⟩·100 %; ауытқу = |⟨a⟩ − a<sub>теор</sub>|/a<sub>теор</sub>·100 %.') + '</p>' +
      '<div class="tblwrap"><table style="min-width:480px"><thead><tr><th>α</th><th>' + L('⟨a⟩, м/с²') + '</th><th>' + L('Δa, м/с²') + '</th><th>ε, %</th><th>' + L('теориядан ауытқу, %') + '</th></tr></thead><tbody>' +
      [0, 1].map(function (j) { return '<tr><td><b>' + [1, 3][j] + '°</b></td><td><input id="aM' + j + '" inputmode="decimal"></td><td><input id="dA' + j + '" inputmode="decimal"></td><td><input id="eA' + j + '" inputmode="decimal"></td><td><input id="dv' + j + '" inputmode="decimal"></td></tr>'; }).join('') +
      '</tbody></table></div>' +
      '<p><b>' + L('Нәтижені жазыңыз:') + '</b></p>' +
      [0, 1].map(function (j) { return '<div class="result">a(' + [1, 3][j] + '°) = ( <input type="text" inputmode="decimal" id="r' + j + 'a" aria-label="' + L('орташа') + '"> ± <input type="text" inputmode="decimal" id="r' + j + 'b" aria-label="' + L('қателік') + '"> ) ' + L('м/с²') + '</div>'; }).join('') +
      '<div class="row" style="margin-top:8px"><button class="btn primary" id="chkE">' + L('Тексеру') + '</button></div><div id="fbE"></div></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('4. Қорытынды') + '</h2><div id="concl" class="muted">' + L('Алдымен кесте мен есептеулерді толтырыңыз.') + '</div></section>';
    h += labControl(LB);
    h += '<div class="row"><button class="btn" id="auto">' + L('Автотолтыру (тексеруге)') + '</button><button class="btn ghost" id="reset">' + L('Жұмысты басынан бастау') + '</button></div>' +
      '<p class="small muted">' + L('«Автотолтыру» барлық 21 өлшеуді жасап, дұрыс есептеулерді қояды.') + '</p>';
    app.innerHTML = h;

    var COLS = ['tm', 'a', 'aTh'];
    function drawTable() {
      qs('#tb').innerHTML = N.cases.map(function (cc, i) {
        var t = times(i), inp = st.inputs['row' + i] || {};
        return '<tr class="' + (i === sel ? 'sel' : '') + '"><td><b>' + (i + 1) + '</b></td><td>' + cc.al + '°</td><td>' + E.fmt(cc.S) + '</td><td>' + gram(cc.m) + '</td>' +
          [0, 1, 2].map(function (k) { return '<td class="meas">' + (t[k] !== undefined ? E.fixed(t[k], 3) : '—') + '</td>'; }).join('') +
          COLS.map(function (f) { return '<td><input data-i="' + i + '" data-f="' + f + '" inputmode="decimal" value="' + esc(inp[f] || '') + '"' + (t.length < N.runs ? ' disabled' : '') + ' aria-label="' + f + '"></td>'; }).join('') + '</tr>';
      }).join('');
      qsa('#tb input').forEach(function (el) { el.oninput = function () { var k = 'row' + el.dataset.i; (st.inputs[k] = st.inputs[k] || {})[el.dataset.f] = el.value; save(); }; });
      qs('#cnt').textContent = L('Дайын: {0} / 7 жағдай · осы жағдай: {1} / 3', allRows().length, times(sel).length);
    }
    qs('#chkT').onclick = function () {
      var items = [];
      qsa('#tb input').forEach(function (el) {
        var r = rowFor(+el.dataset.i); if (!r) return;
        var f = el.dataset.f;
        items.push({ el: el, exp: { tm: r.tMean, a: r.a, aTh: r.aTh }[f], rel: { tm: 0.003, a: 0.012, aTh: 0.006 }[f] });
      });
      if (!items.length) return fb('fbT', false, L('Алдымен өлшеулерді жасаңыз.'));
      var res = checkInputs(items), good = res.ok === res.total && full();
      fb('fbT', good, L('Дұрыс: {0} / {1}{2}', res.ok, res.total, (full() ? '' : ' ' + L('(барлық 7 жағдайды өлшеңіз)'))));
      if (good && !st.tableOk) { st.tableOk = true; save(); addXP(20); }
      conclusion();
    };

    // --- установка (угол на рисунке увеличен в 7 раз, иначе 1° не видно) ---
    var cv = qs('#icv'), c = setupCanvas(cv, 220);
    function pic(pos) { var cc = N.cases[sel]; drawIncline(c, { ang: cc.al * 7, pos: 0.08 + cc.S * pos, s0: 0.08, s1: 0.08 + cc.S, loads: Math.round((cc.m - 0.05) / 0.05), label: L('α = {0}° (суретте бұрыш үлкейтілген)', cc.al) }); }
    function setDisp(t) { qs('#disp').textContent = L('t = {0} с', E.fixed(t, 3)); }
    pic(0);
    qsa('#cs button').forEach(function (b) { b.onclick = function () { if (running) return; sel = +b.dataset.i; st.sel = sel; save(); qsa('#cs button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); pic(0); setDisp(0); drawTable(); }; });
    qs('#run').onclick = function () {
      if (running) return;
      if (times(sel).length >= N.runs) { toast(L('Бұл жағдай үшін 3 өлшеу жасалды — басқасын таңдаңыз')); return; }
      var tMeas = N.measure(N.cases[sel], rng), btn = this; running = true; btn.disabled = true;
      runIncline(cv, pic, tMeas, setDisp, function () {
        setDisp(tMeas); (st.times[sel] = st.times[sel] || []).push(tMeas); save();
        running = false; btn.disabled = false; drawTable();
        if (full() && times(sel).length === N.runs) toast(L('Барлық өлшеулер жасалды!'));
      });
    };

    // --- итоги ---
    var ids = []; [0, 1].forEach(function (j) { ids.push('aM' + j, 'dA' + j, 'eA' + j, 'dv' + j, 'r' + j + 'a', 'r' + j + 'b'); });
    bindInputs(ids, st.inputs);
    function summary() { return full() ? N.summary(allRows()) : null; }
    qs('#chkE').onclick = function () {
      var sm = summary();
      if (!sm) return fb('fbE', false, L('Алдымен барлық 7 жағдайды өлшеңіз.'));
      var items = [];
      sm.forEach(function (p, j) {
        items.push({ el: qs('#aM' + j), exp: p.aMean, rel: 0.01 }, { el: qs('#dA' + j), exp: p.da, rel: 0.3, abs: 0.002 },
          { el: qs('#eA' + j), exp: p.eps, rel: 0.3, abs: 0.6 }, { el: qs('#dv' + j), exp: p.dev, rel: 0.3, abs: 0.8 },
          { el: qs('#r' + j + 'a'), exp: p.aMean, rel: 0.01 }, { el: qs('#r' + j + 'b'), exp: p.da, rel: 0.3, abs: 0.002 });
      });
      var res = checkInputs(items), all = res.ok === res.total;
      fb('fbE', all, all ? L('Барлығы дұрыс!') : L('Дұрыс: {0} / {1}. Әр бұрыш үшін өз жолдарын алыңыз.', res.ok, res.total));
      if (all && !st.errOk) { st.errOk = true; st.finished = true; save(); addXP(30); }
      conclusion();
    };
    function conclusion() {
      var sm = summary(); if (!sm) return;
      var rows = allRows(), mass = rows.filter(function (r) { return r.al === 3 && r.S === 0.8; });
      qs('#concl').classList.remove('muted');
      qs('#concl').innerHTML = '<p>' + L('Үлгі қорытынды: «Тәжірибелік үдеулер: a(1°) = {0} ± {1} м/с² (теория {2}), a(3°) = {3} ± {4} м/с² (теория {5}). Әр бұрыш үшін S = 400 және 800 мм кезінде үдеу бірдей шықты, яғни S ~ t² – қозғалыс бірқалыпты үдемелі. Арбаның массасы 50-ден 200 г-ға дейін өзгергенде (α = 3°, S = 800 мм) үдеу іс жүзінде өзгермеді: {6} м/с². Демек, a = g sin α теориялық тұжырымы орындалады: үдеу массаға тәуелді емес. Теориядан шамалы ауытқу өлшеу қателіктерімен (уақыт, бұрыш) түсіндіріледі.»', E.fmt(sm[0].aMean, 3), E.fmt(sm[0].da, 2), E.fmt(sm[0].aTh, 3), E.fmt(sm[1].aMean, 3), E.fmt(sm[1].da, 2), E.fmt(sm[1].aTh, 3), mass.map(function (r) { return L('{0} г – {1}', gram(r.m), E.fmt(r.a, 3)); }).join('; ')) + '</p>';
    }

    qs('#auto').onclick = function () {
      N.cases.forEach(function (cc, i) { var t = st.times[i] = st.times[i] || []; while (t.length < N.runs) t.push(N.measure(cc, rng)); });
      N.cases.forEach(function (cc, i) { var r = rowFor(i); st.inputs['row' + i] = { tm: E.fixed(r.tMean, 4), a: E.fixed(r.a, 4), aTh: E.fixed(r.aTh, 4) }; });
      summary().forEach(function (p, j) {
        st.inputs['aM' + j] = E.fixed(p.aMean, 4); st.inputs['dA' + j] = E.fixed(p.da, 4); st.inputs['eA' + j] = E.fixed(p.eps, 2); st.inputs['dv' + j] = E.fixed(p.dev, 2);
        st.inputs['r' + j + 'a'] = E.fixed(p.aMean, 3); st.inputs['r' + j + 'b'] = E.fixed(p.da, 4);
      });
      save(); screenLabNoFriction();
      setTimeout(function () { qs('#chkT').click(); qs('#chkE').click(); }, 0);
    };
    qs('#reset').onclick = function () {
      if (!confirm(L('Барлық өлшеулер мен енгізілген мәндер өшіріледі. Жалғастырамыз ба?'))) return;
      S.labs.nofriction = { times: {}, inputs: {}, finished: false }; save(); screenLabNoFriction();
    };
    drawTable(); conclusion();
  }

  // ================= Лабораторная №6: шардың көлбеу жазықтықпен домалауы =================
  function screenLabBall() {
    var LB = lab('ball'), B = E.LABS.ball;
    var st = S.labs.ball || (S.labs.ball = { times: {}, inputs: {}, slope: null, finished: false });
    var sel = st.sel || 0, rng = E.makeRng(), running = false;
    function times(i) { return st.times[i] || []; }
    function rowFor(i) { var t = times(i); return t.length >= B.runs ? B.row(B.cases[i], t) : null; }
    function allRows() { return B.cases.map(function (_, i) { return rowFor(i); }).filter(Boolean); }
    function full() { return allRows().length === B.cases.length; }
    function mm(x) { return Math.round(x * 1000); }

    var h = topbar(L('Зертхана №{0}', LB.n), '#/labs') + labHeader(LB);
    h += '<section class="card"><h2 style="margin-top:0">' + L('1. Өлшеу') + '</h2><p class="small muted">' + L('α = 3,75°. 1-серия (№1–7): Ø22 мм шар, S = 10…70 см. 2-серия (№8–11): әр түрлі диаметрлі шарлар, S = 50 см. «Жіберу» басқанда электромагнит шарды босатады, уақыт өлшеуіш екі датчиктің арасын өту уақытын көрсетеді. Әр жағдайды 3 рет өлшеңіз.') + '</p>' +
      '<div class="seg" id="cs" style="flex-wrap:wrap">' + B.cases.map(function (cc, i) { return '<button data-i="' + i + '" aria-pressed="' + (i === sel) + '">' + L('№{0}: Ø{1} мм, S = {2} см', (i + 1), mm(cc.d), Math.round(cc.S * 100)) + '</button>'; }).join('') + '</div>' +
      '<canvas id="icv" style="margin-top:10px"></canvas><div class="row" style="margin-top:10px"><span class="display" id="disp">' + L('t = {0} с', E.fixed(0, 3)) + '</span><button class="btn primary" id="run">' + L('Жіберу ▶') + '</button><span class="small muted" id="cnt"></span></div></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('2. Өлшеу кестесі') + '</h2><p class="small muted">' + L('⟨t⟩ – үш өлшеудің орташасы; a = 2S/⟨t⟩² (S метрмен).') + '</p>' +
      '<div class="tblwrap"><table><thead><tr><th>№</th><th>' + L('d, мм') + '</th><th>' + L('S, м') + '</th><th>t₁</th><th>t₂</th><th>t₃</th><th>' + L('⟨t⟩, с') + '</th><th>' + L('⟨t⟩², с²') + '</th><th>' + L('a, м/с²') + '</th></tr></thead><tbody id="tb"></tbody></table></div>' +
      '<div class="row"><button class="btn primary" id="chkT">' + L('Кестені тексеру') + '</button></div><div id="fbT"></div></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('3. График S(⟨t⟩²) – 1-серия') + '</h2><p class="small muted">' + L('Бірқалыпты үдемелі қозғалыста S = at²/2, сондықтан нүктелер координата басынан өтетін түзуде жатады. Түзу жүргізіңіз (графикті басыңыз): көлбеу tg α = a/2, a = 2·tg α.') + '</p>' +
      '<canvas id="gcv"></canvas><p id="slopeTxt" class="small"></p>' +
      '<div class="ans"><label for="aG">' + L('a<sub>граф</sub> =') + '</label><input type="text" inputmode="decimal" id="aG"><span class="muted">' + L('м/с²') + '</span></div>' +
      '<div class="row"><button class="btn primary" id="chkG">' + L('Графикті тексеру') + '</button></div><div id="fbG"></div></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('4. Орташа үдеу, қателіктер және теориямен салыстыру') + '</h2><p class="small muted">' + L('Әр серия үшін: ⟨a⟩ – орташа, Δa – ауытқулардың орташасы, ε = Δa/⟨a⟩·100 %. Теория: a = (5/7)g sin α, g = 9,8 м/с²; салыстыру үшін сырғанау үдеуі g sin α.') + '</p>' +
      '<div class="tblwrap"><table style="min-width:420px"><thead><tr><th>' + L('Серия') + '</th><th>' + L('⟨a⟩, м/с²') + '</th><th>' + L('Δa, м/с²') + '</th><th>ε, %</th></tr></thead><tbody>' +
      [1, 2].map(function (n) { return '<tr><td><b>' + n + '</b></td><td><input id="aM' + n + '" inputmode="decimal"></td><td><input id="dA' + n + '" inputmode="decimal"></td><td><input id="eA' + n + '" inputmode="decimal"></td></tr>'; }).join('') +
      '</tbody></table></div>' +
      '<div class="ans"><label for="aTh">' + L('a<sub>теор</sub> = (5/7)g sin α =') + '</label><input type="text" inputmode="decimal" id="aTh"><span class="muted">' + L('м/с²') + '</span></div>' +
      '<div class="ans"><label for="aSl">g sin α =</label><input type="text" inputmode="decimal" id="aSl"><span class="muted">' + L('м/с²') + '</span></div>' +
      '<p><b>' + L('Нәтижені жазыңыз (1-серия):') + '</b></p><div class="result">a = ( <input type="text" inputmode="decimal" id="r1" aria-label="' + L('орташа') + '"> ± <input type="text" inputmode="decimal" id="r2" aria-label="' + L('қателік') + '"> ) ' + L('м/с²') + '</div>' +
      '<div class="row" style="margin-top:8px"><button class="btn primary" id="chkE">' + L('Тексеру') + '</button></div><div id="fbE"></div></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('5. Қорытынды') + '</h2><div id="concl" class="muted">' + L('Алдымен кесте мен есептеулерді толтырыңыз.') + '</div></section>';
    h += labControl(LB);
    h += '<div class="row"><button class="btn" id="auto">' + L('Автотолтыру (тексеруге)') + '</button><button class="btn ghost" id="reset">' + L('Жұмысты басынан бастау') + '</button></div>' +
      '<p class="small muted">' + L('«Автотолтыру» барлық 33 өлшеуді жасап, дұрыс есептеулерді қояды.') + '</p>';
    app.innerHTML = h;

    var COLS = ['tm', 't2', 'a'];
    function drawTable() {
      qs('#tb').innerHTML = B.cases.map(function (cc, i) {
        var t = times(i), inp = st.inputs['row' + i] || {};
        return '<tr class="' + (i === sel ? 'sel' : '') + '"><td><b>' + (i + 1) + '</b></td><td>' + mm(cc.d) + '</td><td>' + E.fmt(cc.S) + '</td>' +
          [0, 1, 2].map(function (k) { return '<td class="meas">' + (t[k] !== undefined ? E.fixed(t[k], 3) : '—') + '</td>'; }).join('') +
          COLS.map(function (f) { return '<td><input data-i="' + i + '" data-f="' + f + '" inputmode="decimal" value="' + esc(inp[f] || '') + '"' + (t.length < B.runs ? ' disabled' : '') + ' aria-label="' + f + '"></td>'; }).join('') + '</tr>';
      }).join('');
      qsa('#tb input').forEach(function (el) { el.oninput = function () { var k = 'row' + el.dataset.i; (st.inputs[k] = st.inputs[k] || {})[el.dataset.f] = el.value; save(); }; });
      qs('#cnt').textContent = L('Дайын: {0} / 11 жағдай · осы жағдай: {1} / 3', allRows().length, times(sel).length);
    }
    qs('#chkT').onclick = function () {
      var items = [];
      qsa('#tb input').forEach(function (el) {
        var r = rowFor(+el.dataset.i); if (!r) return;
        var f = el.dataset.f;
        items.push({ el: el, exp: { tm: r.tMean, t2: r.t2, a: r.a }[f], rel: { tm: 0.003, t2: 0.006, a: 0.012 }[f] });
      });
      if (!items.length) return fb('fbT', false, L('Алдымен өлшеулерді жасаңыз.'));
      var res = checkInputs(items), good = res.ok === res.total && full();
      fb('fbT', good, L('Дұрыс: {0} / {1}{2}', res.ok, res.total, (full() ? '' : ' ' + L('(барлық 11 жағдайды өлшеңіз)'))));
      if (good && !st.tableOk) { st.tableOk = true; save(); addXP(20); }
      graph.draw(); conclusion();
    };

    // --- установка: угол на рисунке увеличен в 4 раза ---
    var cv = qs('#icv'), c = setupCanvas(cv, 220);
    function pic(pos) {
      var cc = B.cases[sel], f = cc.S / 0.8 * 0.86;
      drawIncline(c, { ang: B.alpha * 4, pos: 0.07 + f * pos, s0: 0.07, s1: 0.07 + f, ballR: 5 + mm(cc.d) / 3, rot: pos * cc.S / (cc.d / 2), label: L('α = 3,75° (суретте бұрыш үлкейтілген) · Ø{0} мм', mm(cc.d)) });
    }
    function setDisp(t) { qs('#disp').textContent = L('t = {0} с', E.fixed(t, 3)); }
    pic(0);
    qsa('#cs button').forEach(function (b) { b.onclick = function () { if (running) return; sel = +b.dataset.i; st.sel = sel; save(); qsa('#cs button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); pic(0); setDisp(0); drawTable(); }; });
    qs('#run').onclick = function () {
      if (running) return;
      if (times(sel).length >= B.runs) { toast(L('Бұл жағдай үшін 3 өлшеу жасалды — басқасын таңдаңыз')); return; }
      var tMeas = B.measure(B.cases[sel], rng), btn = this; running = true; btn.disabled = true;
      runIncline(cv, pic, tMeas, setDisp, function () {
        setDisp(tMeas); (st.times[sel] = st.times[sel] || []).push(tMeas); save();
        running = false; btn.disabled = false; drawTable(); graph.draw();
        if (full() && times(sel).length === B.runs) toast(L('Барлық өлшеулер жасалды!'));
      });
    };

    // --- график ---
    function s1Rows() { return allRows().filter(function (r) { return r.ser === 1; }); }
    var graph = lineGraph(qs('#gcv'), {
      xmax: 3.5, ymax: 0.8, xticks: 7, yticks: 8, xLabel: L('⟨t⟩², с²'), yLabel: L('S, м'),
      points: function () { return s1Rows().map(function (r) { return [r.t2, r.S]; }); },
      getSlope: function () { return st.slope; },
      setSlope: function (s) { st.slope = s; save(); },
      onDraw: function (s, pts) {
        qs('#slopeTxt').innerHTML = s ? L('Сіздің түзуіңіз: tg α = {0} м/с² → a = 2·tg α = <b>{1}</b> м/с²', E.fmt(s, 3), E.fmt(2 * s, 3))
          : (pts.length < 2 ? L('1-сериядан кемінде 2 жағдайды өлшеңіз.') : L('Түзу жүргізу үшін графикті басыңыз.'));
      }
    });
    bindInputs(['aG'], st.inputs);
    qs('#chkG').onclick = function () {
      var rs = s1Rows();
      if (rs.length < 7) return fb('fbG', false, L('1-сериядағы барлық 7 жағдайды өлшеңіз.'));
      var sFit = E.fitOrigin(rs.map(function (r) { return r.t2; }), rs.map(function (r) { return r.S; }));
      var s = st.slope, lineOk = s && Math.abs(s - sFit) / sFit < 0.04;
      var aOk = checkInputs([{ el: qs('#aG'), exp: 2 * (s || sFit), rel: 0.02 }]).ok === 1;
      graph.draw(true);
      fb('fbG', lineOk && aOk, L('{0} Ең кіші квадраттар әдісі бойынша a = {1} м/с².{2}', (lineOk ? L('Нүктелер координата басынан өтетін түзуде жатыр – қозғалыс бірқалыпты үдемелі.') : L('Түзуді нүктелерге жақынырақ жүргізіңіз (жасыл үзік сызық – ең жақсы түзу).')), E.fmt(2 * sFit, 3), (aOk ? '' : ' ' + L('a<sub>граф</sub> = 2·tg α – өз түзуіңіз бойынша.'))));
      if (lineOk && aOk && !st.graphOk) { st.graphOk = true; save(); addXP(20); }
    };

    // --- итоги ---
    bindInputs(['aM1', 'dA1', 'eA1', 'aM2', 'dA2', 'eA2', 'aTh', 'aSl', 'r1', 'r2'], st.inputs);
    function summary() { return full() ? B.summary(allRows()) : null; }
    qs('#chkE').onclick = function () {
      var sm = summary();
      if (!sm) return fb('fbE', false, L('Алдымен барлық 11 жағдайды өлшеңіз.'));
      var items = [];
      [sm.s1, sm.s2].forEach(function (p, j) {
        var n = j + 1;
        items.push({ el: qs('#aM' + n), exp: p.aMean, rel: 0.01 }, { el: qs('#dA' + n), exp: p.da, rel: 0.3, abs: 0.002 }, { el: qs('#eA' + n), exp: p.eps, rel: 0.3, abs: 0.5 });
      });
      items.push({ el: qs('#aTh'), exp: sm.aTh, rel: 0.005 }, { el: qs('#aSl'), exp: sm.aSlide, rel: 0.005 },
        { el: qs('#r1'), exp: sm.s1.aMean, rel: 0.01 }, { el: qs('#r2'), exp: sm.s1.da, rel: 0.3, abs: 0.002 });
      var res = checkInputs(items), all = res.ok === res.total;
      fb('fbE', all, all ? L('Барлығы дұрыс!') : L('Дұрыс: {0} / {1}. sin 3,75° ≈ 0,0654.', res.ok, res.total));
      if (all && !st.errOk) { st.errOk = true; st.finished = true; save(); addXP(30); }
      conclusion();
    };
    function conclusion() {
      var sm = summary(); if (!sm) return;
      var s2 = allRows().filter(function (r) { return r.ser === 2; });
      qs('#concl').classList.remove('muted');
      qs('#concl').innerHTML = '<p>' + L('Үлгі қорытынды: «S(⟨t⟩²) графигі координата басынан өтетін түзу болды – шар бірқалыпты үдемелі домалайды. Тәжірибелік үдеу a = ({0} ± {1}) м/с², ε ≈ {2} %. Ол теориялық a = (5/7)g sin α = {3} м/с² мәніне сәйкес келеді (ауытқу ≈ {4} %) және сырғанау үдеуінен g sin α = {5} м/с² кіші: энергияның бір бөлігі шардың айналуына жұмсалады. Әр түрлі диаметрлі шарлардың үдеулері ({6} м/с²) іс жүзінде бірдей – үдеу шардың өлшеміне (және массасына) тәуелді емес.»', E.fmt(sm.s1.aMean, 3), E.fmt(sm.s1.da, 2), E.fmt(sm.s1.eps, 2), E.fmt(sm.aTh, 3), E.fmt(sm.s1.dev, 2), E.fmt(sm.aSlide, 3), s2.map(function (r) { return 'Ø' + mm(r.d) + ' – ' + E.fmt(r.a, 3); }).join('; ')) + '</p>';
    }

    qs('#auto').onclick = function () {
      B.cases.forEach(function (cc, i) { var t = st.times[i] = st.times[i] || []; while (t.length < B.runs) t.push(B.measure(cc, rng)); });
      B.cases.forEach(function (cc, i) { var r = rowFor(i); st.inputs['row' + i] = { tm: E.fixed(r.tMean, 4), t2: E.fixed(r.t2, 4), a: E.fixed(r.a, 4) }; });
      var sm = summary();
      st.slope = sm.s1.aGraph / 2; st.inputs.aG = E.fixed(sm.s1.aGraph, 4);
      [sm.s1, sm.s2].forEach(function (p, j) { var n = j + 1; st.inputs['aM' + n] = E.fixed(p.aMean, 4); st.inputs['dA' + n] = E.fixed(p.da, 4); st.inputs['eA' + n] = E.fixed(p.eps, 2); });
      st.inputs.aTh = E.fixed(sm.aTh, 4); st.inputs.aSl = E.fixed(sm.aSlide, 4); st.inputs.r1 = E.fixed(sm.s1.aMean, 3); st.inputs.r2 = E.fixed(sm.s1.da, 4);
      save(); screenLabBall();
      setTimeout(function () { qs('#chkT').click(); qs('#chkG').click(); qs('#chkE').click(); }, 0);
    };
    qs('#reset').onclick = function () {
      if (!confirm(L('Барлық өлшеулер мен енгізілген мәндер өшіріледі. Жалғастырамыз ба?'))) return;
      S.labs.ball = { times: {}, inputs: {}, slope: null, finished: false }; save(); screenLabBall();
    };
    drawTable(); graph.draw(); conclusion();
  }

  // ================= Лабораторная №3: серіппедегі жүктер =================
  function screenLabSpring() {
    var LB = lab('spring'), B = E.LABS.spring;
    var st = S.labs.spring || (S.labs.spring = { times: {}, inputs: {}, finished: false });
    var sel = st.sel || 0, rng = E.makeRng(), running = false;
    function times(i) { return st.times[i] || []; }
    function rowFor(i) { var t = times(i); return t.length >= B.runs ? B.row(B.cases[i], t) : null; }
    function full() { return B.cases.every(function (_, i) { return rowFor(i); }); }
    function nDone() { return B.cases.filter(function (_, i) { return rowFor(i); }).length; }
    function caseName(cc) { return cc.dm === null ? L('белгісіз жүк {0}', (cc.id === 5 ? 'A' : 'B')) : L('m₀ + {0} г', Math.round(cc.dm * 1000)); }

    var h = topbar(L('Зертхана №{0}', LB.n), '#/labs') + labHeader(LB);
    h += '<section class="card"><h2 style="margin-top:0">' + L('1. Өлшеу') + '</h2><p class="small muted">' + L('Ыдыстың массасы m₀ белгісіз. №1–4: ыдысқа 0, 50, 100, 150 г жүк салынады; №5–6: белгісіз жүктер. «Жіберу» басқанда жүкті төмен тартып босатамыз, секундомер N = 10 тербелістің уақытын көрсетеді (анимация 4 есе жылдам). Әр жағдайды 5 рет өлшеңіз (методичка бойынша).') + '</p>' +
      '<div class="seg" id="cs" style="flex-wrap:wrap">' + B.cases.map(function (cc, i) { return '<button data-i="' + i + '" aria-pressed="' + (i === sel) + '">№' + cc.id + ': ' + caseName(cc) + '</button>'; }).join('') + '</div>' +
      '<canvas id="scv" style="margin-top:10px"></canvas><div class="row" style="margin-top:10px"><span class="display" id="disp">' + L('t = {0} с', E.fixed(0, 3)) + '</span><button class="btn primary" id="run">' + L('Жіберу ▶') + '</button><span class="small muted" id="cnt"></span></div></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('2. Өлшеу кестесі') + '</h2><p class="small muted">' + L('⟨t⟩ – бес өлшеудің орташасы; T = ⟨t⟩/N (N = 10); Y = T²/(4π²) = m/k.') + '</p>' +
      '<div class="tblwrap"><table><thead><tr><th>№</th><th>' + L('Δm, г') + '</th><th>t₁</th><th>t₂</th><th>t₃</th><th>t₄</th><th>t₅</th><th>' + L('⟨t⟩, с') + '</th><th>' + L('T, с') + '</th><th>' + L('Y, с²') + '</th></tr></thead><tbody id="tb"></tbody></table></div>' +
      '<div class="row"><button class="btn primary" id="chkT">' + L('Кестені тексеру') + '</button></div><div id="fbT"></div></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('3. Y(Δm) графигі') + '</h2><p class="small muted">' + L('Абсцисса – қосылған масса Δm, ордината – Y. Y = (m₀ + Δm)/k – түзу. Оны абсцисса өсімен қиылысқанша созсақ, Δm = −m₀ нүктесін аламыз: сол нүктеден нөлге дейінгі қашықтық – бос ыдыстың массасы. Түзудің көлбеуі 1/k. Кесте дұрыс толтырылғаннан кейін түзу сызылады.') + '</p>' +
      '<canvas id="gcv"></canvas><p id="gTxt" class="small"></p></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('4. Есептеу (графиксіз әдіс)') + '</h2><p class="small muted">' + L('№1 және №4 жағдайлардан: k = (Δm₄ − Δm₁)/(Y₄ − Y₁) = 0,15 кг/(Y₄ − Y₁); m₀ = kY₁. Белгісіз жүктер: mₓ = kYₓ − m₀. Соңында k-ны графиктегі мәнмен салыстырыңыз.') + '</p>' +
      '<div class="ans"><label for="kA">k =</label><input type="text" inputmode="decimal" id="kA"><span class="muted">' + L('Н/м') + '</span></div>' +
      '<div class="ans"><label for="m0">m₀ =</label><input type="text" inputmode="decimal" id="m0"><span class="muted">' + L('кг') + '</span></div>' +
      '<div class="ans"><label for="mx5">m<sub>A</sub> =</label><input type="text" inputmode="decimal" id="mx5"><span class="muted">' + L('кг') + '</span></div>' +
      '<div class="ans"><label for="mx6">m<sub>B</sub> =</label><input type="text" inputmode="decimal" id="mx6"><span class="muted">' + L('кг') + '</span></div>' +
      '<div class="ans"><label for="dev">' + L('|k − k<sub>граф</sub>|/k<sub>граф</sub> =') + '</label><input type="text" inputmode="decimal" id="dev"><span class="muted">%</span></div>' +
      '<div class="row" style="margin-top:8px"><button class="btn primary" id="chkE">' + L('Тексеру') + '</button></div><div id="fbE"></div></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('5. Қорытынды') + '</h2><div id="concl" class="muted">' + L('Алдымен кесте мен есептеулерді толтырыңыз.') + '</div></section>';
    h += labControl(LB);
    h += '<div class="row"><button class="btn" id="auto">' + L('Автотолтыру (тексеруге)') + '</button><button class="btn ghost" id="reset">' + L('Жұмысты басынан бастау') + '</button></div>' +
      '<p class="small muted">' + L('«Автотолтыру» барлық 30 өлшеуді жасап, дұрыс есептеулерді қояды.') + '</p>';
    app.innerHTML = h;

    var COLS = ['tm', 'T', 'Y'];
    function drawTable() {
      qs('#tb').innerHTML = B.cases.map(function (cc, i) {
        var t = times(i), inp = st.inputs['row' + i] || {};
        return '<tr class="' + (i === sel ? 'sel' : '') + '"><td><b>' + cc.id + '</b></td><td>' + (cc.dm === null ? '?' : Math.round(cc.dm * 1000)) + '</td>' +
          [0, 1, 2, 3, 4].map(function (k) { return '<td class="meas">' + (t[k] !== undefined ? E.fixed(t[k], 3) : '—') + '</td>'; }).join('') +
          COLS.map(function (f) { return '<td><input data-i="' + i + '" data-f="' + f + '" inputmode="decimal" value="' + esc(inp[f] || '') + '"' + (t.length < B.runs ? ' disabled' : '') + ' aria-label="' + f + '"></td>'; }).join('') + '</tr>';
      }).join('');
      qsa('#tb input').forEach(function (el) { el.oninput = function () { var k = 'row' + el.dataset.i; (st.inputs[k] = st.inputs[k] || {})[el.dataset.f] = el.value; save(); }; });
      qs('#cnt').textContent = L('Дайын: {0} / 6 жағдай · осы жағдай: {1} / 5', nDone(), times(sel).length);
    }
    qs('#chkT').onclick = function () {
      var items = [];
      qsa('#tb input').forEach(function (el) {
        var r = rowFor(+el.dataset.i); if (!r) return;
        var f = el.dataset.f;
        items.push({ el: el, exp: { tm: r.tMean, T: r.T, Y: r.Y }[f], rel: { tm: 0.002, T: 0.002, Y: 0.006 }[f] });
      });
      if (!items.length) return fb('fbT', false, L('Алдымен өлшеулерді жасаңыз.'));
      var res = checkInputs(items), good = res.ok === res.total && full();
      fb('fbT', good, L('Дұрыс: {0} / {1}{2}{3}', res.ok, res.total, (full() ? '' : ' ' + L('(барлық 6 жағдайды өлшеңіз)')), (good ? '' : L('. Y өте кіші сан (≈ 0,007…0,04) – кемінде 5 ондық таңба жазыңыз.'))));
      if (good && !st.tableOk) { st.tableOk = true; save(); addXP(20); }
      drawGraph(); conclusion();
    };

    // --- установка: пружина с сосудом ---
    var cv = qs('#scv'), c = setupCanvas(cv, 230);
    function pic(y) {
      var ctx = c.ctx, W = c.w, H = c.h, col = colors(), cc = B.cases[sel], m = B.massOf(cc);
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = col.line; ctx.fillRect(W / 2 - 60, 8, 120, 6);
      var cx = W / 2, yEq = 70 + m * 60, yb = yEq + y * 22;
      drawSpring(ctx, cx, 14, yb, 10, 12, col.accent);
      var hgt = 22 + Math.min(30, m * 25);
      ctx.strokeStyle = col.text; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx - 22, yb); ctx.lineTo(cx - 18, yb + hgt); ctx.lineTo(cx + 18, yb + hgt); ctx.lineTo(cx + 22, yb); ctx.stroke();
      ctx.fillStyle = col.gold; var fill = cc.dm === null ? 0.8 : cc.dm / 0.15 * 0.6; ctx.fillRect(cx - 17, yb + hgt * (1 - fill) , 34, hgt * fill - 1);
      ctx.setLineDash([4, 4]); ctx.strokeStyle = col.muted; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(cx + 40, yEq); ctx.lineTo(cx + 110, yEq); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = col.muted; ctx.font = '11px system-ui'; ctx.fillText(L('тепе-теңдік'), cx + 44, yEq - 4);
      ctx.fillStyle = col.text; ctx.font = '12px system-ui'; ctx.fillText('№' + cc.id + ': ' + caseName(cc), 10, H - 8);
    }
    function setDisp(t) { qs('#disp').textContent = L('t = {0} с', E.fixed(t, 3)); }
    pic(0);
    qsa('#cs button').forEach(function (b) { b.onclick = function () { if (running) return; sel = +b.dataset.i; st.sel = sel; save(); qsa('#cs button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); pic(0); setDisp(0); drawTable(); }; });
    qs('#run').onclick = function () {
      if (running) return;
      if (times(sel).length >= B.runs) { toast(L('Бұл жағдай үшін 5 өлшеу жасалды — басқасын таңдаңыз')); return; }
      var tMeas = B.measure(B.cases[sel], rng), T = tMeas / B.N, btn = this, t0 = null, SPEED = 4;
      running = true; btn.disabled = true;
      function step(ts) {
        if (!alive(cv)) return;
        if (t0 === null) t0 = ts;
        var t = Math.min(tMeas, (ts - t0) / 1000 * SPEED);
        pic(Math.cos(2 * Math.PI * t / T)); setDisp(t);
        if (t < tMeas) return requestAnimationFrame(step);
        setDisp(tMeas); pic(1); (st.times[sel] = st.times[sel] || []).push(tMeas); save();
        running = false; btn.disabled = false; drawTable();
        if (full() && times(sel).length === B.runs) toast(L('Барлық өлшеулер жасалды!'));
      }
      requestAnimationFrame(step);
    };

    // --- график Y(Δm) с продлением прямой до оси абсцисс ---
    var gcv = qs('#gcv'), g;
    function drawGraph() {
      g = setupCanvas(gcv, 280);
      var ctx = g.ctx, col = colors(), p = 52, xmin = -0.3, xmax = 0.2, ymax = 0.014;
      function X(x) { return p + (x - xmin) / (xmax - xmin) * (g.w - p - 14); }
      function Yp(y) { return g.h - 30 - y / ymax * (g.h - 44); }
      ctx.clearRect(0, 0, g.w, g.h); ctx.font = '11px system-ui'; ctx.lineWidth = 1;
      for (var i = 0; i <= 5; i++) { var x = xmin + i * 0.1; ctx.strokeStyle = col.line; ctx.beginPath(); ctx.moveTo(X(x), Yp(0)); ctx.lineTo(X(x), Yp(ymax)); ctx.stroke(); ctx.fillStyle = col.muted; ctx.fillText(E.fmt(Math.round(x * 10) / 10, 2), X(x) - 10, g.h - 14); }
      for (var j = 0; j <= 7; j++) { var y = j * 0.002; ctx.strokeStyle = col.line; ctx.beginPath(); ctx.moveTo(X(xmin), Yp(y)); ctx.lineTo(X(xmax), Yp(y)); ctx.stroke(); ctx.fillStyle = col.muted; ctx.fillText(E.fixed(y, 3), 2, Yp(y) + 4); }
      ctx.strokeStyle = col.text; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(X(0), Yp(0)); ctx.lineTo(X(0), Yp(ymax)); ctx.moveTo(X(xmin), Yp(0)); ctx.lineTo(X(xmax), Yp(0)); ctx.stroke();
      ctx.fillStyle = col.text; ctx.fillText(L('Δm, кг'), g.w - 46, g.h - 2); ctx.fillText(L('Y, с²'), X(0) + 4, 12);
      var rs = [0, 1, 2, 3].map(rowFor).filter(Boolean);
      rs.forEach(function (r) { ctx.fillStyle = col.accent; ctx.beginPath(); ctx.arc(X(r.dm), Yp(r.Y), 5, 0, 7); ctx.fill(); });
      var txt = rs.length < 4 ? L('№1–4 жағдайларды өлшеңіз.') : L('Кестені дұрыс толтырғаннан кейін түзу сызылады.');
      if (rs.length === 4 && st.tableOk) {
        var fit = E.fitLine(rs.map(function (r) { return r.dm; }), rs.map(function (r) { return r.Y; })), x0 = -fit.b / fit.a;
        ctx.strokeStyle = col.ok; ctx.lineWidth = 2; ctx.setLineDash([6, 5]); ctx.beginPath(); ctx.moveTo(X(x0), Yp(0)); ctx.lineTo(X(xmax), Yp(fit.a * xmax + fit.b)); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = col.bad; ctx.beginPath(); ctx.arc(X(x0), Yp(0), 5, 0, 7); ctx.fill();
        ctx.strokeStyle = col.bad; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(X(x0), Yp(0) - 10); ctx.lineTo(X(0), Yp(0) - 10); ctx.stroke();
        ctx.fillStyle = col.bad; ctx.fillText('m₀', (X(x0) + X(0)) / 2 - 6, Yp(0) - 14);
        txt = L('Ең кіші квадраттар әдісімен: көлбеу 1/k → k<sub>граф</sub> = <b>{0}</b> Н/м; абсцисса өсімен қиылысу Δm = −{1} кг → m₀ = <b>{2}</b> кг.', E.fmt(1 / fit.a, 3), E.fmt(-x0, 3), E.fmt(-x0, 3));
      }
      qs('#gTxt').innerHTML = txt;
    }
    window.addEventListener('resize', function onR() { if (!alive(gcv)) return window.removeEventListener('resize', onR); drawGraph(); });

    // --- итоги ---
    bindInputs(['kA', 'm0', 'mx5', 'mx6', 'dev'], st.inputs);
    function analysis() { return full() ? B.analysis(B.cases.map(function (_, i) { return rowFor(i); })) : null; }
    qs('#chkE').onclick = function () {
      var an = analysis();
      if (!an) return fb('fbE', false, L('Алдымен барлық 6 жағдайды өлшеңіз.'));
      var res = checkInputs([
        { el: qs('#kA'), exp: an.kA, rel: 0.015 }, { el: qs('#m0'), exp: an.m0A, rel: 0.02 },
        { el: qs('#mx5'), exp: an.mx[0], rel: 0.02 }, { el: qs('#mx6'), exp: an.mx[1], rel: 0.02 },
        { el: qs('#dev'), exp: an.dev, rel: 0.5, abs: 0.5 }
      ]), all = res.ok === res.total;
      fb('fbE', all, all ? L('Барлығы дұрыс!') : L('Дұрыс: {0} / {1}. k = 0,15/(Y₄ − Y₁), m₀ = kY₁, mₓ = kYₓ − m₀.', res.ok, res.total));
      if (all && !st.errOk) { st.errOk = true; st.finished = true; save(); addXP(30); }
      conclusion();
    };
    function conclusion() {
      var an = analysis(); if (!an || !st.tableOk) return;
      qs('#concl').classList.remove('muted');
      qs('#concl').innerHTML = '<p>' + L('Үлгі қорытынды: «Y = T²/(4π²) шамасы қосылған массаға сызықты тәуелді – бұл T = 2π√(m/k) формуласын растайды. Графиктен серіппенің қатаңдығы k = {0} Н/м, бос ыдыстың массасы m₀ = {1} кг. Графиксіз әдіс (№1 және №4 нүктелер) k = {2} Н/м, m₀ = {3} кг береді; айырмашылық ≈ {4} %. Белгісіз жүктердің массалары: m_A ≈ {5} кг, m_B ≈ {6} кг. Период g-ге тәуелді емес: ауырлық күші тек тепе-теңдік күйді ығыстырады.»', E.fmt(an.kG, 3), E.fmt(an.m0G, 3), E.fmt(an.kA, 3), E.fmt(an.m0A, 3), E.fmt(an.dev, 2), E.fmt(an.mx[0], 3), E.fmt(an.mx[1], 3)) + '</p>';
    }

    qs('#auto').onclick = function () {
      B.cases.forEach(function (cc, i) { var t = st.times[i] = st.times[i] || []; while (t.length < B.runs) t.push(B.measure(cc, rng)); });
      B.cases.forEach(function (cc, i) { var r = rowFor(i); st.inputs['row' + i] = { tm: E.fixed(r.tMean, 4), T: E.fixed(r.T, 5), Y: E.fixed(r.Y, 6) }; });
      var an = analysis();
      st.inputs.kA = E.fixed(an.kA, 3); st.inputs.m0 = E.fixed(an.m0A, 4); st.inputs.mx5 = E.fixed(an.mx[0], 4); st.inputs.mx6 = E.fixed(an.mx[1], 4); st.inputs.dev = E.fixed(an.dev, 2);
      save(); screenLabSpring();
      setTimeout(function () { qs('#chkT').click(); qs('#chkE').click(); }, 0);
    };
    qs('#reset').onclick = function () {
      if (!confirm(L('Барлық өлшеулер мен енгізілген мәндер өшіріледі. Жалғастырамыз ба?'))) return;
      S.labs.spring = { times: {}, inputs: {}, finished: false }; save(); screenLabSpring();
    };
    drawTable(); drawGraph(); conclusion();
  }

  // ================= Экран: список лабораторных =================
  function screenLabs() {
    var h = topbar(L('Зертхана'), '#/') + '<h1>' + L('Виртуалды зертханалық жұмыстар') + '</h1><p class="muted small">' + L('Әр жұмыс методичка бойынша: өлшеу → кесте → график → қателіктер → нәтиже → бақылау сұрақтары.') + '</p><div class="grid">';
    C.labs.slice().sort(function (a, b) { return a.n - b.n; }).forEach(function (l) {
      var done = S.labs[l.id] && S.labs[l.id].finished;
      h += '<button class="card tile' + (l.ready ? '' : ' locked') + '" ' + (l.ready ? 'data-go="#/lab/' + l.id + '"' : 'disabled') + '><span class="ico">' + (done ? '✓' : l.n) + '</span><span class="body"><span class="small muted">' + L('№{0} · емтихан сұрағы {1}', l.n, l.examQuestion) + '</span><br><span class="name">' + esc(l.title) + '</span>' + (l.ready ? '' : ' <span class="badge">' + L('жақында') + '</span>') + '</span></button>';
    });
    app.innerHTML = h + '</div>';
  }

  // ================= Лабораторная: математический маятник =================
  function screenLabPendulum() {
    var LB = lab('pendulum'), M = E.LABS.pendulum;
    var st = S.labs.pendulum || (S.labs.pendulum = { times: {}, inputs: {}, slope: null, finished: false });
    var sel = st.sel || M.lengths[0];
    var rng = E.makeRng();
    var running = false, speed = 4;
    function key(Lm) { return String(Lm); }
    function times(Lm) { return st.times[key(Lm)] || []; }
    function rowsDone() { return M.lengths.filter(function (Lm) { return times(Lm).length >= M.runs; }); }
    function expectedRows() { return rowsDone().map(function (Lm) { return M.row(Lm, times(Lm)); }); }

    var h = topbar(L('Зертхана №{0}', LB.n), '#/labs');
    h += '<h1>' + esc(LB.title) + '</h1><p class="small muted">' + L('Емтихан сұрағы №{0} · {1}', LB.examQuestion, esc(LB.source)) + '</p>';
    h += '<details><summary>' + L('Мақсаты және қысқаша теория') + '</summary><p>' + L('<b>Мақсаты:</b> {0}', esc(LB.goal)) + '</p><p>' + esc(LB.theory) + '</p>' +
      LB.formulas.map(function (f) { return '<div class="formula">' + fx(f) + '</div>'; }).join('') + '</details>';
    // 1. Өлшеу
    h += '<section class="card"><h2 style="margin-top:0">' + L('1. Өлшеу') + '</h2><p class="small muted">' + L('Жіптің ұзындығын таңдаңыз да, «Жіберу» батырмасын басыңыз. Қондырғы {0} тербелістің уақытын өлшейді. Әр ұзындық үшін {1} рет қайталаңыз.', M.N, M.runs) + '</p>' +
      '<div class="seg" id="lens" role="group" aria-label="' + L('Жіптің ұзындығы') + '">' + M.lengths.map(function (Lm) {
        return '<button data-l="' + Lm + '" aria-pressed="' + (Lm === sel) + '">' + L('{0} см', Math.round(Lm * 100)) + '</button>';
      }).join('') + '</div><canvas id="lcv" style="margin-top:10px"></canvas>' +
      '<div class="row" style="margin-top:10px"><span class="display" id="disp">N = 0  t = ' + E.fixed(0, 3) + '</span><button class="btn primary" id="run">' + L('Жіберу ▶') + '</button>' +
      '<label class="row small"><input type="checkbox" id="fast" checked style="width:auto;min-height:0"> ' + L('жылдам (×4)') + '</label></div></section>';
    // 2. Кесте
    h += '<section class="card"><h2 style="margin-top:0">' + L('2. Өлшеу кестесі') + '</h2><p class="small muted">' + L('Әр жолға есептеңіз: ⟨t⟩ = (t₁+t₂+t₃)/3; T = ⟨t⟩/10; Y = T²/(4π²); g = 4π²l/T². Үтірмен немесе нүктемен жазуға болады.') + '</p>' +
      '<div class="tblwrap"><table><thead><tr><th>' + L('l, м') + '</th><th>' + L('t₁, с') + '</th><th>' + L('t₂, с') + '</th><th>' + L('t₃, с') + '</th><th>' + L('⟨t⟩, с') + '</th><th>' + L('T, с') + '</th><th>' + L('Y, с²') + '</th><th>' + L('g, м/с²') + '</th></tr></thead><tbody id="tb"></tbody></table></div>' +
      '<div class="row"><button class="btn primary" id="chkT">' + L('Кестені тексеру') + '</button></div><div id="fbT"></div></section>';
    // 3. График
    h += '<section class="card"><h2 style="margin-top:0">' + L('3. График Y(l)') + '</h2><p class="small muted">' + L('Нүктелер арқылы координата басынан өтетін түзу жүргізіңіз: графикті басып, жылжытыңыз. Түзудің көлбеуі 1/g-ға тең, сондықтан g = Δl/ΔY.') + '</p>' +
      '<canvas id="gcv"></canvas><p id="slopeTxt" class="small"></p><div class="ans"><label for="gG">' + L('g<sub>граф</sub> =') + '</label><input type="text" inputmode="decimal" id="gG"><span class="muted">' + L('м/с²') + '</span></div>' +
      '<div class="row"><button class="btn primary" id="chkG">' + L('Графикті тексеру') + '</button></div><div id="fbG"></div></section>';
    // 4. Қателіктер
    h += '<section class="card"><h2 style="margin-top:0">' + L('4. Қателіктер және нәтиже') + '</h2><p class="small muted">' + L('⟨g⟩ – g мәндерінің орташасы; Δgᵢ = |⟨g⟩ − gᵢ|; Δg = ΣΔgᵢ/n; ε = Δg/⟨g⟩·100 %.') + '</p>' +
      '<div class="ans"><label for="gM">⟨g⟩ =</label><input type="text" inputmode="decimal" id="gM"><span class="muted">' + L('м/с²') + '</span></div>' +
      '<div class="ans"><label for="dG">Δg =</label><input type="text" inputmode="decimal" id="dG"><span class="muted">' + L('м/с²') + '</span></div>' +
      '<div class="ans"><label for="eps">ε =</label><input type="text" inputmode="decimal" id="eps"><span class="muted">%</span></div>' +
      '<p><b>' + L('Нәтижені жазыңыз:') + '</b></p><div class="result">g = ( <input type="text" inputmode="decimal" id="r1" aria-label="' + L('орташа мән') + '"> ± <input type="text" inputmode="decimal" id="r2" aria-label="' + L('абсолютті қателік') + '"> ) ' + L('м/с²') + '</div>' +
      '<div class="row" style="margin-top:8px"><button class="btn primary" id="chkE">' + L('Тексеру') + '</button></div><div id="fbE"></div></section>';
    // 5. Қорытынды + бақылау
    h += '<section class="card"><h2 style="margin-top:0">' + L('5. Қорытынды') + '</h2><div id="concl" class="muted">' + L('Алдымен кесте мен қателіктерді толтырыңыз.') + '</div></section>';
    h += '<section class="card"><h2 style="margin-top:0">' + L('6. Бақылау сұрақтары') + '</h2>' + LB.control.map(function (c, i) {
      return '<details><summary>' + (i + 1) + '. ' + esc(c.q) + ' ' + badge(c.status) + '</summary><p>' + esc(c.a) + '</p></details>';
    }).join('') + '</section>';
    h += '<div class="row"><button class="btn" id="auto">' + L('Автотолтыру (тексеруге)') + '</button><button class="btn ghost" id="reset">' + L('Жұмысты басынан бастау') + '</button></div>' +
      '<p class="small muted">' + L('«Автотолтыру» барлық өлшеулерді жасап, дұрыс есептеулерді қояды — мұғалімге жұмысты тез көрсету үшін.') + '</p>';
    app.innerHTML = h;

    // --- Таблица ---
    var fields = ['tm', 'T', 'Y', 'g'];
    function drawTable() {
      qs('#tb').innerHTML = M.lengths.map(function (Lm) {
        var t = times(Lm), k = key(Lm);
        var cells = [0, 1, 2].map(function (i) { return '<td class="meas">' + (t[i] !== undefined ? E.fixed(t[i], 3) : '—') + '</td>'; }).join('');
        var inp = fields.map(function (f) {
          var v = (st.inputs[k] && st.inputs[k][f]) || '';
          return '<td><input type="text" inputmode="decimal" data-k="' + k + '" data-f="' + f + '" value="' + esc(v) + '" aria-label="' + f + ' l=' + k + '"' + (t.length < M.runs ? ' disabled' : '') + '></td>';
        }).join('');
        return '<tr class="' + (Lm === sel ? 'sel' : '') + '"><td><b>' + E.fmt(Lm) + '</b></td>' + cells + inp + '</tr>';
      }).join('');
      qsa('#tb input').forEach(function (inp) {
        inp.oninput = function () { var k = inp.dataset.k; (st.inputs[k] = st.inputs[k] || {})[inp.dataset.f] = inp.value; save(); };
      });
    }
    function checkTable() {
      var exp = {}, ok = 0, total = 0;
      expectedRows().forEach(function (r) { exp[key(r.L)] = r; });
      qsa('#tb input').forEach(function (inp) {
        var r = exp[inp.dataset.k]; if (!r) return;
        var f = inp.dataset.f, val = { tm: r.tMean, T: r.T, Y: r.Y, g: r.g }[f];
        var rel = { tm: 0.002, T: 0.004, Y: 0.02, g: 0.015 }[f];
        var good = E.check(inp.value, val, rel);
        inp.classList.remove('right', 'wrong'); inp.classList.add(good ? 'right' : 'wrong');
        total++; if (good) ok++;
      });
      var full = rowsDone().length === M.lengths.length;
      qs('#fbT').innerHTML = !total ? '<div class="feedback bad">' + L('Алдымен өлшеулерді жасаңыз (әр ұзындыққа 3 рет).') + '</div>'
        : '<div class="feedback ' + (ok === total && full ? 'ok' : 'bad') + '">' + L('Дұрыс: {0} / {1}{2}', ok, total, (full ? '' : ' ' + L('(барлық 5 ұзындықты өлшеңіз)'))) + '</div>';
      if (ok === total && full && !st.tableOk) { st.tableOk = true; save(); addXP(20); }
      drawGraph(); conclusion();
    }

    // --- Установка (canvas) ---
    var lc = qs('#lcv'), lcc = setupCanvas(lc, 260), anim = { th: 0 };
    function drawRig(th, Lm) {
      var ctx = lcc.ctx, W = lcc.w, H = lcc.h, col = colors();
      ctx.clearRect(0, 0, W, H);
      var x0 = W / 2, y0 = 24, scale = (H - 70) / 0.5;
      // штатив и линейка
      ctx.fillStyle = col.muted; ctx.fillRect(x0 - 90, 14, 180, 8); ctx.fillRect(x0 + 70, 14, 8, H - 30); ctx.fillRect(x0 + 30, H - 18, 90, 8);
      ctx.fillStyle = col.surface; ctx.fillRect(x0 + 82, y0, 22, 0.5 * scale + 10);
      ctx.strokeStyle = col.muted; ctx.fillStyle = col.text; ctx.font = '10px system-ui'; ctx.lineWidth = 1;
      for (var cm = 0; cm <= 50; cm += 5) {
        var y = y0 + cm / 100 * scale; ctx.beginPath(); ctx.moveTo(x0 + 82, y); ctx.lineTo(x0 + (cm % 10 ? 89 : 94), y); ctx.stroke();
        if (cm % 10 === 0) ctx.fillText(String(cm), x0 + 96, y + 3);
      }
      drawPendulum(ctx, x0, y0, Lm * scale, th, col, 9);
      ctx.fillStyle = col.bad; ctx.fillRect(x0 - 3, y0 + Lm * scale + 12, 6, 6); // датчик
    }
    drawRig(0, sel);
    function setDisp(n, t) { qs('#disp').textContent = 'N = ' + n + '  t = ' + E.fixed(t, 3); }

    qsa('#lens button').forEach(function (b) {
      b.onclick = function () {
        if (running) return;
        sel = +b.dataset.l; st.sel = sel; save();
        qsa('#lens button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        drawRig(0, sel); drawTable(); setDisp(0, 0);
      };
    });
    qs('#run').onclick = function () {
      if (running) return;
      if (times(sel).length >= M.runs) { toast(L('Бұл ұзындық үшін 3 өлшеу жасалды — басқа ұзындықты таңдаңыз')); return; }
      var tMeas = M.measure(sel, rng);          // «истинный» результат с шумом
      var Tm = tMeas / M.N, th0 = 6 * Math.PI / 180;
      running = true; this.disabled = true;
      speed = qs('#fast').checked ? 4 : 1;
      var start = null, btn = this;
      function step(ts) {
        if (!alive(lc)) return;
        if (!start) start = ts;
        var simT = Math.min(tMeas, (ts - start) / 1000 * speed);
        drawRig(th0 * Math.cos(2 * Math.PI * simT / Tm), sel);
        setDisp(Math.floor(simT / Tm + 1e-9), simT);
        if (simT < tMeas) return requestAnimationFrame(step);
        setDisp(M.N, tMeas);
        (st.times[key(sel)] = st.times[key(sel)] || []).push(tMeas); save();
        running = false; btn.disabled = false; drawTable(); drawGraph();
        if (rowsDone().length === M.lengths.length && times(sel).length === M.runs) toast(L('Барлық өлшеулер жасалды!'));
      }
      requestAnimationFrame(step);
    };

    // --- График Y(l) с перетаскиваемой прямой ---
    var gc = qs('#gcv'), gcc = setupCanvas(gc, 280);
    var view = { xmax: 0.55, ymax: 0.0575 };
    function toPx(x, y) { var p = 44, W = gcc.w, H = gcc.h; return [p + x / view.xmax * (W - p - 14), H - 30 - y / view.ymax * (H - 30 - 14)]; }
    function fromPx(px, py) { var p = 44, W = gcc.w, H = gcc.h; return [(px - p) / (W - p - 14) * view.xmax, (H - 30 - py) / (H - 30 - 14) * view.ymax]; }
    function drawGraph(showFit) {
      var ctx = gcc.ctx, W = gcc.w, H = gcc.h, col = colors();
      ctx.clearRect(0, 0, W, H);
      ctx.strokeStyle = col.line; ctx.fillStyle = col.muted; ctx.font = '11px system-ui'; ctx.lineWidth = 1;
      for (var x = 0; x <= 0.5001; x += 0.1) { var a = toPx(x, 0), b = toPx(x, view.ymax); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.fillText(E.fmt(x, 2), a[0] - 8, H - 14); }
      for (var y = 0; y <= 0.05001; y += 0.01) { var c1 = toPx(0, y), c2 = toPx(view.xmax, y); ctx.beginPath(); ctx.moveTo(c1[0], c1[1]); ctx.lineTo(c2[0], c2[1]); ctx.stroke(); ctx.fillText(E.fmt(y, 2), 4, c1[1] + 4); }
      ctx.fillStyle = col.text; ctx.fillText(L('l, м'), W - 34, H - 2); ctx.fillText(L('Y, с²'), 6, 12);
      var rows = expectedRows();
      rows.forEach(function (r) { var p = toPx(r.L, r.Y); ctx.fillStyle = col.accent; ctx.beginPath(); ctx.arc(p[0], p[1], 5, 0, 7); ctx.fill(); });
      if (st.slope) {
        var end = Math.min(view.xmax, view.ymax / st.slope), o = toPx(0, 0), e = toPx(end, st.slope * end);
        ctx.strokeStyle = col.bad; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(o[0], o[1]); ctx.lineTo(e[0], e[1]); ctx.stroke();
        qs('#slopeTxt').innerHTML = L('Сіздің түзуіңіз: көлбеу ΔY/Δl = {0} с²/м → g = Δl/ΔY = <b>{1}</b> м/с²', E.fmt(st.slope, 4), E.fmt(1 / st.slope, 3));
      } else qs('#slopeTxt').textContent = rows.length < 2 ? L('График үшін кемінде 2 ұзындықты өлшеңіз.') : L('Түзу жүргізу үшін графикті басыңыз.');
      if (showFit && rows.length >= 2) {
        var s = E.fitOrigin(rows.map(function (r) { return r.L; }), rows.map(function (r) { return r.Y; }));
        var en = Math.min(view.xmax, view.ymax / s), oo = toPx(0, 0), ee = toPx(en, s * en);
        ctx.setLineDash([6, 5]); ctx.strokeStyle = col.ok; ctx.beginPath(); ctx.moveTo(oo[0], oo[1]); ctx.lineTo(ee[0], ee[1]); ctx.stroke(); ctx.setLineDash([]);
      }
    }
    function pointer(e) {
      var r = gc.getBoundingClientRect(), d = fromPx(e.clientX - r.left, e.clientY - r.top);
      if (d[0] > 0.02 && d[1] > 0) { st.slope = d[1] / d[0]; save(); drawGraph(); }
    }
    var dragging = false;
    gc.addEventListener('pointerdown', function (e) { dragging = true; gc.setPointerCapture(e.pointerId); pointer(e); });
    gc.addEventListener('pointermove', function (e) { if (dragging) pointer(e); });
    gc.addEventListener('pointerup', function () { dragging = false; });
    qs('#chkG').onclick = function () {
      var rows = expectedRows();
      if (rows.length < 3) { qs('#fbG').innerHTML = '<div class="feedback bad">' + L('Кемінде 3 ұзындықты өлшеңіз.') + '</div>'; return; }
      var sFit = E.fitOrigin(rows.map(function (r) { return r.L; }), rows.map(function (r) { return r.Y; }));
      var lineOk = st.slope && Math.abs(st.slope - sFit) / sFit < 0.03;
      var gOk = E.check(qs('#gG').value, st.slope ? 1 / st.slope : 1 / sFit, 0.02);
      drawGraph(true);
      qs('#gG').classList.remove('right', 'wrong'); qs('#gG').classList.add(gOk ? 'right' : 'wrong');
      qs('#fbG').innerHTML = '<div class="feedback ' + (lineOk && gOk ? 'ok' : 'bad') + '">' +
        L('{0} Ең кіші квадраттар әдісі бойынша g = {1} м/с².{2}', (lineOk ? L('Түзу нүктелерге жақсы сәйкес келеді.') : L('Түзуді нүктелерге жақынырақ жүргізіңіз (жасыл үзік сызық – ең жақсы түзу).')), E.fmt(1 / sFit, 3), (gOk ? '' : ' ' + L('g<sub>граф</sub> мәнін өз түзуіңіз бойынша есептеңіз: g = Δl/ΔY.'))) + '</div>';
      st.inputs.gG = qs('#gG').value; save();
      if (lineOk && gOk && !st.graphOk) { st.graphOk = true; save(); addXP(20); }
    };

    // --- Погрешности ---
    ['gM', 'dG', 'eps', 'r1', 'r2', 'gG'].forEach(function (id) {
      var el = qs('#' + id); el.value = st.inputs[id] || '';
      el.addEventListener('input', function () { st.inputs[id] = el.value; save(); });
    });
    function summary() { var rows = expectedRows(); return rows.length === M.lengths.length ? M.summary(rows) : null; }
    qs('#chkE').onclick = function () {
      var sm = summary();
      if (!sm) { qs('#fbE').innerHTML = '<div class="feedback bad">' + L('Алдымен барлық 5 ұзындықты өлшеңіз.') + '</div>'; return; }
      var checks = [['gM', sm.gMean, 0.01, 0], ['dG', sm.dg, 0.1, 0.01], ['eps', sm.eps, 0.1, 0.3], ['r1', sm.gMean, 0.01, 0], ['r2', sm.dg, 0.1, 0.01]];
      var all = true;
      checks.forEach(function (c) { var el = qs('#' + c[0]), ok = E.check(el.value, c[1], c[2], c[3]); el.classList.remove('right', 'wrong'); el.classList.add(ok ? 'right' : 'wrong'); if (!ok) all = false; });
      qs('#fbE').innerHTML = '<div class="feedback ' + (all ? 'ok' : 'bad') + '">' + (all ? L('Барлығы дұрыс!') : L('Кейбір мәндер дұрыс емес. Есіңізде болсын: Δg – ауытқулардың орташасы, ε пайызбен.')) + '</div>';
      if (all && !st.errOk) { st.errOk = true; st.finished = true; save(); addXP(30); }
      conclusion();
    };
    function conclusion() {
      var sm = summary();
      if (!sm) return;
      var diff = Math.abs(sm.gMean - 9.8) / 9.8 * 100;
      qs('#concl').classList.remove('muted');
      qs('#concl').innerHTML = '<p>' + L('Үлгі қорытынды: «Жіптің 5 түрлі ұзындығы үшін 10 тербелістің уақыты 3 рет өлшенді. Есептелген еркін түсу үдеуі g = ({0} ± {1}) м/с², салыстырмалы қателік ε ≈ {2} %. Графиктік әдіс бойынша g ≈ {3} м/с². Нәтиже кестелік мәннен (9,8 м/с²) {4} %-ға ерекшеленеді. Y(l) тәуелділігі түзу сызықты — T = 2π√(l/g) формуласы тәжірибеде расталды.»', E.fmt(sm.gMean, 3), E.fmt(sm.dg, 2), E.fmt(sm.eps, 2), E.fmt(sm.gGraph, 3), E.fmt(diff, 2)) + '</p>';
    }

    // --- Автозаполнение для учителя ---
    qs('#auto').onclick = function () {
      M.lengths.forEach(function (Lm) { var t = st.times[key(Lm)] = st.times[key(Lm)] || []; while (t.length < M.runs) t.push(M.measure(Lm, rng)); });
      expectedRows().forEach(function (r) {
        st.inputs[key(r.L)] = { tm: E.fixed(r.tMean, 3), T: E.fixed(r.T, 4), Y: E.fixed(r.Y, 5), g: E.fixed(r.g, 3) };
      });
      var sm = summary();
      st.slope = sm.slope;
      st.inputs.gG = E.fixed(sm.gGraph, 2); st.inputs.gM = E.fixed(sm.gMean, 3); st.inputs.dG = E.fixed(sm.dg, 3);
      st.inputs.eps = E.fixed(sm.eps, 2); st.inputs.r1 = E.fixed(sm.gMean, 2); st.inputs.r2 = E.fixed(sm.dg, 2);
      save(); screenLabPendulum();
      setTimeout(function () { qs('#chkT').click(); qs('#chkG').click(); qs('#chkE').click(); }, 0);
    };
    qs('#reset').onclick = function () {
      if (!confirm(L('Барлық өлшеулер мен енгізілген мәндер өшіріледі. Жалғастырамыз ба?'))) return;
      S.labs.pendulum = { times: {}, inputs: {}, slope: null, finished: false }; save(); screenLabPendulum();
    };
    qs('#chkT').onclick = checkTable;
    drawTable(); drawGraph(); conclusion();
  }

  // ================= Экран: Емтихан =================
  function screenExam() {
    var theory = C.questions.filter(function (q) { return q.n <= 44 && hasAnswer(q); });
    var labs = C.questions.filter(function (q) { return q.n >= 45 && hasAnswer(q); });
    var h = topbar(L('Емтихан'), '#/') + '<h1>' + L('Емтихан режимі') + '</h1>' +
      '<div class="card"><p>' + L('Кездейсоқ билет беріледі. Әр сұраққа <b>дауыстап</b> жауап беріңіз (1–2 минут), сосын эталонды ашып, айтқан кілт сөздерді белгілеңіз. Соңында болжамды балл шығады (стипендия шегі – 70).') + '</p>' +
      '<p class="small muted">' + L('Қазір дайын: {0} теориялық және {1} зертханалық сұрақ{2}.', theory.length, labs.length, (theory.length < 44 || labs.length < 10 ? ' ' + L('(қалғандары дайындалуда)') : ' ' + L('– барлығы'))) + '</p>' +
      '<div class="ctrl"><div><label for="ew">' + L('Әлем') + '</label><select id="ew"><option value="0">' + L('Барлық әлемдер') + '</option>' +
      C.worlds.filter(function (w) { return w.ready; }).map(function (w) { return '<option value="' + w.id + '">' + w.id + '. ' + esc(w.title) + '</option>'; }).join('') +
      '</select></div><div><label for="en">' + L('Билет құрамы') + '</label><select id="en"><option value="2-1">' + L('2 теория + 1 зертхана') + '</option><option value="3-0">' + L('3 теория') + '</option><option value="1-0">' + L('1 сұрақ (жылдам)') + '</option></select></div></div>' +
      '<button class="btn primary block" id="start">' + L('Билет алу') + '</button></div>';
    if (S.exams.length) {
      h += '<h2>' + L('Соңғы нәтижелер') + '</h2><div class="card">' + S.exams.slice(-5).reverse().map(function (e) {
        return '<div class="row" style="justify-content:space-between"><span>' + esc(e.date) + ' · №' + e.qs.join(', №') + '</span><b style="color:' + (e.score >= 70 ? 'var(--ok)' : 'var(--bad)') + '">' + e.score + '</b></div>';
      }).join('') + '</div>';
    }
    app.innerHTML = h;
    qs('#start').onclick = function () {
      var wf = +qs('#ew').value, comp = qs('#en').value.split('-').map(Number);
      var tp = theory.filter(function (q) { return !wf || q.world === wf; });
      var lp = labs.filter(function (q) { return !wf || q.world === wf; });
      // слабые вопросы выпадают чаще: вес = 1 + (100 − последний балл)/50
      function pickW(pool, n) {
        var out = [], p = pool.slice();
        while (out.length < n && p.length) {
          var ws = p.map(function (q) { return 1 + (100 - (S.examScores[q.n] === undefined ? 50 : S.examScores[q.n])) / 50; });
          var tot = ws.reduce(function (a, b) { return a + b; }, 0), r = rngUI.next() * tot, k = 0;
          while (r > ws[k]) { r -= ws[k]; k++; }
          out.push(p.splice(Math.min(k, p.length - 1), 1)[0]);
        }
        return out;
      }
      var ticket = pickW(tp, comp[0]).concat(pickW(lp.length ? lp : [], comp[1]));
      if (!ticket.length) { toast(L('Бұл әлемде дайын сұрақ жоқ')); return; }
      examTicket(ticket);
    };
  }
  var CRITERIA = [L('Анықтаманы дұрыс айттым'), L('Формулаларды жазып/айтып түсіндірдім'), L('Мысал келтірдім'), L('Жауап логикалық ретпен құрылды')];
  function examTicket(ticket) {
    var i = 0, scores = [];
    function show() {
      if (i >= ticket.length) return result();
      var q = ticket[i];
      var h = topbar(L('Билет'), '#/exam') + '<div class="row" style="justify-content:space-between"><span class="small muted">' + L('Сұрақ {0} / {1}', (i + 1), ticket.length) + '</span><span class="pill" id="timer">0:00</span></div>' +
        '<section class="card"><h1>№' + q.n + '. ' + esc(q.title) + '</h1>' + badge(q.status) +
        '<p class="muted">' + L('Ойланып, дауыстап жауап беріңіз. Дайын болғанда эталонды ашыңыз.') + '</p>' +
        (TUTOR_ENABLED ? '<details id="wr"><summary>' + L('🤖 Немесе жауапты жазып, ЖИ-тәлімгерге тексертіңіз') + '</summary><textarea id="wans" rows="6" maxlength="4000" aria-label="' + L('Жазбаша жауап') + '" placeholder="' + L('Жауабыңызды осында жазыңыз…') + '"></textarea>' +
        '<button class="btn" id="grade" style="margin-top:6px">' + L('ЖИ тексерсін') + '</button><div id="gres" aria-live="polite"></div></details>' : '') +
        '<button class="btn primary block" id="reveal">' + L('Эталонды көрсету') + '</button><div id="ref"></div></section>';
      app.innerHTML = h;
      var ai = null; // оценка ИИ за письменный ответ (если была)
      if (TUTOR_ENABLED) qs('#grade').onclick = function () {
        var txt = qs('#wans').value.trim(), b = this;
        if (txt.length < 20) { toast(L('Жауап тым қысқа')); return; }
        b.disabled = true; qs('#gres').innerHTML = '<p class="muted small">' + L('ЖИ-тәлімгер тексеріп жатыр…') + '</p>';
        askTutor('exam_grade', { topic: '№' + q.n + '. ' + q.title, reference: q.answer, keywords: q.keywords,
          formulas: (q.formulas || []).map(function (f) { return f.f + ' — ' + f.d; }), student: txt }).then(function (j) {
          var r = j.result; ai = r;
          qs('#gres').innerHTML = '<div class="tutorans"><p><b>' + L('ЖИ бағасы: {0} / 100', r.score) + '</b></p>' +
            (r.covered.length ? '<p>' + L('✓ Айтылған: {0}', r.covered.map(esc).join(' · ')) + '</p>' : '') +
            (r.missing.length ? '<p>' + L('✗ Жетіспейді: {0}', r.missing.map(esc).join(' · ')) + '</p>' : '') +
            '<p>' + tutorText(r.feedback) + '</p></div><p class="small muted">' + L('ЖИ бағасы — болжам; мұғалімнің бағасы басқаша болуы мүмкін.') + '</p>';
          b.disabled = false;
        }, function (e) {
          qs('#gres').innerHTML = '<p class="small muted">' + (e.message === 'offline' ? TUTOR_OFF : L('ЖИ-тәлімгер қазір жауап бере алмады: {0}', esc(e.message))) + '</p>';
          b.disabled = false;
        });
      };
      var t0 = Date.now(), tm = setInterval(function () {
        var el = document.getElementById('timer'); if (!el) return clearInterval(tm);
        var s = Math.floor((Date.now() - t0) / 1000); el.textContent = Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2);
      }, 1000);
      qs('#reveal').onclick = function () {
        clearInterval(tm); this.remove();
        if (ai && qs('#wr')) qs('#wr').open = false;
        var items = q.keywords.concat(CRITERIA);
        qs('#ref').innerHTML = '<h2>' + L('Айтқан кілт сөздерді белгілеңіз') + '</h2>' + items.map(function (k, j) {
          return '<label class="chk"><input type="checkbox" data-j="' + j + '"' + (ai && ai.covered.indexOf(k) >= 0 ? ' checked' : '') + '> <span' + (j >= q.keywords.length ? ' class="muted"' : '') + '>' + esc(k) + '</span></label>';
        }).join('') + '<details><summary>' + L('Эталон жауап') + '</summary><p>' + esc(q.answer) + '</p>' + (q.formulas || []).map(function (f) { return '<div class="formula">' + fx(f.f) + '<span class="d">' + esc(f.d) + '</span></div>'; }).join('') + '</details>' +
          '<button class="btn primary block" id="nextq">' + (i < ticket.length - 1 ? L('Келесі сұрақ') : L('Нәтижені көру')) + '</button>';
        qs('#nextq').onclick = function () {
          var boxes = qsa('#ref input[type=checkbox]'), got = boxes.filter(function (b) { return b.checked; }).length;
          var sc = ai ? ai.score : Math.round(got / boxes.length * 100);
          scores.push(sc); S.examScores[q.n] = sc;
          // оценка ответа — «мягкое» наблюдение для модели BKT (60 баллов = 0,6)
          if (q.n <= 44) AI.observe(S.bkt, 'q' + q.n, sc / 100, AI.guessFor('exam'), 'exam');
          save();
          i++; show();
        };
      };
    }
    function result() {
      var total = Math.round(avg(scores));
      var d = new Date();
      S.exams.push({ date: d.getDate() + '.' + (d.getMonth() + 1) + '.' + d.getFullYear(), qs: ticket.map(function (q) { return q.n; }), score: total });
      if (S.exams.length > 50) S.exams.shift();
      save(); addXP(30);
      app.innerHTML = topbar(L('Нәтиже'), '#/exam') + '<section class="card" style="text-align:center"><p class="muted">' + L('Болжамды балл') + '</p><h1 style="font-size:3rem;margin:0;color:' + (total >= 70 ? 'var(--ok)' : 'var(--bad)') + '">' + total + '</h1>' +
        '<p>' + (total >= 70 ? L('Стипендия шегінен (70) жоғары. Жарайсыз!') : L('70-тен төмен — осы сұрақтарды қайталаңыз.')) + '</p></section><div class="card">' +
        ticket.map(function (q, k) { return '<div class="scorerow"><button class="btn ghost" data-go="#/q/' + q.id + '">№' + q.n + ' ' + esc(q.title) + '</button><b style="color:' + (scores[k] >= 70 ? 'var(--ok)' : 'var(--bad)') + '">' + scores[k] + '</b></div>'; }).join('') +
        '</div><p class="small muted">' + L('Балл – өзіңіз белгілеген кілт сөздер мен критерийлердің үлесі (жазбаша жауап болса – ЖИ бағасы). Бұл нақты баға емес, дайындықты бақылау құралы.') + '</p><div class="row"><button class="btn primary" data-go="#/exam">' + L('Тағы билет') + '</button><button class="btn" data-go="#/">' + L('Басты бет') + '</button></div>';
    }
    show();
  }

  // ================= Экран: повторение =================
  function screenReview() {
    var due = dueItems();
    var weak = Object.keys(S.examScores).filter(function (n) { return S.examScores[n] < 70; }).map(function (n) { return QN[n]; });
    var h = topbar(L('Қайталау'), '#/') + '<h1>' + L('Қайталау') + '</h1><div class="card"><p>' + L('Қате жауап берген тапсырмалар Лейтнер қораптары бойынша қайталанады: қате → бірден, дұрыс → 1, 3, 7, 14 күннен кейін.') + '</p>' +
      '<p>' + L('<b>{0}</b> тапсырма қайталауды күтуде.', due.length) + '</p>' + (due.length ? '<button class="btn primary" data-go="#/review/go">' + L('Қайталауды бастау') + '</button>' : '') + '</div>';
    if (weak.length) h += '<h2>' + L('Емтиханда 70-тен төмен бағаланған сұрақтар') + '</h2><div class="grid">' + weak.map(function (q) {
      return '<button class="card tile" data-go="#/q/' + q.id + '"><span class="ico">' + S.examScores[q.n] + '</span><span class="body"><span class="name">№' + q.n + '. ' + esc(q.title) + '</span></span></button>';
    }).join('') + '</div>';
    app.innerHTML = h;
  }

  // ================= Экран: статистика =================
  function screenStats() {
    var h = topbar(L('Статистика'), '#/') + '<h1>' + L('Статистика') + '</h1><div class="card kv"><span>XP: <b>' + S.xp + '</b></span><span>' + L('Серия: <b>{0}</b> күн', (S.streak.count || 0)) + '</span>' +
      '<span>' + L('Шешілген есеп түрлері: <b>{0}</b>', Object.keys(S.probs).length) + '</span><span>' + L('Емтихан билеттері: <b>{0}</b>', S.exams.length) + '</span>' +
      '<span>' + L('Зертханалар: <b>{0} / 6</b>', Object.keys(S.labs).filter(function (k) { return S.labs[k].finished; }).length) + '</span></div>';
    h += '<h2>' + L('Әлемдер бойынша дайындық') + '</h2><div class="card">' + C.worlds.map(function (w) {
      return '<div style="margin:8px 0"><div class="row" style="justify-content:space-between"><span>' + w.id + '. ' + esc(w.title) + '</span><b>' + (w.ready ? pct(worldReadiness(w)) + '%' : '—') + '</b></div>' + bar(worldReadiness(w)) + '</div>';
    }).join('') + '</div>';
    var weak = Object.keys(S.qstat).map(function (n) { var s = S.qstat[n]; return { n: +n, w: s.w, r: s.r, rate: s.w / (s.r + s.w) }; })
      .filter(function (x) { return x.w > 0; }).sort(function (a, b) { return b.rate - a.rate || b.w - a.w; }).slice(0, 8);
    h += '<h2>' + L('Әлсіз тұстар (тест қателері бойынша)') + '</h2>';
    h += weak.length ? '<div class="grid">' + weak.map(function (x) {
      var q = QN[x.n];
      return '<button class="card tile" data-go="#/q/' + q.id + '"><span class="ico" style="color:var(--bad)">' + Math.round(x.rate * 100) + '%</span><span class="body"><span class="name">№' + q.n + '. ' + esc(q.title) + '</span><br><span class="small muted">' + L('қате: {0}, дұрыс: {1}', x.w, x.r) + '</span></span></button>';
    }).join('') + '</div>' : '<p class="muted">' + L('Әзірге қате жоқ — алдымен тест өтіңіз.') + '</p>';
    app.innerHTML = h;
  }

  // ================= Экран: глоссарий =================
  function screenGlossary() {
    var h = topbar(L('Глоссарий'), '#/') + '<h1>' + L('Глоссарий') + '</h1><input type="text" id="gq" placeholder="' + L('Іздеу… / Поиск…') + '" aria-label="' + L('Іздеу') + '"><div id="gl"></div>';
    app.innerHTML = h;
    function draw() {
      var s = qs('#gq').value.toLowerCase();
      // поиск по всем терминам (kk, ru, en) и определению
      qs('#gl').innerHTML = C.glossary.filter(function (g) { return !s || (g.term + ' ' + g.ru + ' ' + (g.en || '') + ' ' + g.def).toLowerCase().indexOf(s) >= 0; }).map(function (g) {
        // порядок терминов зависит от языка: сначала термин на языке интерфейса
        var head = I18N.lang === 'ru' ? '<b>' + esc(g.ru) + '</b> <span class="muted">— ' + esc(g.term) + '</span>'
          : I18N.lang === 'en' && g.en ? '<b>' + esc(g.en) + '</b> <span class="muted">— ' + esc(g.term) + ' · ' + esc(g.ru) + '</span>'
          : '<b>' + esc(g.term) + '</b> <span class="muted">— ' + esc(g.ru) + '</span>';
        return '<div class="card">' + head + '<br>' + esc(g.def) + '</div>';
      }).join('') || '<p class="muted">' + L('Табылмады.') + '</p>';
    }
    qs('#gq').oninput = draw; draw();
  }

  // ================= Экран: настройки =================
  function screenSettings() {
    var h = topbar(L('Баптаулар'), '#/') + '<h1>' + L('Баптаулар') + '</h1>' +
      '<section class="card"><h2 style="margin-top:0">' + L('Тіл / Язык / Language') + '</h2><div class="seg" role="group" aria-label="' + L('Тіл / Язык / Language') + '">' +
      I18N.LANGS.map(function (l) { return '<button data-lang="' + l.code + '" lang="' + l.code + '" aria-pressed="' + (I18N.lang === l.code) + '">' + esc(l.name) + '</button>'; }).join('') + '</div></section>' +
      '<section class="card"><h2 style="margin-top:0">' + L('Түс режимі') + '</h2><div class="seg" role="group" aria-label="' + L('Түс режимі') + '">' +
      [['auto', L('Жүйелік')], ['light', L('Жарық')], ['dark', L('Қараңғы')]].map(function (t) { return '<button data-t="' + t[0] + '" aria-pressed="' + (S.theme === t[0]) + '">' + t[1] + '</button>'; }).join('') + '</div></section>' +
      (TUTOR_ENABLED ? '<section class="card"><h2 style="margin-top:0">' + L('🤖 ЖИ-тәлімгер') + '</h2><p class="small muted">' + L('ЖИ-тәлімгер интернет арқылы тіл моделіне (Claude) жүгінеді. Серверге тек тапсырма мәтіні мен сіздің жауабыңыз жіберіледі — аты-жөн, прогресс, жеке деректер жіберілмейді.') + '</p>' +
      '<label for="turl">' + L('Сервер мекенжайы') + '</label><input type="text" id="turl" placeholder="http://localhost:8787" value="' + esc(S.tutorUrl) + '" autocomplete="off">' +
      '<p class="small muted">' + L('Бос қалдырсаңыз: бет серверден ашылса — сол сервер қолданылады.') + '</p>' +
      '<div class="row"><button class="btn" id="tsave">' + L('Сақтау және тексеру') + '</button><span id="tstat" class="small"></span></div></section>' : '') +
      '<section class="card"><h2 style="margin-top:0">' + L('Прогресті сақтау') + '</h2><p class="small muted">' + L('Прогресс тек осы браузерде сақталады. Басқа құрылғыға көшіру үшін мәтінді көшіріп, сол жерде «Импорттау» басыңыз.') + '</p>' +
      '<textarea id="ex" rows="4" aria-label="' + L('Прогресс мәтіні') + '"></textarea><div class="row" style="margin-top:8px"><button class="btn" id="exp">' + L('Экспорттау') + '</button><button class="btn" id="cp">' + L('Көшіру') + '</button><button class="btn" id="imp">' + L('Импорттау') + '</button></div></section>' +
      '<section class="card"><h2 style="margin-top:0">' + L('Прогресті тазалау') + '</h2><p class="small muted">' + L('Барлық XP, жұлдыздар, зертхана өлшеулері өшіріледі.') + '</p><button class="btn" id="rst" style="color:var(--bad)">' + L('Прогресті тазалау') + '</button></section>' +
      '<p class="small muted">' + L('Нұсқа: {0}. Интернет, тіркелу және аналитика жоқ.', esc(C.meta.version)) + '</p>';
    app.innerHTML = h;
    qsa('[data-lang]').forEach(function (b) { b.onclick = function () { if (b.dataset.lang !== I18N.lang) I18N.setLang(b.dataset.lang); }; });
    qsa('[data-t]').forEach(function (b) { b.onclick = function () { S.theme = b.dataset.t; save(); applyTheme(); screenSettings(); }; });
    function showTutor(on) {
      var st = qs('#tstat'); if (!st) return;
      st.innerHTML = on ? '<span style="color:var(--ok)">' + L('● қосылған{0}', (tutor.info && tutor.info.mock ? ' ' + L('(демо-режим, кілтсіз)') : '')) + '</span>' : '<span style="color:var(--bad)">' + L('● қосылмаған') + '</span>';
    }
    if (TUTOR_ENABLED) {
      qs('#tsave').onclick = function () { S.tutorUrl = qs('#turl').value.trim(); save(); qs('#tstat').textContent = L('тексеру…'); tutorCheck(true).then(showTutor); };
      tutorCheck().then(showTutor);
    }
    qs('#exp').onclick = function () { qs('#ex').value = btoa(unescape(encodeURIComponent(JSON.stringify(S)))); };
    qs('#cp').onclick = function () {
      if (!qs('#ex').value) qs('#exp').click();
      qs('#ex').select();
      try { navigator.clipboard.writeText(qs('#ex').value).then(function () { toast(L('Көшірілді')); }, function () { document.execCommand('copy'); toast(L('Көшірілді')); }); }
      catch (e) { document.execCommand('copy'); toast(L('Көшірілді')); }
    };
    qs('#imp').onclick = function () {
      try {
        var data = JSON.parse(decodeURIComponent(escape(atob(qs('#ex').value.trim()))));
        if (typeof data !== 'object' || data.xp === undefined) throw new Error('bad');
        if (!confirm(L('Қазіргі прогресс импортталған прогреспен ауыстырылады. Жалғастырамыз ба?'))) return;
        S = seedBkt(Object.assign(defaults(), data, data.bkt ? {} : { bkt: null })); save(); applyTheme(); toast(L('Импортталды')); screenSettings();
      } catch (e) { toast(L('Қате мәтін')); }
    };
    qs('#rst').onclick = function () {
      if (!confirm(L('Барлық прогресс өшіріледі. Сенімдісіз бе?'))) return;
      S = defaults(); save(); applyTheme(); toast(L('Тазаланды')); screenSettings();
    };
  }

  // ================= Маршрутизатор =================
  function render() {
    var parts = (location.hash || '#/').slice(2).split('/');
    window.scrollTo(0, 0);
    switch (parts[0]) {
      case '': return screenHome();
      case 'w': return screenWorld(parts[1], parts[2]);
      case 'q': return screenQuestion(parts[1]);
      case 'quiz': return screenQuiz(parts[1], parts[2]);
      case 'p': return screenProblem(parts[1]);
      case 'labs': return screenLabs();
      case 'lab': return parts[1] === 'pendulum' ? screenLabPendulum() : parts[1] === 'atwood' ? screenLabAtwood() :
        parts[1] === 'friction' ? screenLabFriction() : parts[1] === 'nofriction' ? screenLabNoFriction() :
        parts[1] === 'ball' ? screenLabBall() : parts[1] === 'spring' ? screenLabSpring() : screenLabs();
      case 'exam': return screenExam();
      case 'review': return parts[1] === 'go' ? screenQuiz(null, null, true) : screenReview();
      case 'stats': return screenStats();
      case 'ai': return parts[1] === 'train' ? screenQuiz(null, null, 'ai') : screenAI();
      case 'glossary': return screenGlossary();
      case 'settings': return screenSettings();
      default: return screenHome();
    }
  }
  window.addEventListener('hashchange', render);
  render();
})();
