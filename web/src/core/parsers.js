// Tolerant reading of AI replies. Ported from ios/PolishLang/Core/AI/{TolerantJSON,ResponseParser}.swift
// and Writing/WritingParser.swift.
import { dedupKey, trimmed } from './text.js';

export class AIReplyError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // 'invalid_response' | 'refusal'
  }
}

const invalid = () => new AIReplyError('invalid_response', 'Ответ AI не удалось разобрать.');
const refusal = () => new AIReplyError('refusal', 'AI отказался отвечать на этот запрос.');

function tryParse(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/** The whole reply, else the first ``` fence, else the span from the first { or [ to the last } or ]. */
export function parseTolerant(text) {
  const t = trimmed(text);
  if (!t) return undefined;
  let r = tryParse(t);
  if (r.ok) return r.value;
  const open = t.indexOf('```');
  if (open >= 0) {
    let rest = t.slice(open + 3);
    const newline = rest.indexOf('\n');
    if (newline >= 0) {
      const tag = rest.slice(0, newline).trim();
      if (!tag || /^\p{L}+$/u.test(tag)) rest = rest.slice(newline + 1);
    }
    const close = rest.indexOf('```');
    if (close >= 0) {
      r = tryParse(rest.slice(0, close).trim());
      if (r.ok) return r.value;
    }
  }
  const start = t.search(/[[{]/u);
  const end = Math.max(t.lastIndexOf(']'), t.lastIndexOf('}'));
  if (start >= 0 && start < end) {
    r = tryParse(t.slice(start, end + 1));
    if (r.ok) return r.value;
  }
  return undefined;
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const strs = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const arr = (v) => (Array.isArray(v) ? v : []);
const field = (o, ...keys) => {
  if (!isObject(o)) return undefined;
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k];
  return undefined;
};

/** The array inside a reply: the root itself, its "items", or the only array field. */
export function itemsIn(json) {
  if (Array.isArray(json)) return json;
  if (!isObject(json)) return null;
  if (Array.isArray(json.items)) return json.items;
  const arrays = Object.values(json).filter(Array.isArray);
  return arrays.length === 1 ? arrays[0] : null;
}

/** TZ 1, 4.1: elements in input order; null where the reply has none ("нет перевода"). */
export function enrichResults(text, count) {
  const elements = itemsIn(parseTolerant(text));
  if (!elements) throw invalid();
  const results = elements.slice(0, count).map((e) => (isObject(e) ? {
    ru: str(e.ru), base: str(e.base), baseCheck: str(e.baseCheck), form: str(e.form),
    alternation: str(e.alternation), note: str(e.note), fix: str(e.fix),
    isPolish: typeof e.isPolish === 'boolean' ? e.isPolish : true,
  } : null));
  while (results.length < count) results.push(null);
  return results;
}

/** TZ 1, 4.2. */
export function photoItems(text) {
  const elements = itemsIn(parseTolerant(text));
  if (!elements) throw invalid();
  const seen = new Set();
  const result = [];
  for (const e of elements) {
    const pl = str(field(e, 'pl'));
    const key = dedupKey(pl);
    if (!pl || seen.has(key)) continue;
    seen.add(key);
    result.push({
      pl, ru: str(field(e, 'ru')), base: str(field(e, 'base')),
      lowConfidence: str(field(e, 'confidence')).toLowerCase() === 'low' || pl.includes('[?]'),
    });
  }
  return result;
}

/** TZ 2, 4.1. */
export function generatedText(text) {
  const json = parseTolerant(text);
  if (!isObject(json)) throw invalid();
  const paragraphs = arr(json.paragraphs).map(str).filter(Boolean);
  if (!paragraphs.length) throw refusal();
  const keyWords = arr(json.keyWords).map((e) => ({ form: str(field(e, 'form')), base: str(field(e, 'base')), ru: str(field(e, 'ru')) }))
    .filter((k) => k.form);
  return { title: str(json.title), paragraphs, keyWords, usedMyWords: strs(json.usedMyWords) };
}

/** TZ 2, 4.2. */
export function translation(text) {
  const json = parseTolerant(text);
  if (!isObject(json)) throw invalid();
  const ru = str(json.ru);
  if (!ru) throw invalid();
  return {
    ru, base: str(json.base), pos: str(json.pos), form: str(json.form), alternation: str(json.alternation),
    note: str(json.note), sentenceRu: str(field(json, 'sentence_ru', 'sentenceRu')),
  };
}

function int(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.round(v);
  if (typeof v === 'string') {
    const n = Number(v.trim().replace(',', '.'));
    return Number.isFinite(n) && v.trim() ? Math.round(n) : null;
  }
  return null;
}

const score = (v) => Math.min(5, Math.max(0, int(v) ?? 0));

/** TZ 3, 7.1: {"task": {...}} or the task object itself. */
export function writingTask(text) {
  const json = parseTolerant(text);
  if (!isObject(json)) throw invalid();
  const task = isObject(json.task) ? json.task : (Array.isArray(json.tasks) && isObject(json.tasks[0]) ? json.tasks[0] : json);
  const polecenie = str(task.polecenie);
  if (!polecenie) throw refusal();
  return {
    form: str(task.form),
    register: str(task.register),
    polecenie,
    punkty: strs(task.punkty),
    words: int(task.words) ?? 0,
    ru: str(task.ru),
    plan: arr(task.plan).map((p) => ({ ru: str(field(p, 'ru')), phrases: strs(field(p, 'phrases')) }))
      .filter((p) => p.ru || p.phrases.length),
    connectors: strs(task.connectors),
    ideas: arr(task.ideas).map((i) => ({ ru: str(field(i, 'ru')), pl: str(field(i, 'pl')) })).filter((i) => i.ru && i.pl),
    must: [],
    mustConnectors: [],
    level: 'B1',
    kind: null,
    length: null,
    topic: '',
  };
}

export function pointStatus(value) {
  const v = trimmed(value).toLowerCase();
  if (v.startsWith('tak') || v === 'yes') return 'tak';
  if (v.startsWith('częś') || v.startsWith('czes') || v.startsWith('partial')) return 'częściowo';
  return 'nie';
}

/** TZ 3, 7.4. */
export function textCheck(text) {
  const json = parseTolerant(text);
  if (!isObject(json) || !isObject(json.scores)) throw invalid();
  const s = json.scores;
  const register = isObject(json.register) ? json.register : {};
  return {
    errors: arr(json.errors).map((e) => ({
      fragment: str(field(e, 'fragment')), correction: str(field(e, 'correction')),
      type: str(field(e, 'type')).toLowerCase(), ruleRu: str(field(e, 'rule_ru', 'ruleRu')),
    })).filter((e) => e.fragment && e.fragment !== e.correction),
    points: arr(json.points).map((p) => ({
      punkt: str(field(p, 'punkt')), status: pointStatus(str(field(p, 'status'))), quote: str(field(p, 'quote')),
    })).filter((p) => p.punkt),
    register: {
      expected: str(register.expected),
      detected: str(register.detected),
      consistent: typeof register.consistent === 'boolean' ? register.consistent : true,
      issuesRu: strs(field(register, 'issues_ru', 'issuesRu')),
    },
    scores: {
      zadanie: score(s.zadanie), spojnosc: score(s.spojnosc ?? s['spójność']), gramatyka: score(s.gramatyka),
      leksyka: score(s.leksyka), ortografia: score(s.ortografia),
    },
    correctedText: str(field(json, 'corrected_text', 'correctedText')),
    upgrade: arr(json.upgrade).map((u) => ({ plain: str(field(u, 'plain')), better: str(field(u, 'better')), ru: str(field(u, 'ru')) }))
      .filter((u) => u.better),
    newWords: arr(field(json, 'new_words', 'newWords')).map((w) => ({ pl: str(field(w, 'pl')), base: str(field(w, 'base')), ru: str(field(w, 'ru')) }))
      .filter((w) => w.pl),
    used: strs(json.used),
    summaryRu: str(field(json, 'summary_ru', 'summaryRu')),
  };
}
