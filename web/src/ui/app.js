// The shell: tabs, a navigation stack per tab, toasts, and the shared app state.
import { store } from '../platform/store.js';
import { dedupKey } from '../core/text.js';
import { DEFAULT_WRITING_SETTINGS } from '../core/writing.js';
import { append, clear, h, icon } from './dom.js';
import { banner } from './components.js';

export const TABS = [
  ['reading', 'Чтение', 'book'],
  ['cards', 'Карточки', 'cards'],
  ['writing', 'Письмо', 'pen'],
  ['prefs', 'Настройки', 'sliders'],
];

const roots = {};
const stacks = Object.fromEntries(TABS.map(([t]) => [t, []]));
let tab = 'cards';
let root = null;
let toastTimer = null;

export function registerRoot(name, factory) { roots[name] = factory; }

function stackOf(name) {
  if (!stacks[name].length) stacks[name].push(roots[name]());
  return stacks[name];
}

const currentStack = () => stackOf(tab);

export const currentScreen = () => currentStack()[currentStack().length - 1];

/** Shows the change in tab `name`: at once if it is in view, otherwise a toast says where to look. */
function reveal(name) {
  if (name === tab) render({ top: true });
  else toast(`Готово — открой вкладку «${TABS.find(([t]) => t === name)[1]}»`);
}

/**
 * Opens a screen. A screen that opens after Claude's reply passes `from`, the tab the request came
 * from: if another tab is in view by then, the screen opens there all the same, not in the tab in view.
 * With `replace`, it takes the place of the tab's top screen.
 */
export function push(screen, { from = tab, replace = false } = {}) {
  const stack = stackOf(from);
  if (replace && stack.length > 1) stack.pop()?.onLeave?.();
  stack.push(screen);
  reveal(from);
}

export function back() {
  const stack = currentStack();
  if (stack.length > 1) stack.pop()?.onLeave?.();
  render({ top: true });
}

/** Back to the tab's first screen, then optionally to a new one. */
export function popToRoot(next, { from = tab } = {}) {
  const stack = stackOf(from);
  while (stack.length > 1) stack.pop()?.onLeave?.();
  if (next) stack.push(next);
  if (from === tab || next) reveal(from);
}

export function switchTab(name, screen) {
  tab = name;
  try { localStorage.setItem('polish-lang:tab', name); } catch { /* not important */ }
  if (screen) popToRoot(screen);
  else render({ top: true });
}

export const activeTab = () => tab;

/** Re-renders the visible screen, keeping the focused field, its caret and the scroll position. */
export function rerender() { render({ top: false }); }

function render({ top }) {
  if (!root) return;
  const stack = currentStack();
  const screen = stack[stack.length - 1];
  const focused = document.activeElement;
  const focusKey = focused?.dataset?.key;
  const selection = focusKey && 'selectionStart' in focused ? [focused.selectionStart, focused.selectionEnd] : null;
  const scroll = window.scrollY;
  const title = typeof screen.title === 'function' ? screen.title() : screen.title;
  append(clear(root), [
    stack.length > 1
      ? h('header', { class: 'topbar' },
        h('button', { class: 'circle', type: 'button', 'aria-label': 'Назад', onclick: back }, icon('back', 20)),
        h('div', { class: 'topbar-title' }, title ?? ''), screen.actions?.())
      : null,
    store.status ? h('div', { class: 'status-bar' }, banner('warning', store.status)) : null,
    h('main', { class: 'screen', id: 'main' }, screen.render()),
    h('nav', { class: 'tabbar', 'aria-label': 'Разделы' }, TABS.map(([name, label, glyph]) => h('button', {
      class: 'tab', type: 'button', 'aria-current': name === tab ? 'page' : null,
      onclick: () => (name === tab ? popToRoot() : switchTab(name)),
    }, icon(glyph, 22), label))),
    h('div', { class: 'toast', id: 'toast', role: 'status', 'aria-live': 'polite' }),
  ]);
  if (focusKey) {
    const again = root.querySelector(`[data-key="${CSS.escape(focusKey)}"]`);
    if (again) {
      again.focus({ preventScroll: true });
      if (selection && again.setSelectionRange) again.setSelectionRange(...selection);
    }
  }
  window.scrollTo(0, top ? 0 : scroll);
  document.title = title ? `${title} · Po polsku` : 'Po polsku';
}

export function toast(text) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = text;
  el.classList.add('shown');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('shown'), 2800);
}

export function start(element) {
  root = element;
  try {
    const saved = localStorage.getItem('polish-lang:tab');
    if (saved && roots[saved]) tab = saved;
  } catch { /* first visit */ }
  store.onStatus = () => rerender();
  render({ top: true });
}

// MARK: Shared state

export const DEFAULT_PREFS = {
  readingLevel: 'B1',
  autosaveTexts: true,
  wantBase: true,
  photoMode: 'highlighted',
  model: 'sonnet',
  writing: DEFAULT_WRITING_SETTINGS,
  writingStep: 'akapit',
  egzaminUnlocked: false,
  nextExamLength: 'short',
};

export function prefs() {
  const saved = store.doc('prefs') ?? {};
  return { ...DEFAULT_PREFS, ...saved, writing: { ...DEFAULT_WRITING_SETTINGS, ...(saved.writing ?? {}) } };
}

export function setPrefs(patch) {
  store.setDoc('prefs', { ...prefs(), ...patch });
}

export const cards = () => store.all('cards').sort((a, b) => b.created - a.created);

export const dedupKeys = () => new Set(store.all('cards').map((c) => dedupKey(c.pl)));

export const knownForms = () => store.all('cards').flatMap((c) => [c.pl, c.base].filter(Boolean));

export function addCards(list) {
  for (const card of list) store.put('cards', card);
}

export const mistakes = () => store.doc('mistakes') ?? [];

export function addMistake(mistake) {
  store.setDoc('mistakes', [mistake, ...mistakes()].slice(0, 500));
}

export const mistakeCardIds = () => new Set(mistakes().map((m) => m.cardId));
