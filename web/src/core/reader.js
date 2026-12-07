// The reader (TZ 2): tokens, sentences, selections, occurrences.
// Ported from ios/PolishLang/Core/Text/ReaderDocument.swift and Reading/TextGeneration.swift.
import { containsCyrillic, isLetter, isLower, isUpper, nfc, words, wordsRu } from './text.js';

export const ABBREVIATIONS = new Set([
  'np', 'tzn', 'tj', 'itd', 'itp', 'm.in', 'in', 'ul', 'al', 'pl', 'os', 'godz', 'min', 'dr', 'prof',
  'mgr', 'inż', 'hab', 'ok', 'wg', 'nr', 'tel', 'zob', 'por', 'r', 'w', 'ww', 'jw', 'św', 'p', 's', 'ds', 'sp',
]);

/** Runs of letters (words) and the text between them; ". — " is cut into ". " and "— ". */
export function pieces(text) {
  const result = [];
  const runs = text.match(/[\p{L}\p{M}]+|[^\p{L}\p{M}]+/gu) ?? [];
  let offset = 0;
  for (const run of runs) {
    if (isLetter(run[0])) {
      result.push({ text: run, isWord: true, start: offset });
    } else {
      let segmentStart = 0;
      let sawSpace = false;
      let i = 0;
      for (const c of run) {
        if (/\s/u.test(c)) {
          sawSpace = true;
        } else if (sawSpace) {
          result.push({ text: run.slice(segmentStart, i), isWord: false, start: offset + segmentStart });
          segmentStart = i;
          sawSpace = false;
        }
        i += c.length;
      }
      result.push({ text: run.slice(segmentStart), isWord: false, start: offset + segmentStart });
    }
    offset += run.length;
  }
  return result;
}

/** A sentence ends at . ! ? … unless the next word starts in lower case or the dot closes an abbreviation. */
export function sentenceRanges(list) {
  if (!list.length) return [];
  const ranges = [];
  let start = 0;
  for (let index = 0; index < list.length; index += 1) {
    const piece = list[index];
    if (piece.isWord || !/[.!?…]/u.test(piece.text)) continue;
    const next = list.slice(index + 1).find((p) => p.isWord);
    if (next && isLower(next.text[0])) continue;
    const onlyDots = !/[!?…]/u.test(piece.text);
    if (onlyDots && index > 0 && list[index - 1].isWord) {
      const previous = list[index - 1].text;
      const isInitial = Array.from(previous).length === 1 && isUpper(previous);
      if (ABBREVIATIONS.has(previous.toLowerCase()) || isInitial) continue;
    }
    ranges.push([start, index + 1]);
    start = index + 1;
  }
  if (start < list.length) ranges.push([start, list.length]);
  return ranges;
}

export class ReaderDocument {
  constructor(paragraphTexts) {
    let nextId = 0;
    this.paragraphs = paragraphTexts.map((raw, p) => {
      const text = nfc(raw);
      const list = pieces(text);
      const sentences = sentenceRanges(list);
      const tokens = [];
      sentences.forEach(([from, to], s) => {
        for (let k = from; k < to; k += 1) {
          const piece = list[k];
          tokens.push({ id: nextId, paragraph: p, text: piece.text, isWord: piece.isWord, sentence: s,
            start: piece.start, end: piece.start + piece.text.length });
          nextId += 1;
        }
      });
      return { id: p, text, tokens, sentences };
    });
  }

  get wordCount() {
    return this.paragraphs.reduce((sum, p) => sum + p.tokens.filter((t) => t.isWord).length, 0);
  }

  token(id) {
    for (const p of this.paragraphs) {
      if (!p.tokens.length) continue;
      const first = p.tokens[0].id;
      const last = p.tokens[p.tokens.length - 1].id;
      if (id >= first && id <= last) return p.tokens[id - first];
    }
    return null;
  }

  /** A word, or a phrase from one word to another within a paragraph (in either order). */
  selection(startId, endId) {
    const a = this.token(Math.min(startId, endId));
    const b = this.token(Math.max(startId, endId));
    if (!a || !b || !a.isWord || !b.isWord || a.paragraph !== b.paragraph) return null;
    const p = this.paragraphs[a.paragraph];
    const [firstFrom] = p.sentences[a.sentence];
    const [, lastTo] = p.sentences[b.sentence];
    const sentenceStart = p.tokens[firstFrom].start;
    const sentenceEnd = p.tokens[lastTo - 1].end;
    return {
      paragraph: a.paragraph,
      first: a.id,
      last: b.id,
      text: p.text.slice(a.start, b.end),
      sentence: p.text.slice(sentenceStart, sentenceEnd).trim(),
      isPhrase: a.id !== b.id,
    };
  }

  /** Token ids of every occurrence of the phrases (case-insensitive, whole words). */
  occurrences(phrases) {
    const patterns = phrases.map((ph) => words(nfc(ph).toLowerCase())).filter((w) => w.length);
    const result = new Set();
    if (!patterns.length) return result;
    for (const p of this.paragraphs) {
      const ws = p.tokens.filter((t) => t.isWord);
      const lowered = ws.map((t) => t.text.toLowerCase());
      for (let start = 0; start < ws.length; start += 1) {
        for (const pattern of patterns) {
          if (pattern[0] !== lowered[start]) continue;
          const end = start + pattern.length;
          if (end > ws.length || pattern.some((w, k) => lowered[start + k] !== w)) continue;
          for (let id = ws[start].id; id <= ws[end - 1].id; id += 1) result.add(id);
        }
      }
    }
    return result;
  }
}

// MARK: Levels and kinds

const RANGES = { A1: [60, 90], A2: [90, 130], B1: [130, 180], B2: [180, 250] };

export const LEVELS = ['A1', 'A2', 'B1', 'B2'];

export const wordRange = (level) => RANGES[level] ?? RANGES.B1;

export const easier = (level) => LEVELS[LEVELS.indexOf(level) - 1] ?? null;

export const harder = (level) => LEVELS[LEVELS.indexOf(level) + 1] ?? null;

export function levelSummary(level) {
  const [lo, hi] = wordRange(level);
  const length = `${lo}–${hi} слов`;
  return {
    A1: `${length} · короткие простые предложения, только настоящее время`,
    A2: `${length} · прошедшее и будущее время, связки i, ale, więc, bo`,
    B1: `${length} · сложноподчинённые предложения, мнения, условное наклонение`,
    B2: `${length} · пассив, причастия, публицистика и идиомы`,
  }[level];
}

export const TEXT_KINDS = {
  story: { prompt: 'opowiadanie', title: 'Рассказ' },
  dialogue: { prompt: 'dialog', title: 'Диалог' },
  email: { prompt: 'e-mail', title: 'E-mail / письмо' },
  opinion: { prompt: 'artykuł z opinią', title: 'Статья с мнением' },
  announcement: { prompt: 'ogłoszenie', title: 'Объявление' },
};

export const QUICK_TOPICS = [
  'praca', 'mieszkanie', 'zdrowie', 'zakupy', 'urząd', 'podróże',
  'rodzina', 'czas wolny', 'edukacja', 'środowisko', 'technologia', 'miasto',
];

/** Checks of a generated text: length (soft), Cyrillic, key words really in the text. */
export function checkGenerated(text, level) {
  const doc = new ReaderDocument(text.paragraphs);
  const count = doc.wordCount;
  const [lo, hi] = wordRange(level);
  const lower = Math.floor(lo * 0.8);
  const upper = Math.ceil(hi * 1.2);
  let lengthWarning = null;
  if (count < lower || count > upper) {
    lengthWarning = `Текст ${count < lower ? 'короче' : 'длиннее'} нормы ${level}: ${wordsRu(count)} при норме ${lo}–${hi}.`;
  }
  return {
    wordCount: count,
    lengthWarning,
    hasCyrillic: containsCyrillic(text.title) || text.paragraphs.some(containsCyrillic),
    keyWords: text.keyWords.filter((k) => doc.occurrences([k.form]).size > 0),
    usedMyWords: text.usedMyWords.filter((w) => doc.occurrences([w]).size > 0),
  };
}

export const readingMinutes = (count) => Math.max(1, Math.ceil(count / 100));
