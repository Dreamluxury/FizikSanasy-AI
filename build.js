// Сборка: вшивает styles.css, i18n.js, content.js, explain.js, lang/*.js, engine.js, ai.js, app.js в один index.html.
// Запуск: node build.js  (из папки game)
const fs = require('fs');
const path = require('path');
const dir = __dirname;
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
// '</script' внутри кода сломал бы страницу — экранируем
const safe = (s) => s.replace(/<\/script/gi, '<\\/script');

// все файлы переводов из папки lang (по алфавиту), затем применение выбранного языка
const langFiles = fs.readdirSync(path.join(dir, 'lang')).filter((f) => f.endsWith('.js')).sort();
const LANG = langFiles.map((f) => '// ---- lang/' + f + ' ----\n' + read(path.join('lang', f))).join('\n') + '\nI18N.apply();\n';

let html = read('app.src.html');
const parts = { CSS: read('styles.css'), I18N: safe(read('i18n.js')), CONTENT: safe(read('content.js')), EXPLAIN: safe(read('explain.js')), LANG: safe(LANG), ENGINE: safe(read('engine.js')), AI: safe(read('ai.js')), APP: safe(read('app.js')) };
for (const [k, v] of Object.entries(parts)) {
  const mark = '/*@' + k + '*/';
  if (!html.includes(mark)) throw new Error('Нет метки ' + mark);
  html = html.split(mark).join(v); // split/join не трогает символы $ (в отличие от replace)
}
fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');
console.log('index.html собран: ' + Math.round(html.length / 1024) + ' КБ (переводов: ' + langFiles.length + ' файлов)');
