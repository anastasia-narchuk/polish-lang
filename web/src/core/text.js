// Text helpers for Polish, ported from ios/PolishLang/Core/Text/PolishText.swift.

export const DIACRITIC_LETTERS = ['ą', 'ć', 'ę', 'ł', 'ń', 'ó', 'ś', 'ź', 'ż'];

const FOLD = {
  'ą': 'a', 'ć': 'c', 'ę': 'e', 'ł': 'l', 'ń': 'n', 'ó': 'o', 'ś': 's', 'ź': 'z', 'ż': 'z',
  'Ą': 'A', 'Ć': 'C', 'Ę': 'E', 'Ł': 'L', 'Ń': 'N', 'Ó': 'O', 'Ś': 'S', 'Ź': 'Z', 'Ż': 'Z',
};

const LETTER = /[\p{L}\p{M}]/u;
const LETTER_OR_NUMBER = /[\p{L}\p{M}\p{N}]/u;
const CYRILLIC = /[Ѐ-ԯ]/u;

export const nfc = (text) => String(text ?? '').normalize('NFC');

export const trimmed = (text) => String(text ?? '').trim();

/** Trims and replaces any run of whitespace (line breaks included) with one space. */
export const collapse = (text) => String(text ?? '').split(/\s+/u).filter(Boolean).join(' ');

/** "książce" → "ksiazce". */
export const fold = (text) => Array.from(nfc(text), (c) => FOLD[c] ?? c).join('');

export const isLetter = (c) => LETTER.test(c);

export const isUpper = (c) => c !== c.toLowerCase() && c === c.toUpperCase();

export const isLower = (c) => c !== c.toUpperCase() && c === c.toLowerCase();

function runs(text, belongs) {
  const result = [];
  let current = '';
  for (const c of text) {
    if (belongs(c)) {
      current += c;
    } else if (current) {
      result.push(current);
      current = '';
    }
  }
  if (current) result.push(current);
  return result;
}

/** Maximal runs of letters. The reader uses the same rule to make words tappable. */
export const words = (text) => runs(String(text ?? ''), isLetter);

export const wordCount = (text) => words(text).length;

/** Same form or not: lower case, no punctuation, single spaces. Diacritics are kept. */
export const dedupKey = (text) => runs(nfc(text).toLowerCase(), (c) => LETTER_OR_NUMBER.test(c)).join(' ');

export const containsCyrillic = (text) => CYRILLIC.test(String(text ?? ''));

/** ASCII slug: "przy rzece" → "przy-rzece". */
export function slug(text, maxLength = 40) {
  let out = '';
  for (const c of fold(text).toLowerCase()) {
    if (out.length >= maxLength) break;
    if (/[a-z0-9]/.test(c)) {
      out += c;
    } else if (out && !out.endsWith('-')) {
      out += '-';
    }
  }
  return out.replace(/-+$/, '');
}

/** FNV-1a, 32 bits, as 8 hex digits: the same on every launch and in the iOS app. */
export function stableHash(text) {
  let hash = 2166136261;
  for (const byte of new TextEncoder().encode(nfc(text))) {
    hash ^= byte;
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** First `count` characters (code points), like Swift's prefix. */
export const prefix = (text, count) => Array.from(String(text ?? '')).slice(0, count).join('');

/** "1 слово", "3 слова", "11 слов". */
export function plural(count, one, few, many) {
  const mod100 = Math.abs(count) % 100;
  const mod10 = Math.abs(count) % 10;
  let word = many;
  if (mod100 >= 11 && mod100 <= 14) word = many;
  else if (mod10 === 1) word = one;
  else if (mod10 >= 2 && mod10 <= 4) word = few;
  return `${count} ${word}`;
}

export const wordsRu = (count) => plural(count, 'слово', 'слова', 'слов');

export const uid = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

export function shuffled(array, random = Math.random) {
  const copy = array.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
