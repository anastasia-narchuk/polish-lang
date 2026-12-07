// "Карточки" (TZ 1): the hub, adding words (one, a list, photos), the check screen, review, mistakes.
import {
  CARD_SOURCES, ERROR_TYPES, MAX_BOX, StudySession, applyEnrichResult, applyFix, draftNeedsAI, dueCards, enrichInput,
  formLine, makeDraft, nextDueDate, parseList, practiceCards, prepareDrafts, saveDrafts, saveMessage,
} from '../core/cards.js';
import { enrichPrompt, photoPrompt, PHOTO_MODES } from '../core/prompts.js';
import { enrichResults, photoItems } from '../core/parsers.js';
import { plural, wordsRu } from '../core/text.js';

const cardsRu = (n) => plural(n, 'карточка', 'карточки', 'карточек');
import { ask, describe, getLimits } from '../platform/ai.js';
import { store } from '../platform/store.js';
import {
  addCards, addMistake, back, cards, dedupKeys, mistakes, popToRoot, prefs, push, registerRoot, rerender, setPrefs, toast,
} from './app.js';
import {
  banner, card, chip, emptyState, feature, field, input, lettersBar, listRow, photoPicker, pill, progress, sectionHeader,
  segmented, tag, textarea, thumbs, working,
} from './components.js';
import { formatDate, h, icon } from './dom.js';

const BATCH = 40;
const MAX_PHOTOS = 3;

// MARK: Hub

function hub() {
  return {
    title: 'Карточки',
    render() {
      const all = cards();
      const now = Date.now();
      const due = all.filter((c) => c.due <= now).length;
      const learned = all.filter((c) => c.box >= MAX_BOX).length;
      const next = nextDueDate(all, now);
      return h('div', null,
        h('h1', { class: 'large-title' }, 'Карточки'),
        feature('cards', [
          h('div', { class: 'row between' }, h('div', { class: 'tiny accent' }, 'ПОВТОРЕНИЕ'), h('span', { class: 'icon-circle' }, icon('cards', 22))),
          h('div', null, h('div', { class: 'big-number' }, String(due)),
            h('div', { class: 'muted' }, all.length === 0 ? 'Карточек пока нет — добавь первые слова'
              : due === 1 ? 'карточка ждёт повторения' : due > 0 ? `${cardsRu(due).replace(/^\d+ /u, '')} ждут повторения` : next ? `Следующее повторение ${formatDate(next)}` : 'Всё повторено')),
          all.length ? h('div', { class: 'stack', style: { gap: '8px' } }, progress(learned / Math.max(1, all.length), 'Выучено'),
            h('div', { class: 'small muted' }, `Выучено ${learned} из ${all.length}`)) : null,
          h('div', { class: 'row wrap' },
            all.length ? pill(due > 0 ? 'Повторить' : 'Потренироваться ещё', startStudy, { kind: 'inverse' }) : null,
            pill('Добавить слова', () => push(addWords()), { kind: all.length ? 'on-feature' : 'inverse', iconName: 'plus' })),
        ]),
        all.length ? h('div', { class: 'list section' },
          listRow({ title: 'Все карточки', subtitle: cardsRu(all.length), iconName: 'list', onclick: () => push(cardList()) }),
          listRow({ title: 'Ошибки', subtitle: mistakes().length ? `Последние и по типам: ${mistakes().length}` : 'Пока ни одной', iconName: 'alert', onclick: () => push(mistakesScreen()) }))
          : null);
    },
  };
}

function startStudy() {
  const all = cards();
  const now = Date.now();
  const due = dueCards(all, now, 20);
  const selection = due.length ? due : practiceCards(all, 10);
  if (selection.length) push(study(selection));
}

// MARK: Adding words

function addWords() {
  const state = { mode: 'one', pl: '', ru: '', base: '', list: '', photos: [], photoMode: prefs().photoMode, busy: false, error: '', controller: null, imagesAllowed: null };
  let lastField = null;
  const remember = (el) => { el.addEventListener('focus', () => { lastField = el; }); return el; };
  getLimits().then((limits) => { state.imagesAllowed = Boolean(limits?.images); rerender(); });

  function toReview(entries, source, photos = []) {
    const { wantBase } = prefs();
    const drafts = entries.map((e) => makeDraft(e, source, e.lowConfidence));
    const prepared = prepareDrafts(drafts, dedupKeys());
    if (!prepared.drafts.length) {
      toast(prepared.duplicates ? `Уже есть в карточках. Пропущено повторов: ${prepared.duplicates}` : 'Нечего добавлять');
      return;
    }
    if (!wantBase && prepared.drafts.every((d) => d.ru.trim())) {
      const result = saveDrafts(prepared.drafts, dedupKeys());
      addCards(result.cards);
      toast(saveMessage(result));
      popToRoot(null, { from: 'cards' });
      return;
    }
    push(review(prepared.drafts, prepared.duplicates, source, photos), { from: 'cards' });
  }

  async function recognize() {
    state.busy = true;
    state.error = '';
    state.controller = new AbortController();
    rerender();
    try {
      const text = await ask(photoPrompt(state.photoMode), { kind: 'photo', model: prefs().model, images: state.photos, fresh: true, signal: state.controller.signal });
      const items = photoItems(text);
      state.busy = false;
      if (!items.length) {
        state.error = 'На фото не нашлось польских слов.';
        rerender();
        return;
      }
      toReview(items, 'photo', state.photos);
    } catch (error) {
      state.busy = false;
      if (error.code !== 'cancelled') state.error = describe(error);
      rerender();
    }
  }

  return {
    title: 'Добавить слова',
    render() {
      const body = [];
      if (state.mode === 'one') {
        body.push(
          field('Слово или фраза', remember(input(state.pl, (v) => { state.pl = v; }, { 'data-key': 'pl', lang: 'pl', placeholder: 'rzece' })),
            'В той форме, как встретилось: rzece, poszłam, przy rzece'),
          field('Перевод', remember(input(state.ru, (v) => { state.ru = v; }, { 'data-key': 'ru', placeholder: 'необязательно' })),
            'Без перевода AI подберёт его сам — так, чтобы по нему вспоминалась именно эта форма.'),
          field('Начальная форма', remember(input(state.base, (v) => { state.base = v; }, { 'data-key': 'base', lang: 'pl', placeholder: 'необязательно: rzeka' }))),
          lettersBar(() => lastField),
          pill('Добавить', () => {
            if (!state.pl.trim()) return;
            toReview([{ pl: state.pl, ru: state.ru, base: state.base }], 'manual');
          }, { block: true, iconName: 'plus' }),
        );
      } else if (state.mode === 'list') {
        body.push(
          field('Список', remember(textarea(state.list, (v) => { state.list = v; }, { 'data-key': 'list', lang: 'pl', rows: 8, placeholder: 'rzece [rzeka] — реке\nposzłam\nprzy rzece' })),
            'Строка — слово или фраза. Перевод — через тире с пробелами или Tab, начальная форма — в [квадратных скобках]. Одна строка без тире делится по запятым.'),
          lettersBar(() => lastField),
          pill('Разобрать и добавить', () => {
            const entries = parseList(state.list);
            if (entries.length) toReview(entries, 'list');
            else toast('Список пуст');
          }, { block: true }),
        );
      } else {
        body.push(
          segmented(Object.entries(PHOTO_MODES), state.photoMode, (m) => { state.photoMode = m; setPrefs({ photoMode: m }); rerender(); }, { label: 'Что распознать' }),
          h('p', { class: 'hint' }, `До ${MAX_PHOTOS} фото за раз. «Только выделенное» — подчёркнутые, обведённые, выделенные маркером слова и слова на полях.`),
          state.imagesAllowed === false ? banner('warning', 'В этом окне Claude не принимает фото.') : null,
          state.photos.length ? thumbs(state.photos, (i) => { state.photos.splice(i, 1); rerender(); }) : null,
          h('div', { class: 'row wrap' },
            photoPicker(state.photos.length ? 'Добавить фото' : 'Выбрать фото', (files) => { state.photos = [...state.photos, ...files].slice(0, MAX_PHOTOS); rerender(); },
              { disabled: state.busy || state.photos.length >= MAX_PHOTOS || state.imagesAllowed === false }),
            pill('Распознать', recognize, { disabled: !state.photos.length || state.busy })),
          state.busy ? working('Читаю фото…', () => state.controller?.abort()) : null,
        );
      }
      return h('div', { class: 'stack' },
        segmented([['one', 'Слово'], ['list', 'Список'], ['photo', 'Фото']], state.mode, (m) => { state.mode = m; state.error = ''; rerender(); }, { label: 'Как добавить' }),
        state.error ? banner('negative', state.error) : null,
        ...body);
    },
  };
}

// MARK: The check screen before saving (TZ 1, section 3)

function review(drafts, duplicates, source, photos) {
  const state = { drafts, busy: false, failure: '', controller: null };
  const { wantBase } = prefs();
  const pending = () => state.drafts.filter((d) => !d.answered && draftNeedsAI(d, wantBase));

  async function enrich() {
    const indices = state.drafts.map((d, i) => (!d.answered && draftNeedsAI(d, wantBase) ? i : -1)).filter((i) => i >= 0);
    if (!indices.length || state.busy) return;
    state.busy = true;
    state.failure = '';
    state.controller = new AbortController();
    rerender();
    try {
      for (let start = 0; start < indices.length; start += BATCH) {
        const batch = indices.slice(start, start + BATCH);
        const text = await ask(enrichPrompt(batch.map((i) => enrichInput(state.drafts[i]))), { kind: 'enrich', model: prefs().model, signal: state.controller.signal });
        const results = enrichResults(text, batch.length);
        batch.forEach((i, k) => applyEnrichResult(state.drafts[i], results[k]));
        rerender();
      }
    } catch (error) {
      if (error.code !== 'cancelled') state.failure = describe(error);
    }
    state.busy = false;
    rerender();
  }

  function save() {
    const result = saveDrafts(state.drafts, dedupKeys(), { photoId: null });
    addCards(result.cards);
    toast(saveMessage(result) + (result.skippedDuplicates ? `. Пропущено повторов: ${result.skippedDuplicates}` : ''));
    popToRoot();
  }

  const row = (d) => {
    const set = (key) => (v) => { d[key] = v; };
    return h('div', { class: `draft-row${d.include ? '' : ' off'}` },
      h('div', { class: 'row' },
        h('input', { type: 'checkbox', class: 'check', checked: d.include, 'aria-label': `Сохранить ${d.pl}`, onchange: (e) => { d.include = e.target.checked; rerender(); } }),
        h('div', { class: 'grow headline polish', lang: 'pl' }, d.pl),
        d.lowConfidence ? tag('неуверенно', 'warning') : null,
        !d.isPolish ? tag('не польское', 'negative') : null),
      h('div', { class: 'inputs' },
        input(d.ru, set('ru'), { 'data-key': `ru-${d.id}`, placeholder: d.missingFromReply ? 'нет перевода' : 'перевод', 'aria-label': 'Перевод' }),
        input(d.base, set('base'), { 'data-key': `base-${d.id}`, lang: 'pl', placeholder: 'начальная форма', 'aria-label': 'Начальная форма' })),
      d.form || d.alternation || d.note ? h('div', { class: 'small muted' }, [d.form, d.alternation, d.note].filter(Boolean).join(' · ')) : null,
      d.fix ? h('div', { class: 'row small' }, h('span', { class: 'grow' }, 'Похоже, пишется ', h('b', { lang: 'pl' }, d.fix)),
        pill('Исправить', () => { applyFix(d); rerender(); }, { kind: 'secondary', size: 'small' })) : null,
      d.baseCheck ? banner('warning', d.baseCheck) : null);
  };

  setTimeout(enrich, 0);
  return {
    title: 'Проверка',
    onLeave: () => state.controller?.abort(),
    render() {
      const checked = state.drafts.filter((d) => d.include).length;
      return h('div', { class: 'stack' },
        photos.length ? h('div', null, h('p', { class: 'hint' }, 'Сверь слова с фото.'), thumbs(photos, null)) : null,
        duplicates ? banner(null, `Пропущено повторов: ${duplicates}`) : null,
        state.busy ? working(`AI переводит и проверяет: ${wordsRu(pending().length)}…`, () => state.controller?.abort()) : null,
        state.failure ? banner('negative', state.failure, pill('Ещё раз', enrich, { kind: 'secondary', size: 'small' })) : null,
        !state.busy && !state.failure && pending().length ? pill('Ещё раз', enrich, { kind: 'secondary', size: 'medium', iconName: 'refresh' }) : null,
        card(h('div', { class: 'list' }, state.drafts.map(row)), { tight: true }),
        h('div', { class: 'row end wrap' },
          pill('Отмена', back, { kind: 'tertiary' }),
          pill(`Сохранить (${checked})`, save, { disabled: !checked || state.busy })));
    },
  };
}

// MARK: Review session (TZ 1, section 6)

function diffView(check) {
  return h('div', { class: 'diff polish', lang: 'pl', 'aria-label': `Правильно: ${check.expected}` }, check.diff.map((d) => {
    if (d.op === 'same') return d.e;
    if (d.op === 'sub') return h('span', { class: 'bad' }, d.e);
    if (d.op === 'missing') return h('span', { class: 'missing bad' }, d.e);
    return h('span', { class: 'extra' }, d.g);
  }));
}

function study(selection) {
  const session = new StudySession(selection);
  const VERDICTS = { correct: ['positive', 'Верно'], almost: ['warning', 'Почти'], wrong: ['negative', 'Неверно'] };

  function submit(reveal) {
    const outcome = session.submit(reveal);
    if (!outcome) return;
    const stored = store.get('cards', outcome.card.id);
    if (stored) store.put('cards', { ...stored, box: outcome.card.box, due: outcome.card.due, right: outcome.card.right, wrong: outcome.card.wrong });
    if (outcome.mistake) addMistake(outcome.mistake);
    rerender();
  }

  const onKey = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (session.stage === 'answering') submit(false);
    else { session.next(); rerender(); }
  };

  return {
    title: 'Повторение',
    render() {
      if (session.isFinished) {
        const s = session.summary;
        return h('div', { class: 'stack' },
          feature('study', [
            h('div', { class: 'tiny accent' }, 'ГОТОВО'),
            h('div', { class: 'title1' }, `Пройдено карточек: ${session.total}`),
            h('div', { class: 'row wrap' }, tag(`верно ${s.correct}`, 'positive'), tag(`почти ${s.almost}`, 'warning'), tag(`неверно ${s.wrong}`, 'negative')),
            pill('Готово', () => popToRoot(), { kind: 'inverse' }),
          ]));
      }
      const c = session.current;
      const checked = session.stage === 'checked';
      const answer = input(session.answer, (v) => { session.answer = v; }, {
        'data-key': 'answer', lang: 'pl', placeholder: 'по-польски', 'aria-label': 'Ответ по-польски', onkeydown: onKey, disabled: checked,
        autocapitalize: 'off', autocorrect: 'off',
      });
      setTimeout(() => { if (!checked && document.activeElement !== answer) answer.focus(); }, 0);
      const [style, label] = checked ? VERDICTS[session.revealed ? 'wrong' : session.check.verdict] : [];
      return h('div', { class: 'stack' },
        progress(session.progress, 'Пройдено'),
        feature('study', [
          h('div', { class: 'row between' }, h('span', { class: 'tiny accent' }, `${session.queue.finished + 1} / ${session.total}`), c.topic && c.topic !== 'moje' ? tag(c.topic) : null),
          h('div', { class: 'title1' }, c.ru),
          session.baseHint ? h('div', { class: 'muted' }, 'Начальная форма: ', h('b', { lang: 'pl' }, session.baseHint)) : null,
          session.lettersHint ? h('div', { class: 'muted' }, 'Начинается на: ', h('b', { lang: 'pl' }, session.lettersHint)) : null,
        ]),
        h('div', { class: 'field answer' }, answer),
        checked ? null : lettersBar(() => answer),
        checked
          ? h('div', { class: 'stack' },
            banner(style, h('div', null, h('div', { class: 'headline' }, session.revealed ? 'Ответ' : label),
              session.check.verdict === 'correct' && !session.revealed ? null : diffView(session.check),
              session.check.given && session.check.verdict !== 'correct' ? h('div', { class: 'small' }, 'Твой ответ: ', h('span', { lang: 'pl' }, session.check.given)) : null)),
            formLine(c) ? h('div', { class: 'title3 polish', lang: 'pl' }, formLine(c)) : null,
            c.form || c.note ? h('div', { class: 'muted' }, [c.form, c.note].filter(Boolean).join(' · ')) : null,
            c.example ? card([h('div', { class: 'polish', lang: 'pl' }, c.example), c.exampleRu ? h('div', { class: 'small muted' }, c.exampleRu) : null], { tight: true }) : null,
            h('div', { class: 'small muted' }, `Выучено на ${c.box} из ${MAX_BOX}`),
            pill('Дальше', () => { session.next(); rerender(); }, { block: true }))
          : h('div', { class: 'stack' },
            h('div', { class: 'row wrap' },
              pill('Подсказка', () => { session.nextHint(); rerender(); }, { kind: 'secondary', disabled: !session.canHint, iconName: 'bulb' }),
              pill('Не помню', () => submit(true), { kind: 'tertiary' }),
              h('span', { class: 'grow' }),
              pill('Проверить', () => submit(false))),
            session.hintLevel > 0 ? h('p', { class: 'hint' }, 'Подсказка снижает оценку карточки.') : null));
    },
  };
}

// MARK: All cards and one card

function cardList() {
  const state = { query: '' };
  return {
    title: 'Все карточки',
    render() {
      const q = state.query.trim().toLowerCase();
      const list = cards().filter((c) => !q || [c.pl, c.ru, c.base].some((s) => s.toLowerCase().includes(q)));
      return h('div', { class: 'stack' },
        field(null, input(state.query, (v) => { state.query = v; rerender(); }, { 'data-key': 'q', placeholder: 'Поиск', type: 'search', 'aria-label': 'Поиск' })),
        list.length
          ? h('div', { class: 'list' }, list.map((c) => listRow({
            title: c.pl, lang: 'pl', subtitle: [c.ru, c.base && `← ${c.base}`].filter(Boolean).join(' · '),
            trailing: tag(c.box >= MAX_BOX ? 'выучено' : `${c.box}/${MAX_BOX}`, c.box >= MAX_BOX ? 'positive' : null),
            onclick: () => push(cardDetail(c.id)),
          })))
          : emptyState('Ничего не нашлось', q ? 'Попробуй другое слово.' : 'Добавь первые слова.'));
    },
  };
}

function cardDetail(id) {
  const state = { confirm: false };
  const update = (key) => (value) => {
    const c = store.get('cards', id);
    if (c) store.put('cards', { ...c, [key]: value });
  };
  return {
    title: () => store.get('cards', id)?.pl ?? 'Карточка',
    render() {
      const c = store.get('cards', id);
      if (!c) return emptyState('Карточка удалена', null, pill('Назад', back, { kind: 'secondary' }));
      return h('div', { class: 'stack' },
        field('По-польски', input(c.pl, update('pl'), { 'data-key': 'pl', lang: 'pl' })),
        field('Перевод', input(c.ru, update('ru'), { 'data-key': 'ru' })),
        field('Начальная форма', input(c.base, update('base'), { 'data-key': 'base', lang: 'pl' })),
        field('Форма', input(c.form, update('form'), { 'data-key': 'form' })),
        field('Чередование', input(c.alternation, update('alternation'), { 'data-key': 'alternation' })),
        field('Заметка', input(c.note, update('note'), { 'data-key': 'note' })),
        c.example ? card([h('div', { class: 'small muted' }, 'Пример из текста'), h('div', { class: 'polish', lang: 'pl' }, c.example), c.exampleRu ? h('div', { class: 'small muted' }, c.exampleRu) : null], { tight: true }) : null,
        h('div', { class: 'small muted' }, `Добавлена ${formatDate(c.created)} ${CARD_SOURCES[c.source] ?? ''} · выучено на ${c.box} из ${MAX_BOX} · верно ${c.right}, ошибок ${c.wrong} · повторение ${formatDate(c.due)}`),
        state.confirm
          ? banner('negative', 'Удалить карточку насовсем?', h('div', { class: 'row' },
            pill('Удалить', () => { store.remove('cards', id); toast('Карточка удалена'); back(); }, { kind: 'destructive', size: 'small' }),
            pill('Отмена', () => { state.confirm = false; rerender(); }, { kind: 'tertiary', size: 'small' })))
          : pill('Удалить карточку', () => { state.confirm = true; rerender(); }, { kind: 'destructive', iconName: 'trash' }));
    },
  };
}

// MARK: Mistakes

function mistakesScreen() {
  return {
    title: 'Ошибки',
    render() {
      const list = mistakes();
      if (!list.length) return emptyState('Ошибок пока нет', 'Здесь появятся слова, в которых ты ошиблась при повторении.');
      const counts = {};
      for (const m of list) for (const t of m.types) counts[t] = (counts[t] ?? 0) + 1;
      return h('div', null,
        sectionHeader('По типам'),
        h('div', { class: 'row wrap' }, Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([t, n]) => tag(`${ERROR_TYPES[t] ?? t} · ${n}`, 'ink'))),
        sectionHeader('Последние'),
        h('div', { class: 'list' }, list.slice(0, 40).map((m) => {
          const c = store.get('cards', m.cardId);
          return listRow({ title: `${m.given} → ${m.expected}`, lang: 'pl', subtitle: [c?.ru, m.types.map((t) => ERROR_TYPES[t] ?? t).join(', '), formatDate(m.date)].filter(Boolean).join(' · ') });
        })));
    },
  };
}

registerRoot('cards', hub);

export { addWords };
