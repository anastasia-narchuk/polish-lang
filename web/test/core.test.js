// Core logic tests: `cd web && node --test`. They mirror ios/PolishCoreTests where the logic is shared.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dedupKey, fold, slug, stableHash, plural, wordCount } from '../src/core/text.js';
import {
  parseList, checkAnswer, classify, applyGrade, StudyQueue, StudySession, makeCard, formLine,
  makeDraft, applyEnrichResult, prepareDrafts, saveDrafts, dueCards,
} from '../src/core/cards.js';
import { ReaderDocument, checkGenerated } from '../src/core/reader.js';
import { parseTolerant, enrichResults, generatedText, translation, writingTask, textCheck, photoItems } from '../src/core/parsers.js';
import {
  isUsed, lengthStatus, wordRangeFor, applyGuards, errorRanges, spellingCategory, akapitProgress, recordErrors, traps, trapLine,
} from '../src/core/writing.js';
import * as P from '../src/core/prompts.js';

test('text helpers', () => {
  assert.equal(fold('Książce żółć'), 'Ksiazce zolc');
  assert.equal(dedupKey('  Przy  Rzece! '), 'przy rzece');
  assert.equal(slug('przy rzece'), 'przy-rzece');
  assert.equal(stableHash(''), '811c9dc5');
  assert.equal(plural(3, 'слово', 'слова', 'слов'), '3 слова');
  assert.equal(plural(11, 'слово', 'слова', 'слов'), '11 слов');
  assert.equal(plural(21, 'слово', 'слова', 'слов'), '21 слово');
  assert.equal(wordCount('Ala ma kota, a kot — Alę.'), 6);
});

test('own list: separators, base form, commas', () => {
  assert.deepEqual(parseList('rzece [rzeka] — реке'), [{ pl: 'rzece', base: 'rzeka', ru: 'реке' }]);
  assert.deepEqual(parseList('morzu, przy rzece, poszłam').map((e) => e.pl), ['morzu', 'przy rzece', 'poszłam']);
  assert.deepEqual(parseList('1. ciepło - тепло\n• e-mail'), [{ pl: 'ciepło', base: '', ru: 'тепло' }, { pl: 'e-mail', base: '', ru: '' }]);
  assert.deepEqual(parseList('dom\tдом'), [{ pl: 'dom', base: '', ru: 'дом' }]);
});

test('answer check: correct, almost, wrong, error types', () => {
  assert.equal(checkAnswer('Rzece.', 'rzece').verdict, 'correct');
  assert.equal(checkAnswer('ksiazce', 'książce').verdict, 'almost');
  assert.equal(checkAnswer('poszedłem', 'poszedłam').verdict, 'almost');
  assert.equal(checkAnswer('rzeka', 'rzece').verdict, 'wrong');
  assert.equal(checkAnswer('', 'rzece').verdict, 'wrong');
  assert.deepEqual(classify('gura', 'góra'), ['ó/u']);
  assert.deepEqual(classify('żeka', 'rzeka'), ['rz/ż']);
  assert.deepEqual(classify('hleb', 'chleb'), ['ch/h']);
  assert.deepEqual(classify('ksiazce', 'książce'), ['ogonki']);
  assert.deepEqual(classify('rzeką', 'rzece'), ['ending']);
});

test('leitner: good, hard, again and the session queue', () => {
  const card = makeCard({ pl: 'rzece', ru: 'реке', base: 'rzeka', alternation: 'k→c', created: 0 });
  assert.equal(formLine(card), 'rzeka → rzece (k→c)');
  applyGrade(card, 'good', false, 0);
  applyGrade(card, 'good', false, 0);
  assert.equal(card.box, 2);
  assert.equal(card.due, 2 * 86_400_000);
  applyGrade(card, 'hard', true, 0);
  assert.equal(card.box, 1);
  applyGrade(card, 'again', true, 0);
  assert.deepEqual([card.box, card.right, card.wrong], [0, 2, 2]);

  const queue = new StudyQueue(['a', 'b', 'c', 'd', 'e']);
  queue.advance(true);
  assert.deepEqual(queue.pending, ['b', 'c', 'd', 'a', 'e']);

  const session = new StudySession([card]);
  session.nextHint();
  assert.equal(session.baseHint, 'rzeka');
  session.nextHint();
  assert.equal(session.lettersHint, 'r…');
  session.answer = 'rzece';
  const { card: updated, mistake } = session.submit(false, 0);
  assert.equal(session.lastGrade, 'hard');
  assert.equal(updated.box, 1);
  assert.equal(mistake, null);
  assert.equal(dueCards([updated], 0, 10).length, 0);
});

test('drafts: AI fills only what is empty, duplicates are skipped', () => {
  const draft = makeDraft({ pl: 'rzece', ru: 'реке', base: '' }, 'list');
  applyEnrichResult(draft, { ru: 'река?', base: 'rzeka', baseCheck: '', form: 'C./Msc. l.poj.', alternation: 'k→c', note: '', fix: 'rzece', isPolish: true });
  assert.equal(draft.ru, 'реке');
  assert.equal(draft.base, 'rzeka');
  assert.equal(draft.fix, '');
  const prepared = prepareDrafts([draft, makeDraft({ pl: 'Rzece', ru: '', base: '' }, 'list')], new Set());
  assert.equal(prepared.duplicates, 1);
  const saved = saveDrafts([draft, makeDraft({ pl: 'morzu', ru: '', base: '' }, 'list')], new Set(['dom']));
  assert.equal(saved.cards.length, 1);
  assert.equal(saved.skippedWithoutTranslation, 1);
});

test('reader: sentences, abbreviations, dialogue tags, selections, occurrences', () => {
  const doc = new ReaderDocument(['Mieszkam np. w Gdańsku. — Gdzie? — zapytała Ola. Tak!', 'Druga linia.']);
  const p = doc.paragraphs[0];
  const sentences = p.sentences.map(([a, b]) => p.tokens.slice(a, b).map((t) => t.text).join('').trim());
  assert.deepEqual(sentences, ['Mieszkam np. w Gdańsku.', '— Gdzie? — zapytała Ola.', 'Tak!']);
  const gdansku = p.tokens.find((t) => t.text === 'Gdańsku');
  const mieszkam = p.tokens.find((t) => t.text === 'Mieszkam');
  const selection = doc.selection(gdansku.id, mieszkam.id);
  assert.equal(selection.text, 'Mieszkam np. w Gdańsku');
  assert.equal(selection.sentence, 'Mieszkam np. w Gdańsku.');
  assert.equal(doc.occurrences(['w gdańsku']).size, 3);
  assert.equal(doc.selection(gdansku.id, doc.paragraphs[1].tokens[0].id), null);
  const check = checkGenerated({ title: 'Test', paragraphs: ['Ala ma kota.'], keyWords: [{ form: 'kota' }, { form: 'psa' }], usedMyWords: [] }, 'A1');
  assert.equal(check.keyWords.length, 1);
  assert.match(check.lengthWarning, /короче нормы A1/);
});

test('parsers: tolerant JSON and replies', () => {
  assert.deepEqual(parseTolerant('Oto:\n```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseTolerant('Wynik: {"a":[1,2]} koniec'), { a: [1, 2] });
  const results = enrichResults('{"items":[{"ru":"реке","isPolish":true}]}', 2);
  assert.equal(results[0].ru, 'реке');
  assert.equal(results[1], null);
  assert.throws(() => generatedText('{"title":"x","paragraphs":[]}'), { code: 'refusal' });
  assert.equal(translation('{"ru":"реке","sentenceRu":"Я живу у реки."}').sentenceRu, 'Я живу у реки.');
  assert.equal(writingTask('{"task":{"polecenie":"Napisz e-mail.","words":"120"}}').words, 120);
  assert.equal(photoItems('{"items":[{"pl":"dom"},{"pl":"Dom"},{"pl":"r[?]ka","confidence":"high"}]}').length, 2);
  const check = textCheck('{"errors":[{"fragment":"jest","correction":"jest"},{"fragment":"ksiazka","correction":"książka","type":"Ortografia"}],"points":[{"punkt":"a","status":"Częściowo"}],"scores":{"zadanie":"7","spójność":3}}');
  assert.equal(check.errors.length, 1);
  assert.equal(check.errors[0].type, 'ortografia');
  assert.equal(check.points[0].status, 'częściowo');
  assert.deepEqual([check.scores.zadanie, check.scores.spojnosc], [5, 3]);
});

test('writing rules', () => {
  assert.equal(isUsed('przyjaciel', 'Mam dobrych przyjaciół.'), true);
  assert.equal(isUsed('dom', 'Mam kota.'), false);
  assert.equal(isUsed('mieszkanie', 'Szukam mieszkania w centrum.'), true);
  assert.equal(isUsed('moim zdaniem', 'Moim zdaniem to dobrze.'), true);
  assert.deepEqual(wordRangeFor({ words: 150 }, 'exam'), [135, 165]);
  assert.equal(lengthStatus(120, [135, 165]), 'near');
  assert.equal(lengthStatus(60, [135, 165]), 'far');
  const check = { points: [{ punkt: 'a', status: 'nie', quote: '' }], register: { consistent: true, issuesRu: [] },
    scores: { zadanie: 5, spojnosc: 4, gramatyka: 4, leksyka: 4, ortografia: 4 }, errors: [] };
  const guarded = applyGuards(check, 'Szanowny Panie, cześć!');
  assert.equal(guarded.scores.zadanie, 3);
  assert.equal(guarded.register.consistent, false);
  const ranges = errorRanges('kot i kot', [{ fragment: 'kot' }, { fragment: 'kot' }, { fragment: 'pies' }]);
  assert.deepEqual([...ranges.entries()], [[0, [0, 3]], [1, [6, 9]]]);
  assert.equal(spellingCategory('nie dobrze', 'niedobrze'), 'nie');
  assert.equal(spellingCategory('gura', 'góra'), 'ó/u');
  assert.equal(akapitProgress([{ mode: 'akapit', score: 80, hand: true }]).text, '1 из 3 абзацев на 70% и выше, от руки — 1 из 2');
  const entries = {};
  recordErrors(entries, { errors: [{ fragment: 'gura', correction: 'góra', type: 'ortografia', ruleRu: '' }], register: { consistent: false, issuesRu: [] } }, 't1', 0);
  recordErrors(entries, { errors: [{ fragment: 'gura', correction: 'góra', type: 'ortografia', ruleRu: '' }], register: { consistent: true, issuesRu: [] } }, 't2', 0);
  const top = traps(Object.values(entries), 0);
  assert.equal(top[0].count, 2);
  assert.equal(trapLine(top[0]), 'ó/u: gura → góra');
});

test('prompts are word for word the Swift ones', () => {
  const swift = ['AI/Prompts.swift', 'Models/Reading.swift', 'Writing/WritingPrompts.swift']
    .map((f) => readFileSync(new URL(`../../ios/PolishLang/Core/${f}`, import.meta.url), 'utf8')).join('\n');
  const unescaped = swift.replaceAll('\\"', '"');
  const task = { level: 'B1', form: 'e-mail', polecenie: 'Napisz.', punkty: ['a'], register: 'formalny', words: 120, must: [], mustConnectors: [] };
  const prompts = [
    P.enrichPrompt([{ pl: 'XQX', base: '' }]), P.photoPrompt('highlighted'), P.photoPrompt('all'),
    P.generatePrompt({ topic: 'XQX', kind: 'dialogue', level: 'B2', myWords: ['XQX'] }),
    P.generatePrompt({ topic: 'XQX', kind: 'story', level: 'A1', myWords: [] }),
    P.translatePrompt({ selection: 'XQX', sentence: 'XQX', title: 'XQX' }),
    P.taskPrompt({ level: 'B1', form: 'XQX', topic: 'XQX', words: 'XQX', must: ['XQX'], mustConnectors: ['XQX'] }),
    P.ownTaskPrompt({ text: 'XQX', level: 'B1', words: 120 }), P.TRANSCRIBE_PROMPT, P.checkPrompt(task, 'XQX'),
    P.levelProfile('A2'), P.levelProfile('B1'),
  ];
  const skip = /XQX|"form", "register"|dla poziomu |Poziom: |Długość: |poziom B|Rodzaj tekstu|Napisz\.|Punkty: a|Rejestr: formalny|około 120|"words" \(120\)|ZADANIE/;
  let checked = 0;
  for (const prompt of prompts) {
    for (const line of prompt.split('\n')) {
      if (!line.trim() || skip.test(line)) continue;
      const body = line.startsWith('Tryb: ') ? line.slice(6) : line;
      assert.ok(swift.includes(body) || unescaped.includes(body), `not in Swift: ${line}`);
      checked += 1;
    }
  }
  assert.ok(checked > 60);
});
