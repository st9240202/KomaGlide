// Run node scripts/build.mjs first. One script manager serves two novel sites.
const assert = require('node:assert/strict');
const path = require('node:path');
const {launchSiteBrowser} = require('./site-fixture.cjs');

async function run() {
  const browser = await launchSiteBrowser();
  try {
    const context = await browser.newContext();
    const values = new Map();
    let storageAvailable = true;
    await context.exposeFunction('readFixtureValue', key => {
      if (!storageAvailable) throw new Error('Storage unavailable');
      return values.get(key) ?? null;
    });
    await context.exposeFunction('writeFixtureValue', (key, value) => {
      if (!storageAvailable) throw new Error('Storage unavailable');
      values.set(key, value);
    });
    await context.addInitScript(() => {
      window.GM = {getValue: window.readFixtureValue, setValue: window.writeFixtureValue, registerMenuCommand() {}};
    });
    await context.addInitScript({path: path.resolve(__dirname, '../dist/komaglide.user.js')});
    await context.route('https://czbooks.net/**', route => route.fulfill({contentType: 'text/html', body:
      '<!doctype html><meta charset="utf-8"><div class="chapter-detail"><h1 class="name">《潮聲》回港</h1>' +
      '<div class="content"><p>漁船回港。</p></div></div>'}));
    await context.route('https://412lala.com/**', route => route.fulfill({contentType: 'text/html', body:
      '<!doctype html><meta charset="utf-8"><div class="novelread"><h2><em>《車站》</em>月台</h2>' +
      '<div class="chapterContent"><div class="novelcontent"><p>列車進站。</p></div></div>' +
      '<div class="footer"><div class="startp"><a href="/book/123">返回</a></div></div></div>'}));
    const page = await context.newPage();
    const launch = page.locator('[data-komaglide-novel-launch]');
    const reader = page.frameLocator('iframe[title="KomaGlide 小說閱讀器"]');
    const first = 'https://czbooks.net/n/first/c2';
    await page.goto(first);
    await page.evaluate(() => {
      localStorage.setItem('kg1.novel.czbooks.first', JSON.stringify({
        chapter:'c2', anchor:{paragraph:0, offset:0}, theme:'sepia', size:23, leading:'invalid'
      }));
      localStorage.setItem('kg1.novel.czbooks.second', JSON.stringify({theme:'paper', size:16}));
    });
    await launch.click();
    await reader.locator('#prose p').first().waitFor();
    assert.equal(await reader.locator('html').getAttribute('data-theme'), 'sepia');
    assert.equal(await reader.locator('#size').inputValue(), '23');
    await page.waitForFunction(() => window.readFixtureValue('kg1.novel.preferences.v1'));
    assert.deepEqual(values.get('kg1.novel.preferences.v1'), {theme:'sepia', size:23});
    await reader.locator('#sidebar-toggle').click();
    await reader.locator('#settings-open').click();
    await reader.locator('[name="theme"][value="navy"]').check();
    await reader.locator('#size').press('ArrowRight');
    await reader.locator('#leading').selectOption('2.25');
    await reader.locator('#mode').selectOption('paged');
    await reader.locator('#page-layout').selectOption('single');
    await reader.locator('#writing').selectOption('vertical');
    await reader.getByRole('button', {name:'關閉設定'}).click();
    await reader.locator('#reader-close').click();
    async function checkPreferences(theme) {
      await reader.locator('#prose p').first().waitFor();
      assert.equal(await reader.locator('html').getAttribute('data-theme'), theme);
      assert.equal(await reader.locator('[name="theme"]:checked').inputValue(), theme);
      assert.equal(await reader.locator('#prose').evaluate(p => getComputedStyle(p).fontSize), '24px');
      assert.equal(await reader.locator('#leading').inputValue(), '2.25');
      assert.equal(await reader.locator('#mode').inputValue(), 'paged');
      assert.equal(await reader.locator('#writing').inputValue(), 'vertical');
      assert.equal(await reader.locator('#page-layout').inputValue(), 'single');
      assert.equal(await reader.locator('#sidebar-toggle').getAttribute('aria-expanded'), 'false');
    }
    await page.goto('https://czbooks.net/n/second/c1');
    await launch.click();
    await checkPreferences('navy');
    assert.deepEqual(await page.evaluate(() => ['first', 'second'].map(id =>
      JSON.parse(localStorage.getItem('kg1.novel.czbooks.' + id)).chapter)), ['c2', 'c1']);
    await page.goto('https://412lala.com/book/chapter/911');
    await launch.click();
    await checkPreferences('navy');
    await reader.locator('#settings-open').click();
    await reader.locator('[name="theme"][value="black"]').check();
    await reader.getByRole('button', {name:'關閉設定'}).click();
    await reader.locator('#reader-close').click();
    await page.goto(first + '#komaglide/novels');
    await page.getByRole('link', {name:'回港'}).first().click();
    await checkPreferences('black');
    await reader.locator('#reader-close').click();

    // A manager storage failure should still allow another book on this site to use the settings.
    storageAvailable = false;
    await page.goto(first);
    await launch.click();
    await checkPreferences('black');
    await reader.locator('#settings-open').click();
    await reader.locator('[name="theme"][value="sage"]').check();
    await reader.getByRole('button', {name:'關閉設定'}).click();
    await reader.locator('#reader-close').click();
    await page.goto('https://czbooks.net/n/third/c1');
    await launch.click();
    await checkPreferences('sage');
    console.log('Novel preference migration, cross-book and cross-site settings, separate bookmarks, shelf and local fallback passed');
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
