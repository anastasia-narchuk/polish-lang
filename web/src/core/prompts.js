// Prompts, word for word as in ios/PolishLang/Core/AI/Prompts.swift, Models/Reading.swift
// and Writing/WritingPrompts.swift. Change them there and here together.
import { collapse, prefix, trimmed, wordCount } from './text.js';
import { TEXT_KINDS, wordRange } from './reader.js';

/** One line, no quote marks that would break the „…” framing, bounded length. */
export const sanitize = (text) => prefix(Array.from(collapse(text)).filter((c) => !'„”"'.includes(c)).join(''), 200);

// MARK: TZ 1

/** TZ 1, 4.1: translation of the forms the learner wrote down, in one batch. */
export function enrichPrompt(items) {
  const list = items.map((item, i) => (item.base ? `${i + 1}. ${item.pl} [${item.base}]` : `${i + 1}. ${item.pl}`)).join('\n');
  return `Rosyjskojęzyczna uczennica zapisuje polskie słowa i frazy DOKŁADNIE w tej formie, w jakiej je spotkała (często odmienione), żeby zapamiętać pisownię końcówek i wymiany głosek (r → rz, k → c, g → dz, ó → o itd.). Na fiszce zobaczy tłumaczenie rosyjskie i będzie musiała napisać z pamięci właśnie TĘ formę.
Pozycje (forma; w nawiasie kwadratowym forma podstawowa podana przez uczennicę, jeśli jest):
${list}
Dla każdej pozycji, w tej samej kolejności:
- "ru": tłumaczenie na rosyjski, które oddaje tę konkretną formę (przypadek, liczba, osoba, czas, rodzaj), np. „o morzu” → „о море”, „poszłam” → „(я) пошла”, „rzece” → „реке (дат./предл. п.)”. Jeśli z rosyjskiego tłumaczenia nie da się odgadnąć formy, dodaj w nawiasie krótką wskazówkę po rosyjsku.
- "base": forma podstawowa (mianownik l.poj. / bezokolicznik). Jeśli uczennica podała własną i jest poprawna — zwróć ją bez zmian.
- "baseCheck": "" jeśli forma podstawowa uczennicy jest poprawna albo jej nie podała; w przeciwnym razie krótko po rosyjsku, co nie tak.
- "form": nazwa formy po polsku, skrótowo, np. „C./Msc. l.poj.”, „cz. przeszły, 1 os. l.poj., ż.”.
- "alternation": wymiana głosek między formą podstawową a tą formą, np. „k→c”, „ó→o”, albo "".
- "note": krótko po polsku (max 60 znaków): „rzeka → rzece, C./Msc. l.poj., k→c”. Dla formy podstawowej: rodzaj albo aspekt.
- "fix": jeśli w zapisie jest błąd ortograficzny (np. brak ogonka), podaj poprawny zapis TEJ SAMEJ formy; w przeciwnym razie "".
- "isPolish": false, jeśli to nie jest polskie słowo.
Niczego nie zmieniaj w samej formie i nie sprowadzaj do formy słownikowej.
Odpowiedz tylko JSON: {"items":[{"ru":"","base":"","baseCheck":"","form":"","alternation":"","note":"","fix":"","isPolish":true}]} — w "items" po jednym elemencie na każdą pozycję, w tej samej kolejności.`;
}

export const PHOTO_MODES = { highlighted: 'Только выделенное', all: 'Все польские слова' };

/** TZ 1, 4.2: words from photos of notes or a textbook page. */
export function photoPrompt(mode) {
  const modeLine = mode === 'highlighted'
    ? 'Wypisz TYLKO polskie słowa i frazy wyróżnione: podkreślone, zakreślone, zaznaczone markerem, wypisane na marginesie.'
    : 'Wypisz wszystkie polskie słowa i frazy, które wyglądają na słownictwo do nauki (pomiń całe zdania z ćwiczeń, numery, nagłówki).';
  return `Na zdjęciu (zdjęciach) są notatki lub strona z podręcznika do nauki polskiego. Uczennica mówi po rosyjsku.
Tryb: ${modeLine}
Zasady:
- Przepisz każdą pozycję DOKŁADNIE tak, jak jest napisana: ta sama forma (przypadek, osoba, czas) i ten sam zapis, nawet z błędem. Niczego nie poprawiaj i nie sprowadzaj do formy podstawowej.
- Jeśli obok jest rosyjskie tłumaczenie, wpisz je do "ru". Jeśli obok jest forma podstawowa (np. w nawiasie), wpisz ją do "base".
- Rosyjskich słów nie traktuj jako pozycji.
- "confidence": "high" albo "low" (nieczytelne pismo, niepewne litery). Niepewne litery zaznacz w "pl" jako [?].
- Bez powtórzeń.
Odpowiedz tylko JSON: {"items":[{"pl":"","ru":"","base":"","confidence":"high"}]}`;
}

// MARK: TZ 2

/** Level profile in Polish for the generation prompt. */
export function levelProfile(level) {
  const [lo, hi] = wordRange(level);
  const range = `${lo}–${hi} słów`;
  return {
    A1: `- Długość: ${range}.
- Zdania: proste, 4–8 słów.
- Czasy: tylko czas teraźniejszy; czas przyszły z „będę” + bezokolicznik tylko jako gotowa fraza.
- Przypadki: mianownik, biernik i miejscownik w częstych konstrukcjach (w domu, mam kota).
- Słownictwo: 1000 najczęstszych słów, codzienne i konkretne.
- Nie używaj: czasu przeszłego, zdań podrzędnych, imiesłowów.`,
    A2: `- Długość: ${range}.
- Zdania: do 12 słów, zdania współrzędnie złożone (i, ale, więc, bo).
- Czasy: teraźniejszy, przeszły i przyszły; podstawowe pary aspektowe.
- Przypadki: mianownik, biernik i miejscownik, a także dopełniacz (nie ma, dużo czegoś) i narzędnik (z kimś, jestem nauczycielką).
- Słownictwo: codzienne oraz częste czasowniki ruchu, miasto, praca.
- Nie używaj: imiesłowów, trybu przypuszczającego, strony biernej.`,
    B1: `- Długość: ${range}.
- Zdania: złożone podrzędnie (który, że, żeby, ponieważ, kiedy, jeśli).
- Czasy: wszystkie czasy, świadome przeciwstawienie aspektów, tryb przypuszczający (gdybym, chciałabym).
- Przypadki: wszystkie przypadki, liczebniki z przypadkami.
- Słownictwo: tematyczne (nauka, praca, zdrowie), wyrażanie opinii.
- Konstrukcje: wyrażanie opinii (moim zdaniem, wydaje mi się), spójniki (jednak, dlatego).
- Nie używaj: imiesłowów przysłówkowych uprzednich na -wszy, ciężkiego stylu urzędowego.`,
    B2: `- Długość: ${range}.
- Zdania: długie, z kilkoma zdaniami podrzędnymi i wtrąceniami.
- Czasy: wszystkie, także strona bierna (jest/został zrobiony) i formy bezosobowe na -no/-to (zrobiono).
- Przypadki: wszystkie, także trudniejszy rząd (zależeć od, dziękować za).
- Słownictwo: abstrakcyjne, publicystyczne, idiomy, synonimy.
- Konstrukcje: imiesłowy (-ący, -ny/-ty; rzadziej -ąc, -wszy), spójniki natomiast, w związku z tym, mimo że.`,
  }[level];
}

/** TZ 2, 4.1: a text on a topic at the chosen level. */
export function generatePrompt({ topic, kind, level, myWords }) {
  const lines = [
    'Jesteś autorem tekstów do nauki języka polskiego jako obcego. Czytelniczka mówi po rosyjsku.',
    `Napisz tekst na temat: „${sanitize(topic)}”. Temat może być podany po rosyjsku — tekst i tytuł pisz zawsze po polsku.`,
    `Rodzaj tekstu: ${TEXT_KINDS[kind].prompt}.`,
  ];
  if (kind === 'dialogue') lines.push('Każda kwestia dialogu to osobny akapit, który zaczyna się od myślnika (—).');
  lines.push(`Poziom: ${level}. Trzymaj się ściśle tego profilu poziomu:`);
  lines.push(levelProfile(level));
  if (myWords.length) lines.push(`Wpleć naturalnie te słowa (możesz je odmieniać): ${myWords.map(sanitize).join(', ')}.`);
  lines.push('Tekst ma być spójny, ciekawy, z realiami życia w Polsce. Bez tłumaczenia i komentarzy w tekście.');
  lines.push('Odpowiedz tylko JSON:');
  lines.push('{"title":"tytuł po polsku","paragraphs":["akapit 1","akapit 2"],"keyWords":[{"form":"forma jak w tekście","base":"forma podstawowa","ru":"перевод этой формы"}],"usedMyWords":["..."]}');
  lines.push(`"keyWords": 5–8 najprzydatniejszych słów lub kolokacji z tego tekstu dla poziomu ${level}, w formie DOKŁADNIE jak w tekście.`);
  lines.push(myWords.length
    ? '"usedMyWords": słowa z podanej listy, które pojawiły się w tekście — w formie DOKŁADNIE jak w tekście.'
    : '"usedMyWords": [].');
  return lines.join('\n');
}

/** TZ 2, 4.2: a word or phrase translated in the context of its sentence. */
export function translatePrompt({ selection, sentence, title }) {
  const lines = [];
  if (trimmed(title)) lines.push(`Tytuł tekstu: „${sanitize(title)}”`);
  lines.push(
    `Kontekst (zdanie z tekstu): „${collapse(sentence)}”`,
    `Przetłumacz na rosyjski polskie słowo lub frazę: „${collapse(selection)}” — dokładnie w tej formie i w tym znaczeniu, w jakim występuje w tym zdaniu.`,
    'W "ru" oddaj tę konkretną formę; jeśli z rosyjskiego tłumaczenia nie da się odgadnąć formy, dodaj w nawiasie krótką wskazówkę po rosyjsku, np. „врача (род./вин. п.)”.',
    'Odpowiedz tylko JSON:',
    '{"ru":"перевод этой формы в этом контексте","base":"forma podstawowa","pos":"część mowy po rosyjsku","form":"forma gramatyczna po polsku, np. Msc. l.poj.","alternation":"wymiana głosek względem formy podstawowej albo \\"\\"","note":"krótka uwaga po rosyjsku, jeśli znaczenie w tym kontekście jest nietypowe, albo \\"\\"","sentence_ru":"перевод всего предложения на русский"}',
  );
  return lines.join('\n');
}

// MARK: TZ 3

/** Connectors for the Akapit step: two of them must be used. */
export const CONNECTORS = [
  'po pierwsze', 'po drugie', 'moim zdaniem', 'z jednej strony', 'z drugiej strony', 'poza tym', 'dlatego',
  'jednak', 'na przykład', 'podsumowując', 'w związku z tym', 'mimo że', 'chociaż', 'natomiast',
  'przede wszystkim', 'wydaje mi się, że', 'co więcej', 'na koniec',
];

export function examForms(level, length) {
  if (level === 'B1') {
    return length === 'short'
      ? 'krótka forma użytkowa, np. życzenia, pozdrowienia z wakacji, zaproszenie, ogłoszenie, notatka dla współlokatora, krótki e-mail'
      : 'dłuższa forma, np. list prywatny lub oficjalny, e-mail z reklamacją, opowiadanie o wydarzeniu, opinia na forum';
  }
  return length === 'short'
    ? 'krótsza forma, np. e-mail lub list z prośbą, informacją, reklamacją, ogłoszenie, zaproszenie, notatka służbowa'
    : 'dłuższa forma argumentacyjna, np. rozprawka, artykuł z opinią, list formalny (do redakcji, do urzędu) z uzasadnieniem stanowiska';
}

export const AKAPIT_FORMS = 'krótka forma: e-mail, wpis na forum, opinia, wiadomość do znajomego albo notatka';

function taskFields(words) {
  return [
    'Dla zadania:',
    `- "form", "register": "formalny"|"nieformalny", "polecenie" (w stylu egzaminu), "punkty" (3–4 elementy treści do uwzględnienia), "words"${words == null ? '' : ` (${words})`}, "ru" (краткий перевод задания на русский),`,
    '- "plan": 3–4 części w kolejności [{"ru": nazwa części po rosyjsku, np. "Вступление", "Просьба", "Прощание", "phrases": 2–3 polskie początki zdań typowe dla tej formy}]. W listach i e-mailach plan zawiera formuły powitania i pożegnania (np. „Szanowni Państwo,”, „Z poważaniem”, „Pozdrawiam serdecznie”),',
    '- "connectors": 4–6 wyrażeń łączących pasujących do formy,',
    '- "ideas": 5–6 [{"ru": myśl po rosyjsku 2–5 słów, "pl": kluczowa polska kolokacja}].',
    'Odpowiedz tylko JSON: {"task":{"form":"","register":"","polecenie":"","punkty":[],"words":0,"ru":"","plan":[{"ru":"","phrases":[]}],"connectors":[],"ideas":[{"ru":"","pl":""}]}}',
  ];
}

/** TZ 3, 7.1: one task. `words` is "około 150" or "50–80". */
export function taskPrompt({ level, form, topic, words, must, mustConnectors }) {
  const lines = [
    `Jesteś autorem zadań Państwowego Egzaminu Certyfikatowego z języka polskiego jako obcego, poziom ${level}.`,
    'Ułóż jedno zadanie z części „Pisanie”.',
    `Forma: ${form}. Temat: ${topic ? sanitize(topic) : 'z życia codziennego w Polsce'}. Liczba słów: ${words}.`,
  ];
  if (topic) lines.push('Temat może być podany po rosyjsku — zadanie pisz po polsku.');
  if (must.length) {
    let line = `W zadaniu musi dać się naturalnie użyć słów: ${must.map(sanitize).join(', ')}`;
    if (mustConnectors.length) line += `, oraz wyrażeń: ${mustConnectors.join(', ')}`;
    lines.push(`${line}.`);
  }
  lines.push(...taskFields(null));
  return lines.join('\n');
}

/** "Свой текст": a task the learner brought from a sample test. */
export function ownTaskPrompt({ text, level, words }) {
  return [
    `Jesteś nauczycielem języka polskiego jako obcego. Rosyjskojęzyczna uczennica (poziom ${level}) ma napisać tekst na około ${words} słów. Oto zadanie, które przyniosła (po polsku albo po rosyjsku):`,
    '"""',
    prefix(trimmed(text), 2000),
    '"""',
    'Przygotuj je do pracy tak jak zadanie egzaminu. "polecenie": treść zadania po polsku; jeśli zadanie jest po polsku, przepisz je bez zmian. "punkty": elementy treści, które zadanie każe uwzględnić; jeśli ich nie wymienia, podaj 3 najważniejsze.',
    ...taskFields(words),
  ].join('\n');
}

/** TZ 3, 7.2: the handwritten text word for word. Plain text reply. */
export const TRANSCRIBE_PROMPT = 'Na zdjęciu (lub zdjęciach) jest odręczny tekst uczennicy po polsku. Kilka zdjęć to kolejne strony jednego tekstu, w tej kolejności. Przepisz go DOKŁADNIE tak, jak jest napisany — ze wszystkimi błędami ortograficznymi i gramatycznymi, brakującymi lub zbędnymi ogonkami, interpunkcją i podziałem na akapity. Niczego nie poprawiaj i nie dopisuj. Słowo, którego nie da się odczytać, zapisz jako [?]. Odpowiedz wyłącznie przepisanym tekstem, bez komentarzy.';

/** TZ 3, 7.4: the full check, with the coverage of the task points and the register. */
export function checkPrompt(task, text) {
  const lines = [
    `Jesteś egzaminatorem Państwowego Egzaminu Certyfikatowego z języka polskiego, poziom ${task.level}. Oceń tekst rosyjskojęzycznej uczennicy.`,
    `ZADANIE: ${task.form ? `${task.form}. ` : ''}${task.polecenie}`,
  ];
  if (task.punkty.length) lines.push(`Punkty: ${task.punkty.join('; ')}.`);
  lines.push(`Rejestr: ${task.register || 'odpowiedni do formy'}. Długość: około ${task.words} słów (tekst ma ${wordCount(text)}).`);
  const must = [...task.must, ...task.mustConnectors];
  if (must.length) lines.push(`Obowiązkowe słowa: ${must.join(', ')}.`);
  lines.push(
    'TEKST:',
    '"""',
    text,
    '"""',
    'Zwróć JSON:',
    '- "errors": [{"fragment": DOKŁADNY fragment z tekstu uczennicy (taki sam zapis), najkrótszy fragment z błędem, "correction": poprawna forma tego fragmentu, "type": "ortografia"|"gramatyka"|"leksyka"|"składnia"|"interpunkcja", "rule_ru": wyjaśnienie reguły po rosyjsku, max 20 słów}] — każdy błąd osobno; nie oznaczaj poprawnych wariantów stylistycznych,',
    '- "points": [{"punkt": tekst punktu, "status": "tak"|"częściowo"|"nie", "quote": cytat z tekstu, w którym punkt jest zrealizowany, albo ""}] — po jednym na każdy punkt zadania, w tej samej kolejności,',
    '- "register": {"expected": rejestr wymagany przez zadanie, "detected": rejestr tekstu, "consistent": true/false, "issues_ru": ["…"]} — sprawdź, czy forma zwracania się (Pan/Pani/Państwo albo ty) i formuły powitania i pożegnania są jednolite i pasują do zadania; problemy opisz po rosyjsku,',
    '- "scores": {"zadanie","spojnosc","gramatyka","leksyka","ortografia"} każde 0–5 jak na egzaminie: "zadanie" (realizacja polecenia, wszystkie punkty, forma, długość; pominięty punkt — najwyżej 3; tekst dużo dłuższy lub krótszy od wymaganego — obniż ocenę i wyjaśnij w summary_ru), "spojnosc" (spójność, logika, akapity, wyrażenia łączące), "gramatyka" (poprawność gramatyczna), "leksyka" (bogactwo i trafność słownictwa), "ortografia" (ortografia i interpunkcja),',
    '- "corrected_text": cały tekst poprawiony minimalnie, z zachowaniem stylu uczennicy,',
    '- "upgrade": 3 propozycje {"plain": fragment uczennicy, "better": ten sam sens na wyższym poziomie, "ru": po co to, krótko po rosyjsku},',
    '- "new_words": 3–6 słów lub kolokacji przydatnych w tym temacie, których uczennica nie użyła: {"pl": forma, w jakiej należy ich użyć w tym kontekście, "base": forma podstawowa, "ru": tłumaczenie tej formy},',
    '- "used": które obowiązkowe słowa zostały użyte (w dowolnej formie),',
    '- "summary_ru": 2–3 zdania po rosyjsku: co dobrze, co najważniejsze do poprawy.',
    'Oceniaj uczciwie i surowo, jak na prawdziwym egzaminie, bez zawyżania.',
    'Odpowiedz tylko JSON: {"errors":[],"points":[],"register":{"expected":"","detected":"","consistent":true,"issues_ru":[]},"scores":{"zadanie":0,"spojnosc":0,"gramatyka":0,"leksyka":0,"ortografia":0},"corrected_text":"","upgrade":[],"new_words":[],"used":[],"summary_ru":""}',
  );
  return lines.join('\n');
}
