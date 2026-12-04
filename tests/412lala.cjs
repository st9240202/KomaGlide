const assert = require('node:assert/strict');
const path = require('node:path');
const {launchSiteBrowser} = require('./site-fixture.cjs');

const origin = 'https://412lala.com';
const bookUrl = origin + '/book/123';
const chapterPath = id => '/book/chapter/' + id;
const html = body => '<!doctype html><meta charset="utf-8">' + body;
const row = (id, order, title) => '<li><a href="' + chapterPath(id) +
  '"><h3><i>' + order + '</i><em>' + title + '</em></h3><span>免费</span></a></li>';
const chapter = (title, body) => html(
  '<div class="novelread"><h2><em>《測試小說》</em>' + title + '</h2>' +
  '<div class="chapterContent"><div class="novelcontent">' + body + '</div>' +
  '<div class="footer"><div class="startp"><a href="/book/123">返回</a></div></div></div>' +
  '<p>推薦廣告</p></div>');

async function run() {
  const browser = await launchSiteBrowser();
  try {
    const context = await browser.newContext();
    await context.addInitScript(() => {
      window.GM = {getValue: async () => null, setValue: async () => {}, registerMenuCommand: () => {}};
    });
    await context.addInitScript({path: path.resolve(__dirname, '../dist/komaglide.user.js')});
    const responses = new Map([
      ['/book/123', html('<div class="bookinfocont"><h2 class="title"><b class="name">測試小說</b>言情</h2>' +
        '<div class="funbtn"><div><a href="/book/chapter/911">繼續閱讀</a></div></div></div>' +
        '<ul id="chapterlist">' + row(912, 2, '第2章') + row(911, 1, '第1章') + '</ul>')],
      [chapterPath(911), chapter('第1章', '<style>.icon-5:before { content: "\\4e00"; }</style>' +
        '<p>第<i class="icon-5"></i>段<span hidden>無關內容</span><br>首章換行。</p>')],
      [chapterPath(912), chapter('第2章', '<style>.icon-5::before { content: "\\4e8c"; }</style>' +
        '<p>第<i class="icon-5"></i>段</p>')],
      [chapterPath(913), chapter('受限章節', '<div>登入後閱讀</div>')],
    ]);
    await context.route(origin + '/**', route => {
      const body = responses.get(new URL(route.request().url()).pathname);
      return body ? route.fulfill({contentType: 'text/html', body}) : route.abort();
    });
    const page = await context.newPage();
    const launch = page.locator('[data-komaglide-novel-launch]');
    const reader = page.frameLocator('iframe[title="KomaGlide 小說閱讀器"]');
    await page.goto(bookUrl + '?fromread=http://412lala.com/book/456');
    await page.locator('.funbtn > div + [data-komaglide-novel-launch]').waitFor();
    await launch.click();
    await reader.getByText('第一段', {exact: true}).waitFor();
    assert.deepEqual(await reader.locator('#prose p').allTextContents(), ['第一段', '首章換行。']);
    await reader.locator('#next').click();
    await reader.getByText('第二段', {exact: true}).waitFor();
    await reader.locator('#reader-close').click();
    await page.goto(bookUrl);
    await launch.click();
    await reader.getByText('第二段', {exact: true}).waitFor();
    await page.goto(origin + chapterPath(911));
    await launch.click();
    await reader.getByText('第一段', {exact: true}).waitFor();
    await page.goto(origin + chapterPath(913));
    await page.waitForFunction(() => document.documentElement.hasAttribute('data-komaglide-started'));
    assert.equal(await launch.count(), 0);
    await page.goto(bookUrl + '#komaglide/novels');
    await context.setOffline(true);
    await page.getByRole('link', {name: '第2章'}).click();
    await reader.getByText('第二段', {exact: true}).waitFor();
    await reader.locator('#previous').click();
    await reader.getByText('第一段', {exact: true}).waitFor();
    console.log('412lala catalog, generated characters, direct chapter, resume and offline shelf passed');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
