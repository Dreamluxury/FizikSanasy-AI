# FizikSanasy AI

**▶ Open / Ашу / Открыть: https://dreamluxury.github.io/FizikSanasy-AI/**

Scan the QR code or open the link — no installation, no sign-up, works in any modern browser (phone or PC).

---

## English

An interactive study game for the university **Mechanics** course (1st year, Physics & Informatics teacher program).

- **8 worlds** by topic: kinematics, dynamics, conservation laws, rotation and rigid body, statics and deformation, oscillations and waves, fluid mechanics, non-inertial frames and special relativity.
- **Theory questions**, quizzes and generated numeric problems (each attempt has new numbers).
- **Simulations** for the topics and **6 virtual lab works** (Atwood machine, pendulum, spring, inclined plane with and without friction, ball on a plane).
- **Exam mode** and spaced repetition (Leitner boxes), statistics and progress.
- **AI advisor (offline):** Bayesian Knowledge Tracing estimates how well each topic is mastered and picks what to train next. It runs entirely in the browser — no data leaves the device.
- **3 languages:** Қазақша / Русский / English (switch on the home screen or in Settings). Translations are machine-made and not yet proofread by a native speaker.

Progress is stored only in your browser (`localStorage`). Nothing is sent to any server.

## Русский

Интерактивная учебная игра по курсу **«Механика»** (1 курс, будущие учителя физики и информатики).

- **8 миров** по темам: кинематика, динамика, законы сохранения, вращение и твёрдое тело, статика и деформация, колебания и волны, механика жидкостей, неинерциальные системы и СТО.
- Теоретические вопросы, тесты и задачи с генерацией чисел (при каждой попытке числа новые).
- **Симуляции** по темам и **6 виртуальных лабораторных** (машина Атвуда, маятник, пружина, наклонная плоскость с трением и без, шар на плоскости).
- Режим «Экзамен», повторение по системе Лейтнера, статистика.
- **ИИ-советчик (офлайн):** байесовское отслеживание знаний (BKT) оценивает, насколько освоена каждая тема, и подбирает, что тренировать дальше. Работает целиком в браузере, данные никуда не отправляются.
- **3 языка:** қазақша / русский / English. Переводы машинные, носителем не вычитаны.

Прогресс хранится только в вашем браузере (`localStorage`).

## Қазақша

**«Механика»** курсы бойынша интерактивті оқу ойыны (1 курс, физика және информатика мұғалімдерін даярлау бағдарламасы).

- Тақырып бойынша **8 әлем**: кинематика, динамика, сақталу заңдары, айналмалы қозғалыс және қатты дене, статика және деформация, тербелістер мен толқындар, сұйықтар механикасы, инерциалды емес жүйелер және арнайы салыстырмалылық теориясы.
- Теориялық сұрақтар, тесттер және сандары өзгеріп отыратын есептер.
- Тақырыптар бойынша **симуляциялар** және **6 виртуалды зертханалық жұмыс**.
- «Емтихан» режимі, қайталау (Лейтнер жүйесі), статистика.
- **ЖИ-кеңесші (офлайн):** Байес әдісімен білімді бақылау (BKT) әр тақырыптың меңгерілуін бағалап, келесі жаттығуды ұсынады. Барлығы браузерде жұмыс істейді, деректер ешқайда жіберілмейді.
- **3 тіл:** қазақша / русский / English.

Прогресс тек сіздің браузеріңізде сақталады (`localStorage`).

---

## For developers

`index.html` is a single self-contained file (all scripts, styles and three languages are inlined, no network requests). It is built from the sources in this repository:

```
node build.js          # builds index.html from the source files
node tests/engine.test.js
node tests/ai.test.js
node tests/explain.test.js
node tests/i18n.test.js
```

| File | Purpose |
|---|---|
| `content.js` | questions, quizzes, glossary, labs (Kazakh, editable without code) |
| `explain.js` | full explanations for every quiz |
| `engine.js` | problem generators and lab physics |
| `ai.js` | Bayesian Knowledge Tracing (the AI advisor) |
| `app.js`, `styles.css`, `app.src.html` | interface |
| `i18n.js`, `lang/` | Kazakh / Russian / English layer |
| `tests/` | automated checks (Node.js) |

## Author

University project for the course "Mechanics". Author: G. Arnur <!-- имя автора / автордың аты -->
