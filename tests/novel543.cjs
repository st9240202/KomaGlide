// Build with node scripts/build.mjs before running this test.
const assert = require('node:assert/strict');
const path = require('node:path');
const { launchSiteBrowser } = require('./site-fixture.cjs');

const main = 'https://www.novel543.com';
const mirror = 'https://look.twword.com';
const book = '/0202709669/';
const catalog = book + 'dir';
const workTitle = '海邊的車站';
const titles = ['第一章 月台', '第二章 潮聲', '第三章 夜車'];
const chapterPath = (chapter, part = 1) => book + '8096_' + chapter + (part === 1 ? '' : '_' + part) + '.html';
const first = chapterPath(1), continuation = chapterPath(1, 2);
const paragraphs = ['海風吹過空蕩的月台。', '列車進站了。', '他在窗邊坐下。', '窗外是海。'];
const bundle = path.resolve(__dirname, '../dist/komaglide.user.js');

function chapterLink(index) {
  return '<li><a href="' + chapterPath(index) + '">' + titles[index - 1] + '</a></li>';
}

function directoryHTML() {
  return '<div class="info"><h1 class="title">' + workTitle + ' 章節列表</h1></div>' +
    '<div class="chaplist"><ul class="latest">' + chapterLink(3) + '</ul>' +
    '<ul class="all">' + [3, 2, 1].map(chapterLink).join('') + '</ul></div>';
}

function chapterHTML(chapter, part = 1) {
  const text = chapter === 1 ? paragraphs.slice(2 * (part - 1), 2 * part) : ['下一站到了。'];
  const prev = chapter === 1 && part === 2 ? first : chapterPath(Math.max(1, chapter - 1));
  const next = chapter === 1 && part === 1 ? continuation : chapterPath(chapter + 1);
  const title = titles[chapter - 1] + (chapter === 1 ? ' (' + part + '/2)' : '');
  return '<meta name="description" content="' + workTitle + ',' + workTitle + '小說閱讀,線上小說">' +
    '<div class="chapter-content"><h1>' + title + '</h1><div class="content"><p>' + text[0] +
    '</p><div class="adBlock"><p>廣告文字</p></div>' + (text[1] ? '<p>' + text[1] + '</p>' : '') +
    '</div></div><div class="foot-nav"><a href="' + prev + '">上一章</a>' +
    '<a href="' + main + catalog + '">目錄</a><a href="' + next + '">下一章</a></div>';
}

function installManager(perTabStorage) {
  window.commands = new Map();
  window.GM = {
    getValue: (key, fallback) => window.readFixtureValue(key, fallback),
    setValue: (key, value) => window.writeFixtureValue(key, value)
  };
  window.GM_registerMenuCommand = (name, callback) => window.commands.set(name, callback);
  if (perTabStorage) {
    window.GM_getTab = callback => window.readFixtureTab().then(callback);
    window.GM_saveTab = tab => window.writeFixtureTab(tab);
  }
  window.GM_xmlhttpRequest = options => {
    let aborted = false;
    window.fixtureRequest(options.url).then(response => {
      if (!aborted) options.onload({...response, response: response.body, responseText: response.body});
    }, error => {
      if (!aborted) options.onerror?.(error);
    });
    return {abort() { aborted = true; options.onabort?.(); }};
  };
}

async function run({direct = false, perTabStorage = false, populatedAlias = false} = {}) {
  const browser = await launchSiteBrowser();
  try {
    const context = process.env.PLAYWRIGHT_BROWSER === 'webkit' ? browser : await browser.newContext();
    const documents = new Map([
      [main + catalog, directoryHTML()], [mirror + first, chapterHTML(1)],
      [mirror + continuation, chapterHTML(1, 2)], [mirror + chapterPath(2), chapterHTML(2)],
      [mirror + chapterPath(3), chapterHTML(3)]
    ]);
    const requests = [], navigations = [];
    let missingPart = !direct;
    function responseFor(address) {
      const url = new URL(address);
      assert.ok([main, mirror].includes(url.origin), 'unexpected request to ' + url.origin);
      const finalUrl = (url.pathname === catalog ? main : mirror) + url.pathname;
      assert.ok(documents.has(finalUrl), 'unexpected request to ' + url.pathname);
      requests.push(finalUrl);
      return {status: url.pathname === continuation && missingPart ? 503 : 200, finalUrl, body: documents.get(finalUrl)};
    }
    const values = new Map();
    await context.exposeFunction('readFixtureValue', (key, fallback) => values.get(key) ?? fallback);
    await context.exposeFunction('writeFixtureValue', (key, value) => { values.set(key, value); });
    if (perTabStorage) {
      const tabs = new WeakMap();
      await context.exposeBinding('readFixtureTab', ({page}) => tabs.get(page) ?? {});
      await context.exposeBinding('writeFixtureTab', ({page}, tab) => { tabs.set(page, tab); });
    }
    await context.exposeFunction('fixtureRequest', url => {
      assert.equal(url, main + catalog, 'only the catalog requires a cross-origin request');
      return responseFor(url);
    });
    await context.addInitScript(installManager, perTabStorage);
    await context.addInitScript({path: bundle});
    await context.route(/^https?:/, async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (['/store.js', '/i18n.js'].includes(url.pathname)) {
        return route.fulfill({path: path.resolve(__dirname, '../library' + url.pathname), contentType: 'application/javascript'});
      }
      if (req.isNavigationRequest()) {
        navigations.push(url.href);
        if (url.origin === main && documents.has(mirror + url.pathname)) {
          if (populatedAlias) {
            return route.fulfill({contentType: 'text/html; charset=utf-8', body: documents.get(mirror + url.pathname)});
          }
          // Playwright bypasses route handlers after an HTTP redirect. A replacement
          // navigation lets Chromium exercise both origins using only fixture pages.
          return route.fulfill({contentType: 'text/html', body:
            '<script>location.replace(' + JSON.stringify(mirror + url.pathname) + ')</script>'});
        }
        return route.fulfill({contentType: 'text/html; charset=utf-8', body: documents.get(url.href) || directoryHTML()});
      }
      if (req.resourceType() !== 'fetch') return route.abort();
      const response = responseFor(url.href);
      if (response.finalUrl !== url.href) return route.abort();
      return route.fulfill({status: response.status, contentType: 'text/html; charset=utf-8', body: response.body});
    });

    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const launch = page.getByRole('button', {name: 'KomaGlide 小說閱讀器', exact: true});
    const reader = page.frameLocator('iframe[title="KomaGlide 小說閱讀器"]');
    async function checkChapterOne() {
      await reader.getByRole('heading', {name: titles[0], exact: true}).waitFor();
      assert.deepEqual(await reader.locator('#prose p').allTextContents(), paragraphs);
      assert.ok((await reader.locator('#meta').innerText()).startsWith(workTitle));
    }
    if (direct) {
      const source = (populatedAlias ? main : mirror) + continuation;
      await page.goto(source);
      await launch.waitFor();
      assert.equal(page.url(), source, 'direct visits wait for an explicit launch');
      assert.equal(await page.locator('iframe[title="KomaGlide 小說閱讀器"]').count(), 0);
      await launch.click();
      await checkChapterOne();
      assert.equal(page.url(), mirror + continuation, 'direct visits read on the shared chapter origin');
      await reader.locator('#toc').getByText(titles[2], {exact: true}).waitFor();
      assert.deepEqual(await reader.locator('#toc .chapter-name').allTextContents(), titles);
      assert.ok(requests.includes(mirror + first) && requests.includes(main + catalog));
      assert.ok(!requests.includes(mirror + chapterPath(2)), 'the next logical chapter was not needed');
      await reader.getByRole('button', {name: '返回原站'}).click();
      await page.waitForURL(source);
      await launch.waitFor();
      assert.equal(await page.locator('iframe[title="KomaGlide 小說閱讀器"]').count(), 0);
      return;
    }
    await page.goto(main + catalog);
    await launch.click();
    const retry = reader.getByRole('button', {name: '重試'});
    await retry.waitFor();
    assert.deepEqual(navigations, [main + catalog, main + first, mirror + first]);
    assert.deepEqual(await page.evaluate(async () => (await (await import('/store.js')).shelf()).chapters), [],
      'a failed continuation never becomes a saved chapter');
    missingPart = false;
    await retry.click();
    await checkChapterOne();
    assert.deepEqual(await reader.locator('#toc .chapter-name').allTextContents(), titles);
    assert.ok(requests.includes(mirror + continuation));
    assert.ok(!requests.some(url => url.endsWith(chapterPath(2)) || url.endsWith(chapterPath(3))),
      'opening the catalog only reads the selected chapter');

    await reader.locator('#next').click();
    await reader.getByRole('heading', {name: titles[1], exact: true}).waitFor();
    await reader.getByText('下一站到了。', {exact: true}).waitFor();
    await reader.getByRole('button', {name: '返回原站'}).click();
    await page.waitForURL(main + catalog);
    await launch.click();
    await reader.getByRole('heading', {name: titles[1], exact: true}).waitFor();
    assert.equal(new URL(page.url()).origin, mirror, 'catalog launches resume on the reading origin');
    await page.reload();
    await reader.getByRole('heading', {name: titles[1], exact: true}).waitFor();
    await reader.getByRole('button', {name: '返回原站'}).click();
    await page.waitForURL(main + catalog);
    await launch.click();
    await reader.getByRole('heading', {name: titles[1], exact: true}).waitFor();
    const beforeOffline = requests.length;
    await context.setOffline(true);
    await page.evaluate(() => window.commands.get('小說書庫')());
    await page.getByRole('heading', {name: workTitle, exact: true}).waitFor();
    await page.getByRole('link', {name: titles[0], exact: true}).click();
    await checkChapterOne();
    await reader.locator('#next').click();
    await reader.getByText('下一站到了。', {exact: true}).waitFor();
    assert.equal(requests.length, beforeOffline, 'both saved chapters reopen without any requests');
    await context.setOffline(false);

    for (const url of [main + '/search', 'https://unrelated.example' + catalog]) {
      await page.goto(url);
      await page.waitForFunction(() => window.commands.has('小說書庫'));
      assert.equal(await launch.count(), 0);
    }
  } finally {
    await browser.close();
  }
}

async function mainTests() {
  await run();
  await run({perTabStorage: true, populatedAlias: true});
  await run({direct: true});
  await run({direct: true, populatedAlias: true});
  console.log('Novel543 catalog handoff, direct entries from both hosts, split chapters, retry, resume and offline shelf passed');
}

mainTests().catch(error => { console.error(error); process.exitCode = 1; });
