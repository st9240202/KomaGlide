const assert = require('node:assert/strict');
const path = require('node:path');
const {launchSiteBrowser} = require('./site-fixture.cjs');

const article = 'http://suchiachi.blog.fc2.com/blog-entry-43934.html';
const story = '第82章 啟程<br>首段<span>接續</span>。<br>第一章裡提過這件事。' +
  '<br>第83章<br>次章正文。<br>第84章 歸途<br>末章正文。';
const clap = '<a href="//clap.fc2.com/post/suchiachi/">拍手</a>';
function fixture(mobile) {
  const body = mobile
    ? '<div id="entry"><div class="entry_title"><h2>測試作品(下)</h2></div><div class="entry_body"></div>' +
      '<div id="more43934">' + story + '</div></div>'
    : '<div id="e43934"><h2 class="entry_header">測試作品(下)</h2><div class="entry_body">' +
      clap + '<div id="more">' + story + '</div></div></div>';
  return '<!doctype html><meta charset="utf-8">' + body + '<aside>第85章 留言</aside>';
}

async function run() {
  const browser = await launchSiteBrowser();
  try {
    for (const mobile of [false, true]) {
      const context = await browser.newContext();
      await context.addInitScript(() => {
        window.GM = {getValue: async () => null, setValue: async () => {},
          registerMenuCommand: () => {}};
      });
      await context.addInitScript({path: path.resolve(__dirname, '../dist/komaglide.user.js')});
      let downloads = 0;
      await context.route(article + '*', route => {
        if (route.request().resourceType() === 'fetch') downloads++;
        return route.fulfill({contentType: 'text/html', body: fixture(mobile)});
      });
      const page = await context.newPage();
      await page.goto(article + (mobile ? '?sp' : ''));
      const launch = page.locator('[data-komaglide-novel-launch]');
      const reader = page.frameLocator('iframe[title="KomaGlide 小說閱讀器"]');
      await launch.click();
      await reader.getByText('首段接續。', {exact: true}).waitFor();
      assert.deepEqual(await reader.locator('#prose p').allTextContents(), ['首段接續。', '第一章裡提過這件事。']);
      assert.equal(await reader.locator('#number').textContent(), '第 82 章');
      assert.equal(await reader.locator('#chapter-count').textContent(), '全 3 章');
      await reader.locator('#next').click();
      await reader.getByText('次章正文。', {exact: true}).waitFor();
      await reader.locator('#reader-close').click();
      await launch.click();
      await reader.getByText('次章正文。', {exact: true}).waitFor();
      assert.equal(downloads, 0, 'Reading chapters in the open article uses its DOM');
      await reader.locator('#reader-close').click();

      await page.goto(article + '#komaglide/novels');
      await page.reload();
      await context.setOffline(true);
      await page.getByRole('link', {name: '第82章 啟程'}).click();
      await reader.getByText('首段接續。', {exact: true}).waitFor();
      await reader.locator('#next').click();
      await reader.getByText('次章正文。', {exact: true}).waitFor();
      await context.setOffline(false);
      await reader.locator('#next').click();
      await reader.getByText('末章正文。', {exact: true}).waitFor();
      assert.equal(downloads, 1, 'Shelf catalog refresh and missing chapters share one article request');
      await context.close();
    }
    console.log('Suchiachi desktop and mobile article chapters, resume and offline shelf passed');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
