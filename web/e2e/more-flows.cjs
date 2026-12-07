// More flows: form training, own task, «Проще» replacing the reader, adding one word.
// Usage: node web/build.mjs && node web/e2e/more-flows.cjs
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const out = process.env.SHOTS || path.join(require('os').tmpdir(), 'polish-web-shots');
require('fs').mkdirSync(out, { recursive: true });

const mock = require('./mock.cjs');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 430, height: 932 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('fonts.g')) errors.push(m.text()); });
  await page.addInitScript(mock);
  await page.goto('file://' + path.resolve(__dirname, '../dist/index.html'));
  await page.waitForSelector('.tabbar');
  const shot = (name) => page.screenshot({ path: path.join(out, `x-${name}.png`), fullPage: true });
  const depth = () => page.evaluate(() => (document.querySelector('.topbar') ? 'pushed' : 'root'));

  // Writing: form training
  await page.click('.tab:has-text("Письмо")');
  await page.click('.chip:has-text("list formalny")');
  await page.fill('input[aria-label="Тема"]', 'remont w bloku');
  await page.click('text=Создать задание');
  await page.waitForTimeout(1500);
  await shot('00-after-create');
  console.log('banners:', await page.locator('.banner').allTextContents(), 'prompts:', await page.evaluate(() => window.__prompts));
  await page.waitForSelector('textarea[aria-label="Текст"]', { timeout: 3000 });
  await shot('01-form-workspace');
  console.log('form workspace:', await depth());
  await page.click('button[aria-label="Назад"]');

  // Writing: own task
  await page.fill('textarea[aria-label="Задание"]', 'Napisz ogłoszenie o sprzedaży roweru. Opisz rower, podaj cenę i kontakt.');
  await page.click('button:has-text("Начать")');
  await page.waitForSelector('textarea[aria-label="Текст"]');
  console.log('own workspace:', await depth());
  await page.click('button[aria-label="Назад"]');
  await shot('02-writing-hub-with-draft');

  // Reading: generate, then «Проще» replaces the reader, and one back returns to the hub
  await page.click('.tab:has-text("Чтение")');
  await page.click('.chip:has-text("praca")');
  await page.click('text=Сгенерировать');
  await page.waitForSelector('article.reader');
  await page.click('button:has-text("Проще")');
  await page.waitForTimeout(800);
  await page.click('button[aria-label="Назад"]');
  console.log('after «Проще» and one back:', await depth());
  await shot('03-reading-hub-history');

  // Cards: one word
  await page.click('.tab:has-text("Карточки")');
  await page.click('text=Добавить слова');
  await shot('04-add-one');
  const inputs = await page.$$('main input:not([type=checkbox])');
  console.log('add-one inputs:', inputs.length);
  if (inputs.length >= 2) {
    await inputs[0].fill('rzece');
    await inputs[1].fill('реке');
  }
  await shot('05-add-one-filled');
  console.log(errors.length ? errors.join('\n') : 'no page errors');
  await browser.close();
})().catch((e) => { console.error('FAILED', e.message); process.exit(1); });
