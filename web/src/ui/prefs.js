// "Настройки": Claude, cards, reading, writing, data.
import { PHOTO_MODES } from '../core/prompts.js';
import { LEVELS, levelSummary } from '../core/reader.js';
import { DEFAULT_WRITING_SETTINGS } from '../core/writing.js';
import { MODEL_CHOICES, ask, describe, getSample } from '../platform/ai.js';
import { store } from '../platform/store.js';
import { prefs, registerRoot, rerender, setPrefs, toast } from './app.js';
import { banner, card, pill, sectionHeader, segmented, stepper, toggleRow, working } from './components.js';
import { h } from './dom.js';

function screen() {
  const state = { ping: 'idle', pingText: '', confirmWipe: false, claude: null };
  getSample().then((s) => { state.claude = Boolean(s); rerender(); });

  async function ping() {
    state.ping = 'busy';
    rerender();
    try {
      const reply = await ask('Odpowiedz jednym słowem po polsku: jaki jest dziś dzień tygodnia, jeśli wczoraj był poniedziałek?', { kind: 'ping', model: prefs().model, fresh: true });
      state.ping = 'ok';
      state.pingText = `Claude ответил: ${reply.trim().slice(0, 80)}`;
    } catch (error) {
      state.ping = 'failed';
      state.pingText = describe(error);
    }
    rerender();
  }

  async function exportJSON() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(store.exportAll(), null, 2));
      toast('Все данные скопированы в буфер обмена как JSON');
    } catch {
      toast('Браузер не дал доступ к буферу обмена');
    }
  }

  return {
    title: 'Настройки',
    render() {
      const p = prefs();
      const w = p.writing;
      const setWriting = (patch) => { setPrefs({ writing: { ...w, ...patch } }); rerender(); };
      const counts = { cards: store.all('cards').length, readings: store.all('readings').length, writings: store.all('writings').length };
      return h('div', null,
        h('h1', { class: 'large-title' }, 'Настройки'),
        sectionHeader('Claude'),
        card(h('div', { class: 'stack' },
          state.claude === null ? working('Подключаюсь к Claude…')
            : state.claude ? h('p', { style: { margin: 0 } }, 'Запросы идут через твою подписку Claude: ключ API не нужен. При первом запросе Claude спросит разрешение.')
              : banner('warning', 'Claude здесь недоступен: открой эту страницу на claude.ai, чтобы работали перевод, тексты и проверка.'),
          segmented(Object.entries(MODEL_CHOICES).map(([k, v]) => [k, v.split(' — ')[0]]), p.model, (m) => { setPrefs({ model: m }); rerender(); }, { label: 'Модель' }),
          h('p', { class: 'hint' }, `${MODEL_CHOICES[p.model]}. В приложении для iPhone — Claude Sonnet 5.5; быстрая модель дешевле для лимитов подписки, но ошибается чаще.`),
          state.ping === 'busy' ? working('Проверяю…') : h('div', { class: 'row wrap' }, pill('Проверить подключение', ping, { kind: 'secondary', size: 'medium' })),
          state.ping === 'ok' ? banner('positive', state.pingText) : state.ping === 'failed' ? banner('negative', state.pingText) : null)),
        sectionHeader('Карточки'),
        card(h('div', null,
          toggleRow('Определять начальную форму', p.wantBase, (v) => { setPrefs({ wantBase: v }); rerender(); },
            'AI добавит начальную форму, грамматическую пометку и чередование даже к словам с готовым переводом. Если выключить, такие слова сохраняются сразу.'),
          h('div', { class: 'stack', style: { gap: '8px', paddingTop: '14px' } }, h('div', { class: 'headline' }, 'Фото: что распознавать'),
            segmented(Object.entries(PHOTO_MODES), p.photoMode, (m) => { setPrefs({ photoMode: m }); rerender(); }))), { tight: true }),
        sectionHeader('Чтение'),
        card(h('div', null,
          h('div', { class: 'stack', style: { gap: '8px', paddingBottom: '14px' } }, h('div', { class: 'headline' }, 'Уровень текстов'),
            segmented(LEVELS.map((l) => [l, l]), p.readingLevel, (l) => { setPrefs({ readingLevel: l }); rerender(); }),
            h('p', { class: 'hint' }, levelSummary(p.readingLevel))),
          toggleRow('Сохранять тексты в историю', p.autosaveTexts, (v) => { setPrefs({ autosaveTexts: v }); rerender(); }, 'Последние 100 текстов.')), { tight: true }),
        sectionHeader('Письмо'),
        card(h('div', { class: 'stack' },
          h('div', { class: 'headline' }, 'Уровень экзамена'),
          segmented([['B1', 'B1'], ['B2', 'B2']], w.examLevel, (l) => setWriting({ examLevel: l })),
          ...[['wordsB1', 'B1'], ['wordsB2', 'B2']].flatMap(([key, lvl]) => [
            h('div', { class: 'row between' }, h('span', { class: 'grow' }, `${lvl}: короткая форма`), stepper(w[key].short, { min: 20, max: 400, step: 10, unit: ' слов', onChange: (v) => setWriting({ [key]: { ...w[key], short: v } }) })),
            h('div', { class: 'row between' }, h('span', { class: 'grow' }, `${lvl}: длинная форма`), stepper(w[key].long, { min: 50, max: 600, step: 10, unit: ' слов', onChange: (v) => setWriting({ [key]: { ...w[key], long: v } }) })),
          ]),
          h('div', { class: 'row between' }, h('span', { class: 'grow' }, 'Баллы: короткое задание'), stepper(w.points.short, { min: 0, max: 30, onChange: (v) => setWriting({ points: { short: v, long: 30 - v } }) })),
          h('p', { class: 'hint' }, `Длинное задание — ${w.points.long} баллов: вместе 30, как в модуле письма.`),
          pill('Вернуть по умолчанию', () => setWriting(DEFAULT_WRITING_SETTINGS), { kind: 'tertiary', size: 'medium' }))),
        sectionHeader('Данные'),
        card(h('div', { class: 'stack' },
          h('p', { style: { margin: 0 } }, store.describeMode()),
          h('p', { class: 'hint' }, `Карточек: ${counts.cards} · текстов для чтения: ${counts.readings} · письменных работ: ${counts.writings}`),
          h('div', { class: 'row wrap' }, pill('Скопировать всё как JSON', exportJSON, { kind: 'secondary', size: 'medium', iconName: 'copy' })),
          state.confirmWipe
            ? banner('negative', 'Удалить все карточки, тексты, работы и настройки? Это нельзя отменить.', h('div', { class: 'row' },
              pill('Удалить всё', () => { store.clearAll(); state.confirmWipe = false; toast('Все данные удалены'); rerender(); }, { kind: 'destructive', size: 'small' }),
              pill('Отмена', () => { state.confirmWipe = false; rerender(); }, { kind: 'tertiary', size: 'small' })))
            : pill('Удалить все данные', () => { state.confirmWipe = true; rerender(); }, { kind: 'destructive', size: 'medium', iconName: 'trash' }))),
        h('p', { class: 'hint section' }, 'Po polsku — веб-копия приложения для iPhone, чтобы протестировать функции и дизайн. Исходники: репозиторий polish-lang, папка web.'));
    },
  };
}

registerRoot('prefs', screen);
