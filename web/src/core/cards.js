// Cards (TZ 1): list parsing, cards, drafts, answer check, Leitner boxes.
// Ported from ios/PolishLang/Core/{Text/OwnListParser,Models/Flashcard,Cards/CardDraft,
// Review/AnswerChecker,Review/Leitner,Cards/StudyModel,Reading/TextGeneration}.swift.
import { collapse, dedupKey, fold, nfc, shuffled, slug, stableHash, trimmed, uid, words } from './text.js';

export const DAY = 86_400_000;

export const CARD_SOURCES = {
  manual: 'вручную', list: 'списком', photo: 'с фото', text: 'из текста', writing: 'из письма',
};

// MARK: Own list

/** Range [start, end) of the form/translation separator: a tab, " - ", or "—"/"–" next to a space. */
export function separatorIndex(line) {
  const chars = Array.from(line);
  let offset16 = 0;
  for (let i = 0; i < chars.length; i += 1) {
    const c = chars[i];
    if (c === '\t') return offset16;
    if (c === '—' || c === '–' || c === '-') {
      const before = i > 0 && /\s/u.test(chars[i - 1]);
      const after = i + 1 < chars.length && /\s/u.test(chars[i + 1]);
      const isSeparator = c === '-' ? before && after : before || after;
      if (isSeparator && i > 0) return offset16;
    }
    offset16 += c.length;
  }
  return -1;
}

/** "1. rzece", "2) rzece", "- rzece", "• rzece" → "rzece". */
export function stripListMarker(line) {
  let rest = line;
  const chars = Array.from(rest);
  if (chars.length > 1 && '•*-–—'.includes(chars[0]) && /\s/u.test(chars[1])) {
    rest = chars.slice(1).join('');
  } else {
    const match = /^(\d+)([.)])(\s)/u.exec(rest);
    if (match) rest = rest.slice(match[1].length + 1);
  }
  return rest.trim();
}

function splitOutsideBrackets(line, delimiter) {
  const parts = [];
  let current = '';
  let depth = 0;
  for (const c of line) {
    if (c === '[') depth += 1;
    if (c === ']') depth = Math.max(0, depth - 1);
    if (c === delimiter && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += c;
    }
  }
  parts.push(current);
  return parts.map((p) => p.trim()).filter(Boolean);
}

export function parseLine(rawLine) {
  const line = stripListMarker(rawLine.trim());
  let left = line;
  let ru = '';
  const sep = separatorIndex(line);
  if (sep >= 0) {
    left = line.slice(0, sep);
    ru = line.slice(sep + 1).trim();
  }
  let base = '';
  const open = left.indexOf('[');
  const close = open >= 0 ? left.indexOf(']', open) : -1;
  if (open >= 0 && close > open) {
    base = collapse(left.slice(open + 1, close));
    left = left.slice(0, open) + left.slice(close + 1);
  }
  const pl = nfc(collapse(left));
  if (!pl) return null;
  return { pl, base: nfc(base), ru: collapse(ru) };
}

/** rzece / rzece — реке / rzece [rzeka] — реке / "morzu, przy rzece" (one line without a dash). */
export function parseList(input) {
  const lines = String(input ?? '').split(/\r?\n|\r/u).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 1 && lines[0].includes(',') && separatorIndex(lines[0]) < 0) {
    return splitOutsideBrackets(lines[0], ',').map(parseLine).filter(Boolean);
  }
  return lines.map(parseLine).filter(Boolean);
}

// MARK: Cards

export const makeCardId = (pl, ru) => `${slug(pl) || 'card'}-${stableHash(pl + ru)}`;

/** A card keeps the form exactly as met ("rzece", not "rzeka"). */
export function makeCard({ pl, ru, base = '', form = '', alternation = '', note = '', topic = 'moje', source = 'manual',
  photoId = null, example = null, exampleRu = null, textId = null, created = Date.now() }) {
  const cleanPl = nfc(collapse(pl));
  const cleanRu = trimmed(ru);
  const cleanBase = nfc(collapse(base));
  return {
    id: makeCardId(cleanPl, cleanRu),
    pl: cleanPl,
    ru: cleanRu,
    base: dedupKey(cleanBase) === dedupKey(cleanPl) ? '' : cleanBase,
    form: trimmed(form),
    alternation: trimmed(alternation),
    note: trimmed(note),
    topic,
    source,
    photoId,
    created,
    box: 0,
    due: created,
    right: 0,
    wrong: 0,
    example,
    exampleRu,
    textId,
  };
}

/** "rzeka → rzece (k→c)", shown after an answer. */
export function formLine(card) {
  const alt = card.alternation ? ` (${card.alternation})` : '';
  if (card.base) return `${card.base} → ${card.pl}${alt}`;
  return card.alternation ? `${card.pl}${alt}` : null;
}

// MARK: Drafts (the check screen before saving)

export function makeDraft(entry, source, lowConfidence = false) {
  return {
    id: uid(),
    pl: entry.pl,
    ru: entry.ru ?? '',
    base: entry.base ?? '',
    form: '',
    alternation: '',
    note: '',
    fix: '',
    baseCheck: '',
    isPolish: true,
    lowConfidence,
    include: !lowConfidence,
    baseFromLearner: Boolean(entry.base),
    missingFromReply: false,
    answered: false,
    source,
  };
}

export const draftNeedsAI = (draft, wantBase) => !draft.ru.trim() || (wantBase && !draft.base.trim());

export const enrichInput = (draft) => ({ pl: draft.pl, base: draft.baseFromLearner ? draft.base : '' });

/** Fills what is still empty; the learner's own text is never overwritten. */
export function applyEnrichResult(draft, result) {
  if (!result) {
    draft.missingFromReply = !draft.ru.trim();
    return;
  }
  draft.answered = true;
  draft.missingFromReply = false;
  if (!draft.ru.trim()) draft.ru = result.ru;
  if (draft.baseFromLearner) draft.baseCheck = result.baseCheck;
  else if (!draft.base.trim()) draft.base = result.base;
  if (!draft.form) draft.form = result.form;
  if (!draft.alternation) draft.alternation = result.alternation;
  if (!draft.note) draft.note = result.note;
  const suggestion = nfc(result.fix.trim());
  draft.fix = !suggestion || suggestion === draft.pl ? '' : suggestion;
  if (!result.isPolish) {
    draft.isPolish = false;
    draft.include = false;
  }
}

export function applyFix(draft) {
  if (!draft.fix) return;
  draft.pl = draft.fix;
  draft.fix = '';
}

/** Drops forms already in the cards or repeated in the input. */
export function prepareDrafts(drafts, existingKeys) {
  const seen = new Set(existingKeys);
  const kept = [];
  let duplicates = 0;
  for (const draft of drafts) {
    const key = dedupKey(draft.pl);
    if (!key) continue;
    if (seen.has(key)) {
      duplicates += 1;
    } else {
      seen.add(key);
      kept.push(draft);
    }
  }
  return { drafts: kept, duplicates };
}

/** Cards from the checked rows; rows without a translation are not saved. */
export function saveDrafts(drafts, existingKeys, { photoId = null, now = Date.now() } = {}) {
  const seen = new Set(existingKeys);
  const result = { cards: [], skippedWithoutTranslation: 0, skippedDuplicates: 0 };
  for (const draft of drafts) {
    if (!draft.include) continue;
    if (!draft.ru.trim()) {
      result.skippedWithoutTranslation += 1;
      continue;
    }
    const key = dedupKey(draft.pl);
    if (!key || seen.has(key)) {
      result.skippedDuplicates += 1;
      continue;
    }
    seen.add(key);
    result.cards.push(makeCard({
      pl: draft.pl, ru: draft.ru, base: draft.base, form: draft.form, alternation: draft.alternation,
      note: draft.note, source: draft.source, photoId: draft.source === 'photo' ? photoId : null, created: now,
    }));
  }
  return result;
}

export function saveMessage(result) {
  let text = `Добавлено: ${result.cards.length}`;
  if (result.skippedWithoutTranslation > 0) text += '. Без перевода не сохраняю';
  return text;
}

// MARK: Answer check

export const ERROR_TYPES = {
  'ó/u': 'ó / u', 'rz/ż': 'rz / ż', 'ch/h': 'ch / h', 'ą/ę': 'ą / ę', ogonki: 'ogonki', ending: 'окончание', other: 'другое',
};

export const LONG_WORD = 7;

export const normalizeAnswer = (text) => collapse(nfc(text).toLowerCase()).replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, '');

/** Levenshtein alignment, expected letters first. Ops: {op: same|sub|missing|extra, e, g}. */
export function alignment(expected, given) {
  const n = expected.length;
  const m = given.length;
  const cost = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      const sub = cost[i - 1][j - 1] + (expected[i - 1] === given[j - 1] ? 0 : 1);
      cost[i][j] = Math.min(cost[i - 1][j] + 1, cost[i][j - 1] + 1, sub);
    }
  }
  const ops = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && cost[i][j] === cost[i - 1][j - 1] + (expected[i - 1] === given[j - 1] ? 0 : 1)) {
      ops.push(expected[i - 1] === given[j - 1]
        ? { op: 'same', e: expected[i - 1] }
        : { op: 'sub', e: expected[i - 1], g: given[j - 1] });
      i -= 1;
      j -= 1;
    } else if (i > 0 && cost[i][j] === cost[i - 1][j] + 1) {
      ops.push({ op: 'missing', e: expected[i - 1] });
      i -= 1;
    } else {
      ops.push({ op: 'extra', g: given[j - 1] });
      j -= 1;
    }
  }
  return ops.reverse();
}

const TRANSFORMS = [
  ['ó/u', (s) => s.replaceAll('ó', 'u')],
  ['rz/ż', (s) => s.replaceAll('rz', 'ż')],
  ['ch/h', (s) => s.replaceAll('ch', 'h')],
  ['ą/ę', (s) => s.replaceAll('ą', 'ę')],
  ['ogonki', (s) => fold(s)],
];

/** Same beginning (at least 3 letters), at most 3 letters differ at the end. */
export function differsOnlyInEnding(given, expected) {
  const g = Array.from(given);
  const e = Array.from(expected);
  let p = 0;
  while (p < Math.min(g.length, e.length) && g[p] === e[p]) p += 1;
  return p >= 3 && e.length - p <= 3 && g.length - p <= 3;
}

export function classify(given, expected) {
  if (given === expected) return [];
  if (!given) return ['other'];
  const single = TRANSFORMS.find(([, f]) => f(given) === f(expected));
  if (single) return [single[0]];
  for (let a = 0; a < TRANSFORMS.length; a += 1) {
    for (let b = a + 1; b < TRANSFORMS.length; b += 1) {
      const [ta, fa] = TRANSFORMS[a];
      const [tb, fb] = TRANSFORMS[b];
      if (fb(fa(given)) === fb(fa(expected))) return [ta, tb];
    }
  }
  return differsOnlyInEnding(given, expected) ? ['ending'] : ['other'];
}

/** Strict comparison with diacritics; only ogonki, or one letter in a long word, is "almost". */
export function checkAnswer(rawGiven, rawExpected) {
  const given = normalizeAnswer(rawGiven);
  const expected = normalizeAnswer(rawExpected);
  const diff = alignment(Array.from(expected), Array.from(given));
  if (given === expected) return { verdict: 'correct', expected, given, diff, errorTypes: [] };
  const distance = diff.filter((d) => d.op !== 'same').length;
  const onlyDiacritics = fold(given) === fold(expected);
  const oneLetterInLongWord = distance === 1 && Array.from(expected).length >= LONG_WORD;
  const verdict = given && (onlyDiacritics || oneLetterInLongWord) ? 'almost' : 'wrong';
  return { verdict, expected, given, diff, errorTypes: classify(given, expected) };
}

// MARK: Leitner

export const INTERVALS = [0, 1, 2, 4, 8, 16, 32];
export const MAX_BOX = INTERVALS.length - 1;

export function grade(verdict, usedHint, revealed) {
  if (revealed) return 'again';
  if (verdict === 'correct') return usedHint ? 'hard' : 'good';
  return verdict === 'almost' ? 'hard' : 'again';
}

export function applyGrade(card, g, mistake, now = Date.now()) {
  if (g === 'good') card.box = Math.min(card.box + 1, MAX_BOX);
  else if (g === 'hard') card.box = Math.max(1, card.box - 1);
  else card.box = 0;
  card.due = now + INTERVALS[card.box] * DAY;
  if (mistake) card.wrong += 1;
  else card.right += 1;
}

export function dueCards(cards, now, limit) {
  return cards.filter((c) => c.due <= now)
    .sort((a, b) => a.due - b.due || a.box - b.box)
    .slice(0, limit);
}

export function nextDueDate(cards, now) {
  const future = cards.map((c) => c.due).filter((d) => d > now);
  return future.length ? Math.min(...future) : null;
}

/** When nothing is due: weak cards first, then a random sample of the rest. */
export function practiceCards(cards, limit, random = Math.random) {
  const weak = shuffled(cards.filter((c) => c.wrong > c.right), random);
  const rest = shuffled(cards.filter((c) => c.wrong <= c.right), random);
  return [...weak, ...rest].slice(0, limit);
}

/** A missed card comes back three cards later, at most twice. */
export class StudyQueue {
  static maxRepeats = 2;
  static repeatGap = 3;

  constructor(ids) {
    this.pending = ids.slice();
    this.repeats = {};
    this.finished = 0;
  }

  get current() { return this.pending[0] ?? null; }

  get isEmpty() { return this.pending.length === 0; }

  advance(repeatCard) {
    if (!this.pending.length) return;
    const id = this.pending.shift();
    const count = this.repeats[id] ?? 0;
    if (repeatCard && count < StudyQueue.maxRepeats) {
      this.repeats[id] = count + 1;
      this.pending.splice(Math.min(StudyQueue.repeatGap, this.pending.length), 0, id);
    } else {
      this.finished += 1;
    }
  }
}

/** One review session: typed answer, strict check, then the base form and the alternation. */
export class StudySession {
  constructor(cards) {
    this.cards = new Map(cards.map((c) => [c.id, { ...c }]));
    this.queue = new StudyQueue(cards.map((c) => c.id));
    this.total = cards.length;
    this.answer = '';
    this.stage = 'answering';
    this.hintLevel = 0;
    this.check = null;
    this.revealed = false;
    this.lastGrade = null;
    this.verdicts = [];
  }

  get current() { return this.queue.current ? this.cards.get(this.queue.current) : null; }

  get isFinished() { return this.queue.isEmpty; }

  get progress() { return this.total === 0 ? 1 : this.queue.finished / this.total; }

  get hintSteps() {
    const card = this.current;
    if (!card) return 0;
    return card.base ? 2 : 1;
  }

  get canHint() { return this.stage === 'answering' && this.hintLevel < this.hintSteps; }

  get baseHint() {
    const card = this.current;
    return card && card.base && this.hintLevel >= 1 ? card.base : null;
  }

  get lettersHint() {
    const card = this.current;
    if (!card || this.hintLevel < this.hintSteps || this.hintLevel === 0) return null;
    const letters = Array.from(card.pl);
    return `${letters.slice(0, Math.max(1, Math.floor(letters.length / 3))).join('')}…`;
  }

  nextHint() { if (this.canHint) this.hintLevel += 1; }

  /** Returns the updated card and the mistake for the bank, if there is one. */
  submit(reveal = false, now = Date.now()) {
    const card = this.current;
    if (this.stage !== 'answering' || !card) return null;
    const result = checkAnswer(this.answer, card.pl);
    const g = grade(result.verdict, this.hintLevel > 0, reveal);
    applyGrade(card, g, reveal || result.verdict !== 'correct', now);
    this.check = result;
    this.revealed = reveal;
    this.lastGrade = g;
    this.stage = 'checked';
    this.verdicts.push(reveal ? 'wrong' : result.verdict);
    const mistake = result.verdict !== 'correct' && result.given
      ? { id: uid(), cardId: card.id, expected: result.expected, given: result.given, verdict: result.verdict,
        types: result.errorTypes.length ? result.errorTypes : ['other'], date: now }
      : null;
    return { card: { ...card }, mistake };
  }

  next() {
    if (this.stage !== 'checked') return;
    this.queue.advance(this.lastGrade === 'again');
    this.answer = '';
    this.hintLevel = 0;
    this.check = null;
    this.revealed = false;
    this.lastGrade = null;
    this.stage = 'answering';
  }

  get summary() {
    const count = (v) => this.verdicts.filter((x) => x === v).length;
    return { correct: count('correct'), almost: count('almost'), wrong: count('wrong') };
  }
}

// MARK: The learner's words for texts and Akapit tasks

/** Recent cards and cards with mistakes first, with a little noise for variety. */
export function pickMyWords(cards, mistakeCardIds, now = Date.now(), limit = 8, random = Math.random) {
  const recentDays = 14;
  const usable = cards.filter((c) => {
    const w = words(c.pl);
    return w.length > 0 && w.length <= 3 && !c.pl.includes('[?]');
  });
  const score = (c) => {
    let s = 0;
    if (c.wrong > 0 || mistakeCardIds.has(c.id)) s += 2;
    const ageDays = (now - c.created) / DAY;
    if (ageDays < recentDays) s += 1 + (recentDays - ageDays) / recentDays;
    return s;
  };
  const ranked = usable.map((c) => ({ c, s: score(c) + random() * 0.75 })).sort((a, b) => b.s - a.s).map((x) => x.c);
  const seen = new Set();
  const result = [];
  for (const c of ranked) {
    const word = c.base || c.pl;
    const key = dedupKey(word);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(word);
    if (result.length === limit) break;
  }
  return result;
}
