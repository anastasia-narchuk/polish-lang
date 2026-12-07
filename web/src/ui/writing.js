// "Письмо" (TZ 3, stage 1): Akapit and Egzamin steps, form training, own task, the workspace,
// the check and the feedback.
import { makeDraft, pickMyWords, saveDrafts, saveMessage } from '../core/cards.js';
import { AKAPIT_FORMS, CONNECTORS, TRANSCRIBE_PROMPT, checkPrompt, examForms, ownTaskPrompt, taskPrompt } from '../core/prompts.js';
import { textCheck, writingTask } from '../core/parsers.js';
import { containsCyrillic, shuffled, uid, wordCount, wordsRu } from '../core/text.js';
import {
  CRITERIA, EXAM_LEVELS, FORMS, LENGTH_TITLES, MINIMUM_WORDS, POINT_MARKS, STEPS, akapitProgress, applyGuards, errorRanges,
  forecast, isUsed, lengthStatus, recordErrors, scorePercent, supportPolicy, targetWords, taskPoints, trapLine, traps, wordRangeFor,
} from '../core/writing.js';
import { ask, describe, getLimits } from '../platform/ai.js';
import { store } from '../platform/store.js';
import { addCards, cards, dedupKeys, mistakeCardIds, popToRoot, prefs, push, registerRoot, rerender, setPrefs, toast } from './app.js';
import {
  banner, card, chip, feature, field, input, lettersBar, listRow, photoPicker, pill, progress, sectionHeader, segmented, stepper, tag, textarea, thumbs, working,
} from './components.js';
import { debounce, formatDateTime, h, icon, insertAtCaret } from './dom.js';

const MODE_TITLES = { akapit: 'Akapit', exam: 'Egzamin', own: 'Свой текст' };
const MAX_PHOTOS = 3;

const session = {
  phase: 'idle', // idle | generating | failed
  failure: '',
  label: '',
  controller: null,
  lastStart: null,
  pendingStart: null,
  form: 'email',
  topic: '',
  ownText: '',
  ownWords: 120,
  workspace: null,
};

const writings = () => store.all('writings').sort((a, b) => b.created - a.created);
const savedDraft = () => store.doc('draft');
const level = () => prefs().writing.examLevel;

function startLabel(start) {
  if (start.type === 'today') return prefs().writingStep === 'akapit' ? 'Готовлю задание Akapit…' : 'Готовлю экзаменационное задание…';
  if (start.type === 'form') return `Готовлю задание: ${FORMS[start.form].name}…`;
  return 'Готовлю опору для твоего задания…';
}

function unsavedText() {
  const ws = session.workspace;
  if (ws && !ws.done) return ws.text.trim() || ws.transcript;
  const d = savedDraft();
  return d ? d.text.trim() || d.transcript : '';
}

async function start(startRequest, { confirmed = false } = {}) {
  if (session.phase === 'generating') return;
  if (!confirmed && unsavedText()) {
    session.pendingStart = startRequest;
    rerender();
    return;
  }
  session.pendingStart = null;
  session.lastStart = startRequest;
  session.phase = 'generating';
  session.failure = '';
  session.label = startLabel(startRequest);
  session.controller = new AbortController();
  rerender();
  const p = prefs();
  const lvl = p.writing.examLevel;
  let mode = 'exam';
  let must = [];
  let mustConnectors = [];
  let kind = null;
  let length = null;
  let topic = '';
  let words;
  let prompt;
  if (startRequest.type === 'today' && p.writingStep === 'akapit') {
    mode = 'akapit';
    must = pickMyWords(cards(), mistakeCardIds(), Date.now(), 5);
    mustConnectors = shuffled(CONNECTORS).slice(0, 2);
    words = 65;
    prompt = taskPrompt({ level: lvl, form: AKAPIT_FORMS, topic: '', words: '50–80', must, mustConnectors });
  } else if (startRequest.type === 'today') {
    length = p.nextExamLength;
    words = targetWords(p.writing, lvl, length);
    prompt = taskPrompt({ level: lvl, form: examForms(lvl, length), topic: '', words: `około ${words}`, must: [], mustConnectors: [] });
  } else if (startRequest.type === 'form') {
    kind = startRequest.form;
    length = FORMS[kind].length;
    topic = startRequest.topic.trim().replace(/\s+/gu, ' ');
    words = targetWords(p.writing, lvl, length);
    prompt = taskPrompt({ level: lvl, form: FORMS[kind].name, topic, words: `około ${words}`, must: [], mustConnectors: [] });
  } else {
    mode = 'own';
    words = Math.max(20, Math.min(600, startRequest.words));
    prompt = ownTaskPrompt({ text: startRequest.text, level: lvl, words });
  }
  try {
    const reply = await ask(prompt, { kind: 'task', model: p.model, fresh: true, signal: session.controller.signal });
    const task = writingTask(reply);
    if (containsCyrillic(task.polecenie) || task.punkty.some(containsCyrillic)) {
      throw Object.assign(new Error('В польском задании оказалась кириллица.'), { code: 'cyrillic' });
    }
    Object.assign(task, { words, must, mustConnectors, level: lvl, kind, length, topic });
    if (startRequest.type === 'today' && mode === 'exam') setPrefs({ nextExamLength: length === 'short' ? 'long' : 'short' });
    session.phase = 'idle';
    discardDraft();
    openWorkspace({ mode, task });
  } catch (error) {
    session.phase = error.code === 'cancelled' ? 'idle' : 'failed';
    session.failure = error.code === 'cyrillic' ? error.message : describe(error);
    rerender();
  }
}

function discardDraft() {
  store.setDoc('draft', null);
  if (session.workspace && !session.workspace.done) session.workspace = null;
}

function generationStatus() {
  if (session.phase === 'generating') return working(session.label, () => session.controller?.abort());
  if (session.phase === 'failed') {
    return banner('negative', session.failure, session.lastStart ? pill('Ещё раз', () => start(session.lastStart, { confirmed: true }), { kind: 'secondary', size: 'small' }) : null);
  }
  return null;
}

// MARK: Hub

function hub() {
  return {
    title: 'Письмо',
    render() {
      const p = prefs();
      const step = p.writingStep;
      const texts = writings();
      const progressInfo = akapitProgress(texts);
      const lvl = p.writing.examLevel;
      const draft = savedDraft();
      const top = traps(store.all('traps'));
      const prognosis = forecast(texts);
      const egzaminOpen = p.egzaminUnlocked || progressInfo.met;
      return h('div', null,
        h('h1', { class: 'large-title' }, 'Письмо'),
        h('div', { class: 'stack' },
          segmented([['B1', 'Экзамен B1'], ['B2', 'Экзамен B2']], lvl, (l) => { setPrefs({ writing: { ...p.writing, examLevel: l } }); rerender(); }, { label: 'Уровень экзамена' }),
          feature('writing', [
            h('div', { class: 'row between' }, h('div', { class: 'tiny accent' }, `СЕГОДНЯ · ${STEPS[step].title.toUpperCase()}`), h('span', { class: 'icon-circle' }, icon('pen', 22))),
            segmented([['akapit', 'Akapit'], ['egzamin', egzaminOpen ? 'Egzamin' : 'Egzamin 🔒']], step, (s) => {
              if (s === 'egzamin' && !egzaminOpen) return;
              setPrefs({ writingStep: s });
              rerender();
            }, { label: 'Ступень' }),
            h('div', { class: 'muted' }, STEPS[step].summary),
            step === 'akapit'
              ? h('div', { class: 'stack', style: { gap: '8px' } }, progress(progressInfo.fraction, 'До ступени Egzamin'),
                h('div', { class: 'small muted' }, `До ступени Egzamin: ${progressInfo.text}`),
                !egzaminOpen ? h('button', { class: 'link small', type: 'button', style: { color: 'var(--accent)', alignSelf: 'flex-start' }, onclick: () => { setPrefs({ egzaminUnlocked: true }); toast('Egzamin открыт досрочно'); rerender(); } }, 'Открыть Egzamin досрочно') : null)
              : h('div', { class: 'small muted' }, `Следующее: ${LENGTH_TITLES[p.nextExamLength]}, ≈${targetWords(p.writing, lvl, p.nextExamLength)} слов, лучше от руки. Опора скрыта, как на экзамене.`),
            generationStatus(),
            session.phase === 'generating' ? null : pill(step === 'akapit' ? 'Начать абзац' : 'Начать задание', () => start({ type: 'today' }), { kind: 'inverse', iconName: 'spark' }),
          ]),
          session.pendingStart ? banner('warning', 'Начать новое задание? Текст черновика пропадёт.', h('div', { class: 'row' },
            pill('Начать новое', () => start(session.pendingStart, { confirmed: true }), { kind: 'destructive', size: 'small' }),
            pill('Отмена', () => { session.pendingStart = null; rerender(); }, { kind: 'tertiary', size: 'small' }))) : null,
          !session.workspace && draft ? card(h('div', { class: 'stack', style: { gap: '10px' } },
            h('div', { class: 'small muted' }, 'Черновик'),
            h('div', { class: 'headline polish', lang: 'pl' }, draft.task.form || MODE_TITLES[draft.mode]),
            h('div', { class: 'small muted' }, `${wordsRu(wordCount(draft.text))} · ${formatDateTime(draft.updated ?? Date.now())}`),
            h('div', { class: 'row wrap' }, pill('Продолжить черновик', () => openWorkspace(draft), { size: 'medium' }),
              pill('Удалить черновик', () => { discardDraft(); rerender(); }, { kind: 'tertiary', size: 'medium' })))) : null,
          session.workspace && !session.workspace.done ? card(h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'small muted' }, 'Открытое задание'), h('div', { class: 'headline polish', lang: 'pl' }, session.workspace.task.form || MODE_TITLES[session.workspace.mode])),
            pill('Вернуться', () => push(workspaceScreen()), { kind: 'secondary', size: 'medium' })), { tight: true }) : null),
        sectionHeader('Тренировка формы'),
        h('div', { class: 'stack' },
          h('p', { class: 'hint' }, 'Задание экзамена в выбранной форме, объём — из настроек. Опора скрыта: её можно открыть, но текст будет отмечен «с опорой».'),
          h('div', { class: 'row wrap', style: { gap: '8px' } }, Object.entries(FORMS).map(([k, f]) => chip(f.name, session.form === k, () => { session.form = k; rerender(); }, { small: true }))),
          field(null, input(session.topic, (v) => { session.topic = v; }, { 'data-key': 'w-topic', placeholder: 'Тема (необязательно)', 'aria-label': 'Тема' })),
          pill(`Создать задание · ${LENGTH_TITLES[FORMS[session.form].length]}`, () => start({ type: 'form', form: session.form, topic: session.topic }), { kind: 'secondary', disabled: session.phase === 'generating' })),
        sectionHeader('Свой текст'),
        h('div', { class: 'stack' },
          field(null, textarea(session.ownText, (v) => { session.ownText = v; }, { 'data-key': 'own', rows: 4, placeholder: 'Вставь задание из пробного теста', 'aria-label': 'Задание' }),
            'Вставь задание из пробного теста — по-польски или по-русски. AI выделит пункты и подготовит опору.'),
          h('div', { class: 'row wrap' }, h('span', { class: 'grow' }, `Объём: ${wordsRu(session.ownWords)}`),
            stepper(session.ownWords, { min: 20, max: 600, step: 10, onChange: (v) => { session.ownWords = v; rerender(); } })),
          pill('Начать', () => { if (session.ownText.trim()) start({ type: 'own', text: session.ownText, words: session.ownWords }); }, { kind: 'secondary', disabled: session.phase === 'generating' })),
        sectionHeader('Мои ловушки'),
        top.length ? h('div', { class: 'list' }, top.map((t) => listRow({ title: trapLine(t), lang: 'pl', subtitle: t.ruleRu, trailing: tag(`×${t.count}`, 'ink') })))
          : h('p', { class: 'hint' }, 'Здесь появятся ошибки, которые повторяются в твоих текстах.'),
        sectionHeader('Мои тексты', prognosis != null ? tag(`прогноз ${prognosis}/30`, 'ink') : null),
        texts.length ? h('div', { class: 'list' }, texts.map((t) => listRow({
          title: t.task.form || MODE_TITLES[t.mode], lang: 'pl',
          subtitle: [MODE_TITLES[t.mode], t.examLevel, formatDateTime(t.created), wordsRu(wordCount(t.text)), t.hand ? 'от руки' : null, t.support?.opened ? 'с опорой' : null].filter(Boolean).join(' · '),
          trailing: tag(`${t.score}%`, t.score >= EXAM_LEVELS[t.examLevel].threshold ? 'positive' : 'negative'),
          onclick: () => push(feedbackScreen(t.id)),
        }))) : h('p', { class: 'hint' }, 'Пока нет текстов — начни с задания «Akapit». Здесь появятся проверенные тексты с баллами и ошибками.'));
    },
  };
}

// MARK: Workspace

function openWorkspace(draft) {
  const policy = supportPolicy(draft.mode, draft.hand ?? false);
  session.workspace = {
    id: draft.id ?? uid(),
    mode: draft.mode,
    task: draft.task,
    text: draft.text ?? '',
    ideasDraft: draft.ideasDraft ?? '',
    hand: draft.hand ?? false,
    transcript: draft.transcript ?? null,
    photos: [],
    seconds: draft.seconds ?? 0,
    support: draft.support ?? { opened: false, ideasRevealed: 0, ideasTotal: draft.task.ideas.length },
    revealed: new Set(draft.revealed ?? []),
    checklist: draft.checklist ?? { points: false, length: false, register: false, formulas: false, ogonki: false },
    supportOpen: policy.plan === 'open',
    showTranslation: false,
    phase: 'writing',
    error: '',
    progress: 0,
    controller: null,
    done: false,
  };
  push(workspaceScreen(), { from: 'writing' });
}

const persistDraft = debounce(() => {
  const ws = session.workspace;
  if (!ws || ws.done) return;
  store.setDoc('draft', {
    id: ws.id, mode: ws.mode, task: ws.task, text: ws.text, ideasDraft: ws.ideasDraft, hand: ws.hand, transcript: ws.transcript,
    seconds: ws.seconds, support: ws.support, revealed: [...ws.revealed], checklist: ws.checklist, updated: Date.now(),
  });
}, 1500);

function workspaceScreen() {
  const ws = session.workspace;
  let timer = null;
  let textField = null;
  let imagesAllowed = null;
  getLimits().then((l) => { imagesAllowed = Boolean(l?.images); });

  const range = wordRangeFor(ws.task, ws.mode);
  const policy = () => supportPolicy(ws.mode, ws.hand);

  function counterText() {
    const count = wordCount(ws.text);
    return `${wordsRu(count)} · цель ${range[0]}–${range[1]}`;
  }

  function onText(value) {
    ws.text = value;
    persistDraft();
    const counter = document.getElementById('counter');
    if (counter) {
      counter.textContent = counterText();
      counter.className = `counter small ${lengthStatus(wordCount(ws.text), range)}`;
    }
    const chips = document.getElementById('must-chips');
    if (chips) chips.replaceWith(mustChips());
    const checkButton = document.getElementById('check-button');
    if (checkButton) checkButton.disabled = wordCount(ws.text) < MINIMUM_WORDS || ws.phase !== 'writing';
    const minimum = document.getElementById('minimum-hint');
    if (minimum) minimum.hidden = wordCount(ws.text) >= MINIMUM_WORDS;
  }

  function mustChips() {
    const all = [...ws.task.must, ...ws.task.mustConnectors];
    if (!all.length) return h('span', { id: 'must-chips' });
    return h('div', { class: 'row wrap', id: 'must-chips', style: { gap: '8px' } },
      all.map((w) => tag(`${isUsed(w, ws.text) ? '✓ ' : ''}${w}`, isUsed(w, ws.text) ? 'positive' : null)));
  }

  function tick() {
    ws.seconds += 1;
    const el = document.getElementById('timer');
    if (el) el.textContent = `Прошло ${Math.floor(ws.seconds / 60)} мин ${ws.seconds % 60} с`;
    if (ws.seconds % 15 === 0) persistDraft();
  }

  async function transcribe() {
    ws.phase = 'transcribing';
    ws.error = '';
    ws.controller = new AbortController();
    rerender();
    try {
      const text = await ask(TRANSCRIBE_PROMPT, { kind: 'transcribe', model: prefs().model, images: ws.photos, fresh: true, signal: ws.controller.signal });
      ws.transcript = text.trim();
      ws.text = ws.transcript;
      persistDraft();
    } catch (error) {
      if (error.code !== 'cancelled') ws.error = describe(error);
    }
    ws.phase = 'writing';
    rerender();
  }

  async function check() {
    if (wordCount(ws.text) < MINIMUM_WORDS) return;
    ws.phase = 'checking';
    ws.error = '';
    ws.progress = 0;
    ws.controller = new AbortController();
    persistDraft.flush();
    rerender();
    try {
      const reply = await ask(checkPrompt(ws.task, ws.text), {
        kind: 'check', model: prefs().model, fresh: true, signal: ws.controller.signal,
        onProgress: (n) => { const el = document.getElementById('check-progress'); if (el) el.textContent = `Claude пишет разбор… ${n} знаков`; },
      });
      const result = applyGuards(textCheck(reply), ws.text);
      const score = scorePercent(result.scores);
      const weight = ws.mode === 'exam' && ws.task.length ? prefs().writing.points[ws.task.length] : null;
      const record = {
        id: ws.id, created: Date.now(), mode: ws.mode, step: ws.mode === 'akapit' ? 'akapit' : ws.mode === 'exam' ? 'egzamin' : null,
        examLevel: ws.task.level, task: ws.task, ideasDraft: ws.ideasDraft, text: ws.text, hand: ws.hand, seconds: ws.seconds,
        support: ws.support, checklist: ws.checklist, result, score,
        taskPoints: weight ? taskPoints(score, weight) : null, taskWeight: weight,
      };
      store.put('writings', record);
      const entries = Object.fromEntries(store.all('traps').map((t) => [t.id, t]));
      const before = new Map(Object.entries(entries).map(([k, v]) => [k, v.count]));
      recordErrors(entries, result, record.id);
      for (const [id, entry] of Object.entries(entries)) if (before.get(id) !== entry.count) store.put('traps', entry);
      ws.done = true;
      clearInterval(timer);
      store.setDoc('draft', null);
      session.workspace = null;
      push(feedbackScreen(record.id), { from: 'writing', replace: true });
    } catch (error) {
      ws.phase = 'writing';
      if (error.code !== 'cancelled') ws.error = describe(error);
      rerender();
    }
  }

  function supportPanel() {
    const pol = policy();
    const hidden = pol.plan === 'hidden' && !ws.support.opened;
    const task = ws.task;
    const insert = (text) => () => { if (textField && !ws.hand) insertAtCaret(textField, `${text} `); };
    return card(h('div', { class: 'stack', style: { gap: '12px' } },
      h('div', { class: 'row' }, h('div', { class: 'grow headline' }, 'Опора для текста'),
        hidden ? null : pill(ws.supportOpen ? 'Скрыть' : 'Показать', () => { ws.supportOpen = !ws.supportOpen; rerender(); }, { kind: 'tertiary', size: 'small' })),
      hidden
        ? h('div', { class: 'stack', style: { gap: '10px' } },
          h('p', { class: 'hint' }, 'На экзамене опоры не будет. Сначала попробуй без неё: если откроешь, текст будет отмечен «с опорой» и не войдёт в прогноз.'),
          pill('Открыть опору', () => { ws.support.opened = true; ws.supportOpen = true; persistDraft(); rerender(); }, { kind: 'secondary', size: 'small', iconName: 'eye' }))
        : ws.supportOpen ? h('div', { class: 'stack', style: { gap: '14px' } },
          task.plan.length ? h('div', { class: 'stack', style: { gap: '8px' } }, task.plan.map((part, i) => h('div', null,
            h('div', { class: 'small', style: { fontWeight: 600 } }, `${i + 1} · ${part.ru}`),
            h('div', { class: 'row wrap', style: { gap: '6px', marginTop: '4px' } }, part.phrases.map((ph) => chip(ph, false, insert(ph), { small: true })))))) : null,
          task.connectors.length ? h('div', null, h('div', { class: 'small', style: { fontWeight: 600, marginBottom: '6px' } }, 'Связки'),
            h('div', { class: 'row wrap', style: { gap: '6px' } }, task.connectors.map((c) => chip(c, false, insert(c), { small: true })))) : null,
          task.ideas.length ? h('div', null, h('div', { class: 'small', style: { fontWeight: 600, marginBottom: '6px' } }, 'Pomysły'),
            h('p', { class: 'hint' }, `Сначала вспомни, как это по-польски, потом нажми и сверься. Подсмотрено: ${ws.support.ideasRevealed} из ${task.ideas.length}.`),
            h('div', { class: 'list' }, task.ideas.map((idea, i) => h('button', { class: 'list-row', type: 'button', style: { minHeight: '48px' }, onclick: () => {
              if (!ws.revealed.has(i)) { ws.revealed.add(i); ws.support.ideasRevealed = ws.revealed.size; persistDraft(); }
              rerender();
            } }, h('span', { class: 'grow' }, idea.ru), ws.revealed.has(i) ? h('b', { class: 'polish', lang: 'pl' }, idea.pl) : h('span', { class: 'faint small' }, 'показать'))))) : null)
          : null));
  }

  return {
    title: () => MODE_TITLES[ws.mode],
    onLeave: () => { clearInterval(timer); persistDraft.flush(); ws.controller?.abort(); },
    render() {
      clearInterval(timer);
      timer = setInterval(tick, 1000);
      const task = ws.task;
      const pol = policy();
      const count = wordCount(ws.text);
      const myTraps = traps(store.all('traps'));
      const isLetter = task.kind ? FORMS[task.kind].letter : /e-mail|list|zaproszenie|reklamacja/iu.test(task.form);
      textField = null;
      const busy = ws.phase !== 'writing';
      return h('div', { class: 'stack' },
        card(h('div', { class: 'stack', style: { gap: '12px' } },
          h('div', { class: 'row wrap', style: { gap: '6px' } }, tag(task.level, 'ink'), tag(MODE_TITLES[ws.mode]), task.form ? tag(task.form) : null, task.register ? tag(task.register) : null),
          h('div', { class: 'polish', lang: 'pl', style: { fontSize: '19px', lineHeight: 1.5 } }, task.polecenie),
          task.punkty.length ? h('ul', { lang: 'pl', style: { margin: 0, paddingLeft: '22px' } }, task.punkty.map((p) => h('li', { class: 'polish' }, p))) : null,
          task.ru ? h('button', { class: 'link small', type: 'button', style: { alignSelf: 'flex-start' }, onclick: () => { ws.showTranslation = !ws.showTranslation; rerender(); } }, ws.showTranslation ? 'Скрыть перевод' : 'Перевод задания') : null,
          ws.showTranslation ? h('div', { class: 'small muted' }, task.ru) : null,
          h('div', { class: 'small muted' }, `Объём: ${range[0]}–${range[1]} слов`),
          mustChips())),
        supportPanel(),
        myTraps.length ? card(h('div', { class: 'stack', style: { gap: '6px' } }, h('div', { class: 'headline' }, 'Мои ловушки'),
          myTraps.map((t) => h('div', { class: 'small', lang: 'pl' }, `• ${trapLine(t)}`))), { tight: true }) : null,
        field('Pomysły: идеи по-русски (необязательно)', textarea(ws.ideasDraft, (v) => { ws.ideasDraft = v; persistDraft(); }, { 'data-key': 'ideas', rows: 3 })),
        segmented([['type', 'Печатаю'], ['hand', 'От руки']], ws.hand ? 'hand' : 'type', (m) => { ws.hand = m === 'hand'; persistDraft(); rerender(); }, { label: 'Как пишу' }),
        ws.hand ? h('div', { class: 'stack' },
          h('p', { class: 'hint' }, `Напиши текст на бумаге и сфотографируй (до ${MAX_PHOTOS} страниц, по порядку).`),
          ws.photos.length ? thumbs(ws.photos, (i) => { ws.photos.splice(i, 1); rerender(); }) : null,
          h('div', { class: 'row wrap' },
            photoPicker(ws.photos.length ? 'Ещё страница' : 'Фото листа', (files) => { ws.photos = [...ws.photos, ...files].slice(0, MAX_PHOTOS); rerender(); }, { disabled: busy || ws.photos.length >= MAX_PHOTOS || imagesAllowed === false }),
            pill('Распознать', transcribe, { disabled: !ws.photos.length || busy })),
          ws.phase === 'transcribing' ? working('Читаю почерк…', () => ws.controller?.abort()) : null) : null,
        ws.hand && ws.transcript == null ? null : h('div', { class: 'stack', style: { gap: '8px' } },
          ws.hand ? h('div', null, h('div', { class: 'headline' }, 'Проверь расшифровку'),
            h('p', { class: 'hint' }, 'Исправь только то, что прочитано НЕ так, как написано у тебя. Свои ошибки не трогай — их найдёт разбор.')) : null,
          h('div', { class: 'field notebook' }, textarea(ws.text, onText, { 'data-key': 'text', lang: 'pl', rows: 12, 'aria-label': 'Текст', ref: (el) => { textField = el; } })),
          pol.lettersBar || ws.hand ? lettersBar(() => textField) : null,
          h('div', { class: 'row between wrap' },
            h('span', { id: 'counter', class: `counter small ${lengthStatus(count, range)}` }, counterText()),
            ws.mode === 'exam' ? h('span', { id: 'timer', class: 'small muted' }, `Прошло ${Math.floor(ws.seconds / 60)} мин ${ws.seconds % 60} с`) : null)),
        card(h('div', { class: 'stack', style: { gap: '8px' } }, h('div', { class: 'headline' }, 'Перед отправкой'),
          [['points', 'Все пункты задания раскрыты'], ['length', 'Объём в норме'], ['register', 'Один регистр: Pan/Pani или ty'],
            isLetter ? ['formulas', 'Есть приветствие и прощание'] : null, ['ogonki', 'Проверила ogonki: ą ę ó ś ż ź ć ń ł']].filter(Boolean).map(([key, label]) => h('label', { class: 'row' },
            h('input', { type: 'checkbox', class: 'check', checked: ws.checklist[key], onchange: (e) => { ws.checklist[key] = e.target.checked; persistDraft(); } }), h('span', null, label)))), { tight: true }),
        ws.error ? banner('negative', ws.error) : null,
        ws.phase === 'checking' ? h('div', { class: 'working', role: 'status' }, h('span', { class: 'spinner' }), h('span', { class: 'grow', id: 'check-progress' }, 'Claude проверяет текст… обычно до минуты'),
          pill('Стоп', () => ws.controller?.abort(), { kind: 'secondary', size: 'small', iconName: 'stop' })) : null,
        h('p', { class: 'hint', id: 'minimum-hint', hidden: count >= MINIMUM_WORDS }, `Напиши хотя бы пару предложений — от ${MINIMUM_WORDS} слов.`),
        h('div', { class: 'row wrap' },
          h('button', { class: 'pill', type: 'button', id: 'check-button', disabled: count < MINIMUM_WORDS || busy, onclick: check }, icon('check', 18), 'Проверить'),
          pill('Другая тема', () => {
            const again = session.lastStart ?? (task.kind ? { type: 'form', form: task.kind, topic: task.topic } : { type: 'today' });
            popToRoot();
            start(again);
          }, { kind: 'tertiary', disabled: busy })));
    },
  };
}

// MARK: Feedback

function marked(text, errors, current, select) {
  const ranges = [...errorRanges(text, errors).entries()].sort((a, b) => a[1][0] - b[1][0]);
  const parts = [];
  let cursor = 0;
  for (const [index, [start, end]] of ranges) {
    if (start > cursor) parts.push(text.slice(cursor, start));
    parts.push(h('span', { class: `marked${index === current ? ' current' : ''}`, role: 'button', tabindex: 0, onclick: () => select(index) },
      text.slice(start, end), h('sup', null, String(index + 1))));
    cursor = end;
  }
  parts.push(text.slice(cursor));
  return h('div', { class: 'long-text pre', lang: 'pl', style: { fontSize: '19px', lineHeight: 1.7 } }, parts);
}

function feedbackScreen(id) {
  const state = { current: null, showCorrected: false, chosen: null };
  return {
    title: 'Разбор',
    render() {
      const t = store.get('writings', id);
      if (!t) return h('p', null, 'Текст не найден.');
      const r = t.result;
      const threshold = EXAM_LEVELS[t.examLevel].threshold;
      if (!state.chosen) state.chosen = new Set(r.newWords.map((_, i) => i));
      const errorItem = (e, i) => h('div', { class: `list-row${i === state.current ? ' current' : ''}`, style: { alignItems: 'flex-start' } },
        h('span', { class: 'tag negative' }, String(i + 1)),
        h('div', { class: 'grow' }, h('div', { class: 'headline', lang: 'pl' }, e.correction ? `${e.fragment} → ${e.correction}` : `${e.fragment} — убрать`),
          h('div', { class: 'small muted' }, [e.type, e.ruleRu].filter(Boolean).join(' · '))));
      return h('div', { class: 'stack' },
        feature('writing', [
          h('div', { class: 'row between' }, h('div', { class: 'tiny accent' }, `${MODE_TITLES[t.mode].toUpperCase()} · ${t.examLevel}`), tag(t.score >= threshold ? 'сдано' : 'ниже порога', t.score >= threshold ? 'positive' : 'negative')),
          h('div', { class: 'row', style: { alignItems: 'baseline', gap: '16px' } }, h('div', { class: 'score-ring' }, `${t.score}%`),
            t.taskPoints != null ? h('div', { class: 'title3 accent' }, `${t.taskPoints}/${t.taskWeight}`) : null),
          h('div', { class: 'small muted' }, `Порог ${t.examLevel}: ${threshold}% · оценка по нашей шкале, приближение к официальной`),
          h('div', { class: 'small muted' }, [wordsRu(wordCount(t.text)), t.hand ? 'от руки' : 'печатала', t.support?.opened ? 'с опорой' : null, `${Math.round(t.seconds / 60)} мин`].filter(Boolean).join(' · ')),
        ]),
        card(h('div', { class: 'stack', style: { gap: '14px' } }, Object.entries(CRITERIA).map(([k, label]) => h('div', { class: 'criterion' },
          h('span', null, label), h('b', null, `${r.scores[k]}/5`), progress(r.scores[k] / 5, label))))),
        r.summaryRu ? h('p', { style: { margin: 0 } }, r.summaryRu) : null,
        r.points.length ? sectionHeader('Пункты задания') : null,
        r.points.length ? h('div', { class: 'list' }, r.points.map((p) => h('div', { class: 'list-row', style: { alignItems: 'flex-start' } },
          tag(POINT_MARKS[p.status], p.status === 'tak' ? 'positive' : p.status === 'nie' ? 'negative' : 'warning'),
          h('div', { class: 'grow' }, h('div', { lang: 'pl' }, p.punkt), p.quote ? h('div', { class: 'small muted polish', lang: 'pl' }, `«${p.quote}»`) : null)))) : null,
        sectionHeader('Регистр и форма'),
        banner(r.register.consistent && !r.register.issuesRu.length ? 'positive' : 'warning', h('div', null,
          h('div', null, [r.register.expected && `нужен: ${r.register.expected}`, r.register.detected && `в тексте: ${r.register.detected}`].filter(Boolean).join(' · ') || (r.register.consistent ? 'Регистр выдержан' : 'Регистр смешан')),
          r.register.issuesRu.map((i) => h('div', { class: 'small' }, `• ${i}`)))),
        sectionHeader(`Текст и ошибки${r.errors.length ? ` · ${r.errors.length}` : ''}`),
        card(marked(t.text, r.errors, state.current, (i) => { state.current = i; rerender(); })),
        r.errors.length ? h('div', { class: 'list' }, r.errors.map(errorItem)) : h('p', { class: 'hint' }, 'Ошибок не найдено.'),
        r.correctedText ? h('button', { class: 'link', type: 'button', style: { alignSelf: 'flex-start' }, onclick: () => { state.showCorrected = !state.showCorrected; rerender(); } },
          state.showCorrected ? 'Скрыть исправленный текст' : 'Исправленный текст') : null,
        state.showCorrected ? card(h('div', { class: 'long-text pre', lang: 'pl', style: { fontSize: '19px', lineHeight: 1.7 } }, r.correctedText)) : null,
        r.upgrade.length ? sectionHeader('Как сказать на уровень выше') : null,
        r.upgrade.length ? h('div', { class: 'list' }, r.upgrade.map((u) => h('div', { class: 'list-row', style: { alignItems: 'flex-start' } }, h('div', { class: 'grow' },
          u.plain ? h('div', { class: 'small muted polish', lang: 'pl' }, u.plain) : null, h('div', { class: 'headline polish', lang: 'pl' }, `→ ${u.better}`), u.ru ? h('div', { class: 'small muted' }, u.ru) : null)))) : null,
        r.newWords.length ? sectionHeader('Слова для повторения') : null,
        r.newWords.length ? h('div', { class: 'stack', style: { gap: '8px' } },
          h('p', { class: 'hint' }, 'Слово сохранится в той форме, как его нужно употребить в тексте, с начальной формой и переводом.'),
          h('div', { class: 'list' }, r.newWords.map((w, i) => h('label', { class: 'list-row' },
            h('input', { type: 'checkbox', class: 'check', checked: state.chosen.has(i), onchange: (e) => { if (e.target.checked) state.chosen.add(i); else state.chosen.delete(i); } }),
            h('div', { class: 'grow' }, h('div', { class: 'headline polish', lang: 'pl' }, w.pl), h('div', { class: 'small muted' }, [w.ru, w.base && w.base !== w.pl ? `← ${w.base}` : null].filter(Boolean).join(' · ')))))),
          pill('Добавить в карточки', () => {
            const drafts = r.newWords.filter((_, i) => state.chosen.has(i)).map((w) => makeDraft({ pl: w.pl, base: w.base, ru: w.ru }, 'writing'));
            const result = saveDrafts(drafts, dedupKeys());
            addCards(result.cards);
            toast(saveMessage(result) + (result.skippedDuplicates ? `. Уже были: ${result.skippedDuplicates}` : ''));
          }, { kind: 'secondary', iconName: 'plus' })) : null,
        h('div', { class: 'section' }, pill('К заданиям', () => popToRoot(), { block: true })));
    },
  };
}

registerRoot('writing', hub);
