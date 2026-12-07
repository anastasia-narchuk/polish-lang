// "Чтение" (TZ 2): a text on a topic at a level, the reader with translation in context, history.
import { makeCard, pickMyWords } from '../core/cards.js';
import { enrichPrompt, generatePrompt, translatePrompt } from '../core/prompts.js';
import { enrichResults, generatedText, translation } from '../core/parsers.js';
import { LEVELS, QUICK_TOPICS, ReaderDocument, TEXT_KINDS, checkGenerated, easier, harder, levelSummary, readingMinutes } from '../core/reader.js';
import { dedupKey, uid, wordsRu } from '../core/text.js';
import { ask, describe } from '../platform/ai.js';
import { store } from '../platform/store.js';
import { addCards, back, cards, dedupKeys, knownForms, mistakeCardIds, prefs, push, registerRoot, rerender, setPrefs, toast } from './app.js';
import { banner, card, chip, circle, emptyState, feature, field, input, listRow, pill, sectionHeader, segmented, tag, working } from './components.js';
import { formatDate, h, icon } from './dom.js';

const HISTORY_LIMIT = 100;

/** The reading tab's state outlives its screens: a text being written keeps going. */
const session = {
  topic: '',
  kind: 'story',
  useMyWords: false,
  showOptions: false,
  phase: 'idle', // idle | generating | failed
  failure: '',
  progress: 0,
  controller: null,
  last: null,
  current: null,
  translations: new Map(),
};

const readings = () => store.all('readings').sort((a, b) => b.created - a.created);

async function generate(request) {
  if (session.phase === 'generating') return;
  session.phase = 'generating';
  session.failure = '';
  session.progress = 0;
  session.last = request;
  session.controller = new AbortController();
  rerender();
  try {
    const myWords = request.useMyWords ? pickMyWords(cards(), mistakeCardIds(), Date.now(), 8) : [];
    const reply = await ask(generatePrompt({ topic: request.topic, kind: request.kind, level: request.level, myWords }), {
      kind: 'generate', model: prefs().model, fresh: true, signal: session.controller.signal,
      onProgress: (n) => { session.progress = n; updateProgress(); },
    });
    const text = generatedText(reply);
    const check = checkGenerated(text, request.level);
    if (check.hasCyrillic) throw Object.assign(new Error('В польском тексте оказалась кириллица.'), { code: 'cyrillic' });
    const reading = {
      id: uid(), created: Date.now(), topic: request.topic, level: request.level, kind: request.kind,
      title: text.title, paragraphs: text.paragraphs, keyWords: check.keyWords, wordCount: check.wordCount,
      usedMyWords: check.usedMyWords, requestedMyWords: myWords.length, warning: check.lengthWarning,
    };
    session.current = reading;
    session.phase = 'idle';
    if (prefs().autosaveTexts) saveReading(reading);
    push(reader(reading), { from: 'reading', replace: request.replace });
  } catch (error) {
    session.phase = error.code === 'cancelled' ? 'idle' : 'failed';
    session.failure = error.code === 'cyrillic' ? error.message : describe(error);
    rerender();
  }
}

function updateProgress() {
  const el = document.getElementById('gen-progress');
  if (el) el.textContent = session.progress ? `Пишу новый текст… ${session.progress} знаков` : 'Пишу новый текст…';
}

function saveReading(reading) {
  store.put('readings', reading);
  const all = readings();
  for (const old of all.slice(HISTORY_LIMIT)) store.remove('readings', old.id);
}

function generationStatus() {
  if (session.phase === 'generating') {
    return h('div', { class: 'working', role: 'status' }, h('span', { class: 'spinner' }), h('span', { class: 'grow', id: 'gen-progress' }, 'Пишу новый текст…'),
      pill('Стоп', () => session.controller?.abort(), { kind: 'secondary', size: 'small', iconName: 'stop' }));
  }
  if (session.phase === 'failed') {
    return banner('negative', session.failure, session.last ? pill('Ещё раз', () => generate({ ...session.last, replace: false }), { kind: 'secondary', size: 'small' }) : null);
  }
  return null;
}

// MARK: Hub

function hub() {
  return {
    title: 'Чтение',
    render() {
      const p = prefs();
      const level = p.readingLevel;
      const history = readings();
      return h('div', null,
        h('h1', { class: 'large-title' }, 'Чтение'),
        feature('reading', [
          h('div', { class: 'row between' }, h('div', { class: 'tiny accent' }, 'НОВЫЙ ТЕКСТ'), h('span', { class: 'icon-circle' }, icon('book', 22))),
          field(null, input(session.topic, (v) => { session.topic = v; }, {
            'data-key': 'topic', placeholder: 'Тема — по-польски или по-русски', 'aria-label': 'Тема',
            onkeydown: (e) => { if (e.key === 'Enter') start(); },
          })),
          h('div', { class: 'row wrap', style: { gap: '8px' } }, QUICK_TOPICS.map((t) => chip(t, session.topic === t, () => { session.topic = t; rerender(); }, { small: true }))),
          segmented(LEVELS.map((l) => [l, l]), level, (l) => { setPrefs({ readingLevel: l }); rerender(); }, { label: 'Уровень' }),
          h('div', { class: 'small muted' }, levelSummary(level)),
          h('button', { class: 'link', type: 'button', style: { color: 'var(--accent)', alignSelf: 'flex-start' }, onclick: () => { session.showOptions = !session.showOptions; rerender(); } },
            session.showOptions ? 'Скрыть тип текста и мои слова' : 'Тип текста и мои слова'),
          session.showOptions ? h('div', { class: 'stack', style: { gap: '12px' } },
            h('div', { class: 'row wrap', style: { gap: '8px' } }, Object.entries(TEXT_KINDS).map(([k, v]) => chip(v.title, session.kind === k, () => { session.kind = k; rerender(); }, { small: true }))),
            h('label', { class: 'row' }, h('input', { type: 'checkbox', class: 'switch', checked: session.useMyWords, onchange: (e) => { session.useMyWords = e.target.checked; } }),
              h('span', null, 'Вплести мои слова из карточек'))) : null,
          generationStatus(),
          session.phase === 'generating' ? null : pill('Сгенерировать', start, { kind: 'inverse', iconName: 'spark', disabled: !session.topic.trim() }),
        ]),
        session.current ? h('div', { class: 'section' }, card(h('div', { class: 'row' },
          h('div', { class: 'grow' }, h('div', { class: 'small muted' }, 'Последний текст'), h('div', { class: 'headline polish', lang: 'pl' }, session.current.title || session.current.topic)),
          pill('Читать', () => push(reader(session.current)), { kind: 'secondary', size: 'medium' })), { tight: true })) : null,
        sectionHeader('Все тексты', history.length ? tag(String(history.length)) : null),
        history.length
          ? h('div', { class: 'list' }, history.slice(0, 30).map((r) => listRow({
            title: r.title || r.topic, lang: 'pl', subtitle: `${r.level} · ${TEXT_KINDS[r.kind]?.title ?? ''} · ${formatDate(r.created)}`,
            onclick: () => { session.current = r; push(reader(r)); },
          })))
          : h('p', { class: 'hint' }, 'Здесь появятся сгенерированные тексты.'));
    },
  };
}

function start() {
  if (!session.topic.trim() || session.phase === 'generating') return;
  generate({ topic: session.topic.trim(), kind: session.kind, level: prefs().readingLevel, useMyWords: session.useMyWords });
}

// MARK: Reader

function reader(reading) {
  const doc = new ReaderDocument(reading.paragraphs);
  const state = { phrase: false, anchor: null, selection: null, result: null, busy: false, error: '', showSentence: false, controller: null, baseBusy: false };
  const keyIds = doc.occurrences(reading.keyWords.map((k) => k.form));
  let knownIds = doc.occurrences(knownForms());
  const cache = session.translations.get(reading.id) ?? new Map();
  session.translations.set(reading.id, cache);

  async function translate(selection) {
    state.selection = selection;
    state.result = null;
    state.error = '';
    state.showSentence = false;
    state.controller?.abort();
    const key = `${selection.text}|${selection.sentence}`;
    if (cache.has(key)) {
      state.result = cache.get(key);
      rerender();
      return;
    }
    state.busy = true;
    state.controller = new AbortController();
    rerender();
    try {
      const reply = await ask(translatePrompt({ selection: selection.text, sentence: selection.sentence, title: reading.title }), { kind: 'translate', model: prefs().model, signal: state.controller.signal });
      state.result = translation(reply);
      cache.set(key, state.result);
    } catch (error) {
      if (error.code === 'cancelled') return;
      state.error = describe(error);
    }
    state.busy = false;
    rerender();
  }

  function tap(id) {
    if (!state.phrase) {
      const selection = doc.selection(id, id);
      if (selection) translate(selection);
      return;
    }
    if (state.anchor == null) {
      state.anchor = id;
      state.selection = null;
      rerender();
      return;
    }
    const selection = doc.selection(state.anchor, id);
    state.anchor = null;
    if (!selection) {
      toast('Фраза — в пределах одного абзаца');
      rerender();
      return;
    }
    translate(selection);
  }

  function addCard(newCard) {
    if (dedupKeys().has(dedupKey(newCard.pl))) {
      toast('Уже есть в карточках');
      return;
    }
    addCards([newCard]);
    knownIds = doc.occurrences(knownForms());
    toast(`В карточках: ${newCard.pl}`);
    rerender();
  }

  async function addBaseForm() {
    const r = state.result;
    state.baseBusy = true;
    rerender();
    try {
      const reply = await ask(enrichPrompt([{ pl: r.base, base: '' }]), { kind: 'enrich', model: prefs().model });
      const [res] = enrichResults(reply, 1);
      if (!res?.ru) throw Object.assign(new Error(''), { code: 'invalid_response' });
      addCard(makeCard({ pl: r.base, ru: res.ru, form: res.form, note: res.note, source: 'text', example: state.selection.sentence, exampleRu: r.sentenceRu, textId: reading.id }));
    } catch (error) {
      toast(describe(error));
    }
    state.baseBusy = false;
    rerender();
  }

  function keyWordCard(k) {
    const ids = doc.occurrences([k.form]);
    const first = Math.min(...ids);
    const sel = Number.isFinite(first) ? doc.selection(first, first) : null;
    addCard(makeCard({ pl: k.form, ru: k.ru, base: k.base, source: 'text', example: sel?.sentence ?? null, textId: reading.id }));
  }

  function paragraph(p) {
    const selected = state.selection && state.selection.paragraph === p.id ? [state.selection.first, state.selection.last] : null;
    const isSelected = (id) => selected && id >= selected[0] && id <= selected[1];
    return h('p', { lang: 'pl' }, p.tokens.map((t) => {
      if (!t.isWord) return isSelected(t.id) ? h('span', { class: 'g sel' }, t.text) : t.text;
      const cls = ['w', knownIds.has(t.id) && 'known', keyIds.has(t.id) && 'key', isSelected(t.id) && 'sel', state.anchor === t.id && 'anchor'].filter(Boolean).join(' ');
      return h('span', { class: cls, role: 'button', tabindex: 0, onclick: () => tap(t.id), onkeydown: (e) => { if (e.key === 'Enter') tap(t.id); } }, t.text);
    }));
  }

  function panel() {
    if (!state.selection) return null;
    const r = state.result;
    const sel = state.selection;
    const close = () => { state.selection = null; state.result = null; state.controller?.abort(); rerender(); };
    return h('aside', { class: 'translation stack', style: { gap: '10px' }, 'aria-label': 'Перевод' },
      h('div', { class: 'row' }, h('div', { class: 'grow title3 polish', lang: 'pl' }, sel.text), circle('close', 'Скрыть', close)),
      state.busy ? working('Перевожу…') : null,
      state.error ? banner('negative', state.error, pill('Ещё раз', () => { cache.delete(`${sel.text}|${sel.sentence}`); translate(sel); }, { kind: 'secondary', size: 'small' })) : null,
      r ? h('div', { class: 'stack', style: { gap: '6px' } },
        h('div', { class: 'title2' }, r.ru),
        [r.base && `${r.base} → ${sel.text}`, r.pos, r.form, r.alternation].filter(Boolean).length
          ? h('div', { class: 'small muted', lang: 'pl' }, [r.base && r.base !== sel.text ? `${r.base} → ${sel.text}` : null, r.pos, r.form, r.alternation].filter(Boolean).join(' · ')) : null,
        r.note ? h('div', { class: 'small' }, r.note) : null,
        r.sentenceRu ? h('button', { class: 'link small', type: 'button', onclick: () => { state.showSentence = !state.showSentence; rerender(); } }, state.showSentence ? 'Скрыть перевод предложения' : 'Перевод предложения') : null,
        state.showSentence ? h('div', { class: 'small muted' }, r.sentenceRu) : null,
        h('div', { class: 'row wrap' },
          pill(`В карточку: ${sel.text}`, () => addCard(makeCard({ pl: sel.text, ru: r.ru, base: r.base, form: r.form, alternation: r.alternation, note: r.note, source: 'text', example: sel.sentence, exampleRu: r.sentenceRu, textId: reading.id })), { size: 'medium', iconName: 'plus' }),
          r.base && dedupKey(r.base) !== dedupKey(sel.text)
            ? (state.baseBusy ? working('Перевожу начальную форму…') : pill('Сохранить начальную форму вместо этой', addBaseForm, { kind: 'tertiary', size: 'medium' }))
            : null)) : null);
  }

  return {
    title: () => reading.title || reading.topic,
    onLeave: () => state.controller?.abort(),
    actions() {
      const saved = Boolean(store.get('readings', reading.id));
      return saved
        ? circle('trash', 'Удалить из истории', () => { store.remove('readings', reading.id); toast('Текст удалён из истории'); back(); })
        : pill('Сохранить', () => { saveReading(reading); toast('Сохранено в истории'); rerender(); }, { kind: 'secondary', size: 'small' });
    },
    render() {
      const level = reading.level;
      return h('div', null,
        h('div', { class: 'row wrap', style: { gap: '8px', marginTop: '8px' } },
          tag(level, 'ink'), tag(TEXT_KINDS[reading.kind]?.title ?? ''), tag(`${wordsRu(reading.wordCount)} · ~${readingMinutes(reading.wordCount)} мин`)),
        reading.warning ? h('div', { style: { marginTop: '12px' } }, banner('warning', reading.warning)) : null,
        reading.requestedMyWords ? h('p', { class: 'hint' }, reading.usedMyWords.length
          ? `Твои слова в тексте: ${reading.usedMyWords.join(', ')}` : 'Твои слова в текст не попали.') : null,
        h('article', { class: 'reader' }, h('h1', { lang: 'pl' }, reading.title), doc.paragraphs.map(paragraph)),
        panel(),
        h('div', { class: 'row wrap', style: { marginTop: '16px' } },
          chip('Фраза', state.phrase, () => { state.phrase = !state.phrase; state.anchor = null; rerender(); }),
          state.phrase ? h('span', { class: 'small muted' }, state.anchor == null ? 'Нажми на первое слово фразы' : 'Теперь на последнее') : null),
        h('p', { class: 'hint', style: { marginTop: '12px' } }, 'Нажми на слово — появится перевод в контексте. Для фразы включи «Фраза» и нажми на первое и последнее слово. Пунктиром подчёркнуты ключевые слова, жёлтым отмечены слова из твоих карточек.'),
        reading.keyWords.length ? sectionHeader('Ключевые слова') : null,
        reading.keyWords.length ? h('div', { class: 'list' }, reading.keyWords.map((k) => listRow({
          title: k.form, lang: 'pl', subtitle: [k.ru, k.base && k.base !== k.form ? `← ${k.base}` : null].filter(Boolean).join(' · '),
          trailing: dedupKeys().has(dedupKey(k.form)) ? tag('в карточках', 'positive') : circle('plus', `В карточку: ${k.form}`, () => keyWordCard(k)),
        }))) : null,
        h('div', { class: 'section stack' },
          generationStatus(),
          session.phase === 'generating' ? null : h('div', { class: 'row wrap' },
            easier(level) ? pill(`Проще · ${easier(level)}`, () => generate({ topic: reading.topic, kind: reading.kind, level: easier(level), useMyWords: reading.requestedMyWords > 0, replace: true }), { kind: 'secondary', size: 'medium' }) : null,
            harder(level) ? pill(`Сложнее · ${harder(level)}`, () => generate({ topic: reading.topic, kind: reading.kind, level: harder(level), useMyWords: reading.requestedMyWords > 0, replace: true }), { kind: 'secondary', size: 'medium' }) : null,
            pill('Другой текст', () => generate({ topic: reading.topic, kind: reading.kind, level, useMyWords: reading.requestedMyWords > 0, replace: true }), { kind: 'secondary', size: 'medium', iconName: 'refresh' }))));
    },
  };
}

registerRoot('reading', hub);

export const emptyReading = () => emptyState('Нет текста', null);
