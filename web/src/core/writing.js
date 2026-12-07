// Writing (TZ 3, stage 1). Ported from ios/PolishLang/Core/Models/Writing.swift,
// Writing/WritingRules.swift and State/WritingStores.swift.
import { classify, normalizeAnswer } from './cards.js';
import { dedupKey, nfc, stableHash, words, wordCount } from './text.js';

export const EXAM_LEVELS = { B1: { threshold: 50 }, B2: { threshold: 60 } };

export const STEPS = {
  akapit: { title: 'Akapit', summary: 'Абзац 50–80 слов с пятью словами из карточек и связками' },
  egzamin: { title: 'Egzamin', summary: 'Задание экзамена: короткая или длинная форма, лучше от руки' },
};

export const LENGTH_TITLES = { short: 'короткая форма', long: 'длинная форма' };

/** Forms of the exam texts (TZ 3, 4.1): prompt name, length, needs salutations. */
export const FORMS = {
  email: { name: 'e-mail', length: 'short', letter: true },
  privateLetter: { name: 'list prywatny', length: 'long', letter: true },
  formalLetter: { name: 'list formalny', length: 'long', letter: true },
  announcement: { name: 'ogłoszenie', length: 'short', letter: false },
  invitation: { name: 'zaproszenie', length: 'short', letter: true },
  wishes: { name: 'życzenia', length: 'short', letter: false },
  complaint: { name: 'reklamacja', length: 'long', letter: true },
  opinion: { name: 'opinia / rozprawka', length: 'long', letter: false },
  story: { name: 'opowiadanie', length: 'long', letter: false },
};

export const DEFAULT_WRITING_SETTINGS = {
  examLevel: 'B1',
  wordsB1: { short: 50, long: 150 },
  wordsB2: { short: 120, long: 250 },
  points: { short: 10, long: 20 },
  minutesB1: 60,
  minutesB2: 75,
};

export const targetWords = (settings, level, length) => (level === 'B1' ? settings.wordsB1 : settings.wordsB2)[length];

export const CRITERIA = {
  zadanie: 'Выполнение задания',
  spojnosc: 'Связность',
  gramatyka: 'Грамматика',
  leksyka: 'Лексика',
  ortografia: 'Орфография и пунктуация',
};

export const POINT_MARKS = { tak: '✓', 'częściowo': '≈', nie: '✗' };

export const scoreTotal = (s) => s.zadanie + s.spojnosc + s.gramatyka + s.leksyka + s.ortografia;

/** Our approximation of the official scale: the sum of the criteria out of 25. */
export const scorePercent = (s) => Math.round((scoreTotal(s) / 25) * 100);

/** Akapit and own tasks keep the support open; exam training hides it (TZ 3, section 5). */
export function supportPolicy(mode, hand) {
  if (mode === 'exam') {
    return { plan: 'hidden', connectors: 'hidden', ideas: 'hidden', traps: 'open', translation: true, lettersBar: false, timer: 'stopwatch' };
  }
  return { plan: 'open', connectors: 'open', ideas: 'open', traps: 'open', translation: true, lettersBar: !hand, timer: 'none' };
}

export const AKAPIT_RANGE = [50, 80];
export const MINIMUM_WORDS = 5;

export function wordRangeFor(task, mode) {
  if (mode === 'akapit') return AKAPIT_RANGE;
  const target = Math.max(10, task.words);
  const low = Math.round(target * 0.9);
  const high = Math.round(target * 1.1);
  return [low, Math.max(low, high)];
}

/** Green in range, yellow up to 20% off, red beyond. */
export function lengthStatus(count, [lo, hi]) {
  if (count >= lo && count <= hi) return 'ok';
  return count >= lo * 0.8 && count <= hi * 1.2 ? 'near' : 'far';
}

/** A word of up to 3 letters as is, otherwise without its last two letters. */
export function stem(word) {
  const lowered = Array.from(nfc(word).toLowerCase());
  if (lowered.length <= 3) return lowered.join('');
  return lowered.slice(0, Math.max(3, lowered.length - 2)).join('');
}

/** The phrase occurs in any form: every word of it, in a row, starts with its stem. */
export function isUsed(phrase, text) {
  const stems = words(phrase).map(stem);
  if (!stems.length) return false;
  const ws = words(nfc(text).toLowerCase());
  for (let start = 0; start + stems.length <= ws.length; start += 1) {
    if (stems.every((s, k) => ws[start + k].startsWith(s))) return true;
  }
  return false;
}

/** Whole words in a row, case-insensitive. */
export function containsPhrase(phrase, text) {
  const pattern = words(nfc(phrase).toLowerCase());
  const ws = words(nfc(text).toLowerCase());
  if (!pattern.length) return false;
  for (let start = 0; start + pattern.length <= ws.length; start += 1) {
    if (pattern.every((w, k) => ws[start + k] === w)) return true;
  }
  return false;
}

const FORMAL = ['szanowny', 'szanowna', 'szanowni', 'szanownego', 'szanownej', 'z poważaniem', 'z wyrazami szacunku', 'łączę wyrazy szacunku'];
const INFORMAL = ['cześć', 'hej', 'jak się masz', 'co u ciebie', 'trzymaj się', 'buziaki', 'całuję', 'ściskam'];

/** A Russian note when formal and informal formulas meet in one text. */
export function mixingIssue(text) {
  const formal = FORMAL.find((m) => containsPhrase(m, text));
  const informal = INFORMAL.find((m) => containsPhrase(m, text));
  if (!formal || !informal) return null;
  return `В одном тексте смешаны официальное «${formal}» и разговорное «${informal}». Выбери один регистр: в официальном письме — Pan/Pani и формулы вроде «Z poważaniem», в личном — ty и «Pozdrawiam».`;
}

/** A missed point caps "zadanie" at 3; mixed salutations make the register inconsistent. */
export function applyGuards(check, text) {
  const result = structuredClone(check);
  if (result.points.some((p) => p.status === 'nie')) result.scores.zadanie = Math.min(result.scores.zadanie, 3);
  const issue = mixingIssue(text);
  if (issue) {
    result.register.consistent = false;
    if (!result.register.issuesRu.some((i) => i.toLowerCase().includes('смеш'))) result.register.issuesRu.push(issue);
  }
  return result;
}

export const taskPoints = (percent, weight) => Math.round((percent / 100) * weight);

/** Akapit → Egzamin: 3 paragraphs with at least 70%, 2 of them handwritten. */
export function akapitProgress(texts) {
  const good = texts.filter((t) => t.mode === 'akapit' && t.score >= 70);
  const hand = good.filter((t) => t.hand).length;
  return {
    good: good.length,
    hand,
    met: good.length >= 3 && hand >= 2,
    fraction: (Math.min(good.length, 3) + Math.min(hand, 2)) / 5,
    text: `${Math.min(good.length, 3)} из 3 абзацев на 70% и выше, от руки — ${Math.min(hand, 2)} из 2`,
  };
}

/** Readiness out of 30: the last 3 exam texts written by hand without support. */
export function forecast(texts) {
  const eligible = texts.filter((t) => t.mode === 'exam' && t.hand && !t.support.opened).slice(0, 3);
  if (eligible.length < 3) return null;
  const average = eligible.reduce((s, t) => s + t.score, 0) / 3;
  return Math.round((average / 100) * 30);
}

/** Where each error's fragment is: the next occurrence after the previous one, else anywhere; no overlaps. */
export function errorRanges(text, errors) {
  const result = new Map();
  const taken = [];
  let cursor = 0;
  errors.forEach((error, index) => {
    const fragment = error.fragment;
    if (!fragment) return;
    let start = text.indexOf(fragment, cursor);
    if (start < 0) start = text.indexOf(fragment);
    if (start < 0) return;
    const end = start + fragment.length;
    if (taken.some(([a, b]) => a < end && start < b)) return;
    result.set(index, [start, end]);
    taken.push([start, end]);
    if (start >= cursor) cursor = end;
  });
  return result;
}

/** Spelling subcategory of a mistake: ó/u, rz/ż, ch/h, ą/ę, nie, ogonki. */
export function spellingCategory(fragment, correction) {
  const given = normalizeAnswer(fragment);
  const expected = normalizeAnswer(correction);
  if (given === expected) return null;
  if (given.replaceAll(' ', '') === expected.replaceAll(' ', '') && (given + expected).includes('nie')) return 'nie';
  return classify(given, expected).filter((t) => t !== 'other' && t !== 'ending')[0] ?? null;
}

// MARK: The bank of text errors ("Мои ловушки")

export const REGISTER_TRAP_ID = 'e_rejestr';

export const trapId = (fragment, correction) =>
  `e_${stableHash(`${dedupKey(fragment)}→${dedupKey(correction)}|${fragment}→${correction}`)}`;

export function trapLine(entry) {
  if (entry.id === REGISTER_TRAP_ID) return 'Pan/Pani или ty — не смешивай';
  const pair = entry.correction ? `${entry.fragment} → ${entry.correction}` : `${entry.fragment} — убрать`;
  return entry.cat ? `${entry.cat}: ${pair}` : pair;
}

/** Records the errors of one check and its register problems into `entries` (an object by id). */
export function recordErrors(entries, check, source, now = Date.now()) {
  const bump = (id, make) => {
    if (entries[id]) {
      entries[id] = { ...entries[id], count: entries[id].count + 1, lastSeen: now };
    } else {
      entries[id] = make();
    }
  };
  for (const e of check.errors) {
    const id = trapId(e.fragment, e.correction);
    const cat = e.type === 'ortografia' ? spellingCategory(e.fragment, e.correction) : null;
    bump(id, () => ({ id, fragment: e.fragment, correction: e.correction, type: e.type || 'ortografia', cat,
      ruleRu: e.ruleRu, count: 1, lastSeen: now, drilled: 0, source }));
  }
  if (!check.register.consistent || check.register.issuesRu.length) {
    const rule = check.register.issuesRu[0] ?? 'Регистр: Pan/Pani или ty — не смешивай в одном тексте.';
    bump(REGISTER_TRAP_ID, () => ({ id: REGISTER_TRAP_ID, fragment: '', correction: '', type: 'rejestr', cat: null,
      ruleRu: rule, count: 1, lastSeen: now, drilled: 0, source }));
  }
}

/** Top entries by count × 1 / days since last seen. */
export function traps(entries, now = Date.now(), limit = 3) {
  const weight = (e) => e.count / Math.max(1, (now - e.lastSeen) / 86_400_000);
  return entries.slice()
    .sort((a, b) => (weight(a) === weight(b) ? b.lastSeen - a.lastSeen : weight(b) - weight(a)))
    .slice(0, limit);
}

export { wordCount };
