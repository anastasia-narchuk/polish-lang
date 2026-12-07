// Components of the design system (ios/PolishLang/UI/Design/Components.swift).
import { DIACRITIC_LETTERS } from '../core/text.js';
import { h, icon, insertAtCaret } from './dom.js';

export function pill(label, onclick, { kind = 'primary', size = 'large', iconName, disabled, block, type = 'button', title } = {}) {
  const classes = ['pill', kind !== 'primary' && kind, size !== 'large' && size, block && 'block'].filter(Boolean).join(' ');
  return h('button', { class: classes, type, onclick, disabled, title }, iconName && icon(iconName, size === 'small' ? 16 : 18), label);
}

export function circle(iconName, label, onclick, { large, disabled } = {}) {
  return h('button', { class: `circle${large ? ' large' : ''}`, type: 'button', 'aria-label': label, title: label, onclick, disabled }, icon(iconName, 20));
}

export function chip(label, selected, onclick, { small } = {}) {
  return h('button', { class: `chip${small ? ' small' : ''}`, type: 'button', 'aria-pressed': selected ? 'true' : 'false', onclick }, label);
}

export function segmented(options, value, onChange, { label } = {}) {
  return h('div', { class: 'segmented', role: 'group', 'aria-label': label },
    options.map(([key, title]) => h('button', { type: 'button', 'aria-pressed': key === value ? 'true' : 'false', onclick: () => onChange(key) }, title)));
}

export function card(children, { tight, cls } = {}) {
  return h('div', { class: ['card', tight && 'tight', cls].filter(Boolean).join(' ') }, children);
}

export function feature(kind, children) {
  return h('section', { class: `feature feature-${kind}` }, children);
}

export function sectionHeader(title, trailing) {
  return h('div', { class: 'section-header' }, h('h2', null, title), trailing);
}

export function banner(style, content, action) {
  const glyph = { positive: 'check', warning: 'alert', negative: 'alert' }[style] ?? 'bulb';
  return h('div', { class: `banner ${style ?? ''}`, role: style === 'negative' ? 'alert' : null },
    icon(glyph, 20), h('div', { class: 'grow' }, content), action);
}

export function tag(text, style) {
  return h('span', { class: `tag ${style ?? ''}` }, text);
}

export function progress(fraction, label) {
  return h('div', { class: 'progress', role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(fraction * 100) },
    h('span', { style: { width: `${Math.max(0, Math.min(1, fraction)) * 100}%` } }));
}

export function working(text, onStop) {
  return h('div', { class: 'working', role: 'status' }, h('span', { class: 'spinner' }), h('span', { class: 'grow' }, text),
    onStop && pill('Стоп', onStop, { kind: 'secondary', size: 'small', iconName: 'stop' }));
}

export function field(label, control, hint) {
  return h('label', { class: 'field' }, label && h('span', null, label), control, hint && h('p', { class: 'hint' }, hint));
}

export function input(value, oninput, props = {}) {
  return h('input', { type: 'text', value, oninput: (e) => oninput(e.target.value), autocomplete: 'off', spellcheck: 'false', ...props });
}

export function textarea(value, oninput, props = {}) {
  return h('textarea', { value, oninput: (e) => oninput(e.target.value), spellcheck: 'false', ...props });
}

/** The ą ć ę ł ń ó ś ź ż bar: inserts the letter into the last focused field. */
export function lettersBar(getField) {
  const press = (letter) => (e) => {
    e.preventDefault();
    const target = getField();
    if (target) insertAtCaret(target, letter);
  };
  return h('div', { class: 'letters', 'aria-label': 'Польские буквы' },
    DIACRITIC_LETTERS.map((letter) => h('button', { type: 'button', onmousedown: (e) => e.preventDefault(), onclick: press(letter), tabindex: -1 }, letter)));
}

export function toggleRow(title, checked, onChange, hint) {
  const id = `t${Math.random().toString(36).slice(2, 8)}`;
  return h('div', { class: 'toggle-row' },
    h('label', { class: 'grow', for: id }, h('div', { class: 'headline' }, title), hint && h('p', { class: 'hint' }, hint)),
    h('input', { id, type: 'checkbox', role: 'switch', class: 'switch', checked, onchange: (e) => onChange(e.target.checked) }));
}

export function stepper(value, { min, max, step = 1, unit = '', onChange }) {
  return h('div', { class: 'stepper' },
    circle('back', 'Меньше', () => onChange(Math.max(min, value - step)), { disabled: value <= min }),
    h('output', null, `${value}${unit}`),
    circle('next', 'Больше', () => onChange(Math.min(max, value + step)), { disabled: value >= max }));
}

export function emptyState(title, text, actions) {
  return h('div', { class: 'empty' }, h('div', { class: 'title3' }, title), text && h('p', null, text), actions && h('div', { class: 'row wrap', style: { justifyContent: 'center' } }, actions));
}

export function listRow({ title, subtitle, trailing, onclick, iconName, lang }) {
  return h(onclick ? 'button' : 'div', { class: 'list-row', type: onclick ? 'button' : null, onclick },
    iconName && h('span', { class: 'icon-circle' }, icon(iconName, 20)),
    h('div', { class: 'grow' }, h('div', { class: 'headline', lang }, title), subtitle && h('div', { class: 'small muted' }, subtitle)),
    trailing, onclick && icon('next', 18));
}

/** A file picker for photos, shown as a pill. Calls back with the chosen files. */
export function photoPicker(label, onFiles, { multiple = true, accept = 'image/jpeg,image/png,image/webp,image/gif', disabled } = {}) {
  const fileInput = h('input', { type: 'file', accept, multiple, class: 'hidden', onchange: (e) => { onFiles([...e.target.files]); e.target.value = ''; } });
  return h('span', null, fileInput, pill(label, () => fileInput.click(), { kind: 'secondary', size: 'medium', iconName: 'camera', disabled }));
}

export function thumbs(files, onRemove, { big } = {}) {
  return h('div', { class: `thumbs${big ? ' big' : ''}` }, files.map((file, index) => {
    const url = URL.createObjectURL(file);
    return h('div', { style: { position: 'relative' } },
      h('img', { src: url, alt: `Фото ${index + 1}`, onload: () => URL.revokeObjectURL(url) }),
      onRemove && h('button', { class: 'circle', type: 'button', 'aria-label': `Убрать фото ${index + 1}`, style: { position: 'absolute', top: '4px', right: '4px', width: '28px', height: '28px' }, onclick: () => onRemove(index) }, icon('close', 14)));
  }));
}
