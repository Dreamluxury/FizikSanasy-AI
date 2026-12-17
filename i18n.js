/* Механика — языки интерфейса (kk — исходный, ru, en).
   Как устроено:
   1) L('казахский текст {0} ...', a) — функция перевода. Ключ = исходная казахская строка.
      Перевод берётся из словаря lang/ui.<язык>.js; если его нет — показывается казахский текст.
      {0}, {1}, … — места для чисел/вставок (в переводе их можно переставлять).
   2) Учебный контент (CONTENT, EXPLAIN) переводится копиями в lang/content.*.<язык>.js и lang/explain.*.<язык>.js:
      после загрузки строки из копии кладутся поверх казахских (I18N.apply()).
   Язык хранится в localStorage ('mech_lang'); смена языка перезагружает страницу. */
(function (root) {
  'use strict';
  var LANGS = [
    { code: 'kk', name: 'Қазақша' },
    { code: 'ru', name: 'Русский' },
    { code: 'en', name: 'English' }
  ];
  var KEY = 'mech_lang';
  var lang = 'kk';
  try { var s = root.localStorage && root.localStorage.getItem(KEY); if (s) lang = s; } catch (e) { }
  if (!LANGS.some(function (l) { return l.code === lang; })) lang = 'kk';

  var DICT = { ru: {}, en: {} };
  var CONTENT_TR = { ru: [], en: [] };
  var EXPLAIN_TR = { ru: {}, en: {} };

  // Подстановка {0}, {1}, … (только если переданы аргументы)
  function subst(t, args) {
    if (args.length < 2) return t;
    return t.replace(/\{(\d)\}/g, function (m, i) { var v = args[+i + 1]; return v === undefined ? m : String(v); });
  }
  function L(s) {
    var d = DICT[lang];
    var t = d && Object.prototype.hasOwnProperty.call(d, s) ? d[s] : s;
    return subst(t, arguments);
  }

  // Поля, которые НЕ переводятся (служебные)
  var SKIP = { id: 1, type: 1, status: 1, lang: 1, icon: 1, kind: 1, key: 1, lab: 1, version: 1 };

  // Наложение строк перевода tr поверх оригинала o (на месте). Массивы объектов с id — по id, иначе по индексу.
  function overlay(o, tr) {
    if (Array.isArray(o) && Array.isArray(tr)) {
      var byId = o.length && o[0] && typeof o[0] === 'object' && o[0].id !== undefined;
      for (var i = 0; i < tr.length; i++) {
        var t = tr[i], j = i;
        if (byId && t && typeof t === 'object' && t.id !== undefined) {
          j = -1;
          for (var k = 0; k < o.length; k++) if (o[k] && o[k].id === t.id) { j = k; break; }
          if (j < 0) continue;
        }
        if (j >= o.length) continue;
        if (typeof o[j] === 'string' && typeof t === 'string') o[j] = t;
        else if (o[j] && typeof o[j] === 'object') overlay(o[j], t);
      }
      return;
    }
    if (!o || typeof o !== 'object' || !tr || typeof tr !== 'object') return;
    for (var key in tr) {
      if (!Object.prototype.hasOwnProperty.call(tr, key) || SKIP[key]) continue;
      var v = tr[key];
      if (typeof v === 'string') {
        if (o[key] === undefined || typeof o[key] === 'string') o[key] = v; // новые поля (например glossary[].en) тоже добавляем
      } else if (v && typeof v === 'object' && o[key] && typeof o[key] === 'object') overlay(o[key], v);
    }
  }

  var api = {
    LANGS: LANGS,
    lang: lang,
    L: L,
    dict: DICT,
    // словарь интерфейса: I18N.add('ru', { 'казахский': 'русский', … })
    add: function (code, map) { if (!DICT[code]) return; for (var k in map) if (Object.prototype.hasOwnProperty.call(map, k)) DICT[code][k] = map[k]; },
    // учебный контент: I18N.content('ru', { questions: [ … копия с переводом … ] })
    content: function (code, part) { if (CONTENT_TR[code]) CONTENT_TR[code].push(part); },
    // разборы тестов: I18N.explain('ru', { 'w6-1': { full, where, why: [] }, … })
    explain: function (code, part) { if (!EXPLAIN_TR[code]) return; for (var k in part) if (Object.prototype.hasOwnProperty.call(part, k)) EXPLAIN_TR[code][k] = part[k]; },
    contentParts: CONTENT_TR,
    explainParts: EXPLAIN_TR,
    overlay: overlay,
    // применить перевод к window.CONTENT и window.EXPLAIN (вызывается один раз до запуска движка и интерфейса)
    apply: function (code) {
      code = code || lang;
      if (code === 'kk') return;
      if (root.CONTENT) CONTENT_TR[code].forEach(function (part) { overlay(root.CONTENT, part); });
      if (root.EXPLAIN) overlay(root.EXPLAIN, EXPLAIN_TR[code]);
      if (root.CONTENT && root.CONTENT.meta) root.CONTENT.meta.lang = code;
      if (root.document) {
        root.document.documentElement.lang = code;
      }
    },
    setLang: function (code) {
      try { root.localStorage.setItem(KEY, code); } catch (e) { }
      if (root.location) root.location.reload();
    }
  };
  root.I18N = api;
  root.L = L;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
