// Drives web/dist/index.html in Chromium with a stand-in Claude runtime (mock.cjs), in light and dark.
// Usage: node web/build.mjs && node web/e2e/flows.cjs   (screenshots go to $SHOTS or the temp folder)
const { chromium } = require('playwright');
const path = require('path');
const out = process.env.SHOTS || path.join(require('os').tmpdir(), 'polish-web-shots');
require('fs').mkdirSync(out, { recursive: true });

const mock = require('./mock.cjs');

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const run = async (theme) => {
    const page = await browser.newPage({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => errors.push(`${theme}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('fonts.g')) errors.push(`${theme} console: ${m.text()}`); });
    await page.addInitScript(mock);
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('file://' + path.resolve(__dirname, '../dist/index.html'));
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    const shot = (name) => page.screenshot({ path: path.join(out, `${theme}-${name}.png`), fullPage: true });
    await page.waitForSelector('.tabbar');
    // Cards: add a list
    await page.click('.tab:has-text("Карточки")');
    await shot('01-cards-empty');
    await page.click('text=Добавить слова');
    await page.click('.segmented button:has-text("Список")');
    await page.fill('textarea', 'rzece [rzeka]\nposzlam — (я) пошла\nprzy morzu');
    await page.click('text=Разобрать и добавить');
    await page.waitForSelector('text=Сохранить (3)');
    await page.waitForTimeout(400);
    await shot('02-review');
    await page.click('text=Исправить');
    await page.click('text=Сохранить (3)');
    await page.waitForSelector('text=Повторить');
    await shot('03-cards-hub');
    await page.click('text=Повторить');
    await page.fill('input[aria-label="Ответ по-польски"]', 'rzece');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(100);
    await shot('04-study-checked');
    for (let i = 0; i < 14; i += 1) {
      if (await page.$('text=Готово')) break;
      if (await page.$('button:has-text("Дальше")')) await page.click('button:has-text("Дальше")');
      else { await page.fill('input[aria-label="Ответ по-польски"]', 'zle'); await page.keyboard.press('Enter'); }
      await page.waitForTimeout(80);
    }
    await shot('05-study-done');
    // Reading
    await page.click('.tab:has-text("Чтение")');
    await page.click('.chip:has-text("mieszkanie")');
    await shot('06-reading-hub');
    await page.click('text=Сгенерировать');
    await page.waitForSelector('article.reader');
    await page.click('.w:has-text("mieszkania")');
    await page.waitForSelector('text=квартиры (род. п.)');
    await shot('07-reader-translation');
    await page.click('button:has-text("В карточку")');
    // Writing
    await page.click('.tab:has-text("Письмо")');
    await shot('08-writing-hub');
    await page.click('text=Начать абзац');
    await page.waitForSelector('textarea[aria-label="Текст"]');
    await page.fill('textarea[aria-label="Текст"]', 'Cześć Kasiu! Moje nowe mieszkanie jest duze i jasne. Ma duży balkon. Zapraszam w sobota.');
    await shot('09-workspace');
    await page.click('#check-button');
    // Switch tabs while Claude checks: the review must open in «Письмо», with a toast in «Настройки».
    await page.click('.tab:has-text("Настройки")');
    await page.waitForSelector('text=Готово — открой вкладку «Письмо»');
    await shot('11-settings');
    await page.click('.tab:has-text("Письмо")');
    await page.waitForSelector('text=Выполнение задания');
    await shot('10-feedback');
    await page.click('text=Исправленный текст');
    await page.click('text=Добавить в карточки');
    await page.waitForTimeout(1200);
    const docs = await page.evaluate(() => Object.keys(window.__docs));
    console.log(theme, 'db docs:', docs.join(', '));
    console.log(theme, 'null text nodes:', await page.evaluate(() => [...document.body.childNodes, ...document.getElementById('app').childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim() === 'null').length));
    await page.close();
  };
  await run('light');
  await run('dark');
  await browser.close();
  console.log(errors.length ? errors.join('\n') : 'no page errors');
})().catch((e) => { console.error('FAILED', e.message); process.exit(1); });
