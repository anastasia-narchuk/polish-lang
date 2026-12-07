// A stand-in for the Claude runtime in the browser runs: `sample` with canned replies picked by
// prompt text, an in-memory `db`, a user id. Runs in the page before its scripts (addInitScript).
const mock = () => {
  const docs = {};
  window.__docs = docs;
  window.__prompts = [];
  const reply = (input) => {
    window.__prompts.push(input.slice(0, 80));
    if (input.includes('Pozycje (forma;')) {
      const n = (input.match(/^\d+\. /gmu) || []).length;
      return JSON.stringify({ items: Array.from({ length: n }, (_, i) => ({ ru: i === 0 ? 'реке (дат./предл. п.)' : `перевод ${i + 1}`, base: i === 0 ? 'rzeka' : '', baseCheck: '', form: 'C./Msc. l.poj.', alternation: i === 0 ? 'k→c' : '', note: 'rzeka → rzece', fix: i === 1 ? 'poszłam' : '', isPolish: true })) });
    }
    if (input.includes('Napisz tekst na temat')) {
      return '```json\n' + JSON.stringify({ title: 'Nowe mieszkanie w Gdańsku', paragraphs: ['Anna szuka mieszkania w Gdańsku. Chce mieszkać blisko morza, ale ceny są wysokie.', '— Czy to mieszkanie jest jeszcze wolne? — pyta Anna przez telefon. Właściciel mówi, że tak, i zaprasza ją na obejrzenie w sobotę.', 'W sobotę Anna ogląda mieszkanie. Jest jasne, ma duży balkon i nowoczesną kuchnię. Anna jest zadowolona i podpisuje umowę.'], keyWords: [{ form: 'mieszkania', base: 'mieszkanie', ru: 'квартиры' }, { form: 'umowę', base: 'umowa', ru: 'договор (вин. п.)' }, { form: 'xyz', base: '', ru: '' }], usedMyWords: [] }) + '\n```';
    }
    if (input.includes('Kontekst (zdanie z tekstu)')) return JSON.stringify({ ru: 'квартиры (род. п.)', base: 'mieszkanie', pos: 'существительное', form: 'D. l.poj.', alternation: '', note: '', sentence_ru: 'Анна ищет квартиру в Гданьске.' });
    if (input.includes('Ułóż jedno zadanie') || input.includes('Przygotuj je do pracy')) {
      return JSON.stringify({ task: { form: 'e-mail do koleżanki', register: 'nieformalny', polecenie: 'Napisz e-mail do koleżanki o swoim nowym mieszkaniu.', punkty: ['opisz mieszkanie', 'napisz, co ci się podoba', 'zaproś koleżankę'], words: 65, ru: 'Напиши подруге письмо о новой квартире.', plan: [{ ru: 'Приветствие', phrases: ['Cześć Kasiu,', 'Co u ciebie?'] }, { ru: 'Описание', phrases: ['Moje nowe mieszkanie jest'] }, { ru: 'Прощание', phrases: ['Pozdrawiam serdecznie'] }], connectors: ['poza tym', 'dlatego', 'na przykład', 'jednak'], ideas: [{ ru: 'большой балкон', pl: 'duży balkon' }, { ru: 'рядом с парком', pl: 'blisko parku' }] } });
    }
    if (input.includes('Jesteś egzaminatorem')) {
      return JSON.stringify({ errors: [{ fragment: 'mieszkanie jest duze', correction: 'mieszkanie jest duże', type: 'ortografia', rule_ru: 'Над z в «duże» — точка: ż.' }, { fragment: 'w sobota', correction: 'w sobotę', type: 'gramatyka', rule_ru: 'После w о днях недели — винительный падеж.' }], points: [{ punkt: 'opisz mieszkanie', status: 'tak', quote: 'mieszkanie jest duze' }, { punkt: 'napisz, co ci się podoba', status: 'częściowo', quote: '' }, { punkt: 'zaproś koleżankę', status: 'nie', quote: '' }], register: { expected: 'nieformalny', detected: 'nieformalny', consistent: true, issues_ru: [] }, scores: { zadanie: 4, spojnosc: 4, gramatyka: 3, leksyka: 3, ortografia: 3 }, corrected_text: 'Cześć Kasiu! Moje nowe mieszkanie jest duże i jasne. Zapraszam cię w sobotę.', upgrade: [{ plain: 'jest duże', better: 'jest przestronne', ru: 'богаче лексика' }], new_words: [{ pl: 'przestronne', base: 'przestronny', ru: 'просторное' }, { pl: 'parapetówkę', base: 'parapetówka', ru: 'новоселье (вин. п.)' }], used: ['mieszkanie'], summary_ru: 'Хорошее начало, но не хватает приглашения. Проверь ogonki.' });
    }
    if (input.includes('Na zdjęciu (zdjęciach) są notatki')) return JSON.stringify({ items: [{ pl: 'rzece', ru: '', base: 'rzeka', confidence: 'high' }, { pl: 'gó[?]a', ru: 'гора', base: '', confidence: 'low' }] });
    if (input.includes('odręczny tekst')) return 'Cześć Kasiu! Moje nowe mieszkanie jest duze. Zapraszam w sobota.';
    return 'wtorek';
  };
  const sample = async (input, opts = {}) => {
    const prompt = typeof input === 'string' ? input : input[input.length - 1].content;
    await new Promise((r) => setTimeout(r, prompt.includes('Jesteś egzaminatorem') ? 1200 : 150));
    const text = reply(prompt);
    opts.onText?.({ text, delta: text });
    return { text, truncated: false, modelTierApplied: 'default' };
  };
  sample.limits = async () => ({ maxPromptBytes: 262144, images: { maxCount: 5, maxInputBytes: 20e6, mediaTypes: ['image/jpeg', 'image/png'] } });
  const collection = (p) => ({
    get: async () => ({ docs: Object.entries(docs).filter(([k]) => k.startsWith(p + '/')).map(([k, v]) => ({ id: k.slice(p.length + 1), exists: true, data: () => v })) }),
    doc: (id) => ({ set: async (body) => { docs[`${p}/${id}`] = JSON.parse(JSON.stringify(body)); } }),
  });
  window.claude = { use: async (name) => (name === 'sample' ? sample : name === 'db' ? { collection } : name === 'user' ? { id: async () => 'u1' } : null) };
};
module.exports = mock;
