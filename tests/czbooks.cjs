// Run node scripts/build.mjs, then node tests/czbooks.cjs with playwright-core.
const assert = require('node:assert/strict');
const path = require('node:path');
const { webkit } = require('playwright-core');
const { launchSiteBrowser } = require('./site-fixture.cjs');
const useWebKit = process.env.PLAYWRIGHT_BROWSER === 'webkit';

const origin = 'https://czbooks.net';
const catalog = origin + '/n/sample';
const titles = ['潮聲', '候船室', '回港'];
const body = index => ('第 ' + index + ' 章的測試正文。').repeat(90);
const novelKey = ['小說狂人', 'sample'];
const libraryPath = path.resolve(__dirname, '../library');
const dist = path.resolve(__dirname, '../dist/komaglide.user.js');

function installManager(stayStyle) {
  const values = new Map();
  window.commands = new Map();
  window.GM = {
    getValue: async (key, fallback) => values.get(key) ?? fallback,
    setValue: async (key, value) => { values.set(key, value); },
  };
  window.registrations = [];
  const register = (name, callback) => {
    window.registrations.push(name);
    window.commands.set(name, callback);
    return name;
  };
  const unregister = name => window.commands.delete(name);
  const openTab = url => { window.shelfUrl = url; };
  if (stayStyle) {
    window.GM.getValue = (key, fallback) => values.get(key) ?? fallback;
    window.GM.registerMenuCommand = register;
    window.GM.unregisterMenuCommand = unregister;
    window.GM.openInTab = openTab;
  } else {
    window.GM_registerMenuCommand = register;
    window.GM_unregisterMenuCommand = unregister;
    window.GM_openInTab = openTab;
  }
}

async function swipeAtChapterEnd(page, reader) {
  await reader.locator('#reader').evaluate(element => {
    const doc = element.ownerDocument;
    const area = doc.documentElement.classList.contains('native-scroll') ? doc.scrollingElement : element;
    area.scrollTop = area.scrollHeight;
  });
  if (useWebKit) {
    await reader.locator('#chapter-end button').evaluate(button => {
      const win = button.ownerDocument.defaultView;
      const rect = button.getBoundingClientRect();
      for (const [type, dy] of [['touchstart', 0], ['touchmove', 15], ['touchmove', 80], ['touchend', 100]]) {
        const touch = {identifier: 1, target: button, clientX: rect.x + rect.width / 2,
          clientY: rect.y + rect.height / 2 - dy};
        const event = new win.Event(type, {bubbles: true, cancelable: true});
        Object.defineProperties(event, {
          touches: {value: type === 'touchend' ? [] : [touch]}, changedTouches: {value: [touch]},
        });
        button.dispatchEvent(event);
      }
    });
    return;
  }
  const box = await reader.locator('#chapter-end button').boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]});
    for (const delta of [15, 38, 72, 115]) {
      await session.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x, y: y - delta}]});
    }
    await session.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  } finally { await session.detach(); }
}

async function verifyPagedGestures(page, reader) {
  const session = useWebKit ? null : await page.context().newCDPSession(page);
  const prose = reader.locator('#prose');
  const counter = reader.locator('#percent');
  async function settings(mode, writing) {
    await reader.locator('#settings-open').click();
    await reader.locator('#writing').selectOption(writing);
    await reader.locator('#mode').selectOption(mode);
    await reader.getByRole('button', {name: '關閉設定'}).click();
  }
  const currentPage = async () => Number((await counter.innerText()).split(' / ')[0]);
  async function tap(fraction) {
    const box = await prose.boundingBox();
    await page.touchscreen.tap(box.x + box.width * fraction, box.y + box.height / 2);
  }
  async function swipe(target, dx, dy, {x = 0.5, y = 0.5, fingers = 1, cancel = false, hold = false} = {}) {
    const box = await target.boundingBox();
    const start = {x: box.x + box.width * x, y: box.y + box.height * y};
    if (session) {
      const points = fraction => Array.from({length: fingers}, (_, id) => ({
        id, x: start.x + dx * fraction + id * 25, y: start.y + dy * fraction
      }));
      await session.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: points(0)});
      if (hold) await new Promise(resolve => setTimeout(resolve, 420));
      for (const fraction of [0.45, 1]) {
        await session.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: points(fraction)});
      }
      await session.send('Input.dispatchTouchEvent', {type: cancel ? 'touchCancel' : 'touchEnd', touchPoints: []});
      return;
    }
    // Playwright WebKit exposes native taps but no swipe injection. Use the
    // element under the finger as the target, including padding outside #prose.
    await target.evaluate(async (element, {x, y, dx, dy, fingers, cancel, hold}) => {
      const doc = element.ownerDocument;
      const bounds = element.getBoundingClientRect();
      const sx = bounds.x + bounds.width * x, sy = bounds.y + bounds.height * y;
      const hit = doc.elementFromPoint(sx, sy);
      const phases = [['touchstart', 'pointerdown', 0], ['touchmove', 'pointermove', 0.45],
        ['touchmove', 'pointermove', 1], cancel ? ['touchcancel', 'pointercancel', 1] : ['touchend', 'pointerup', 1]];
      for (const [type, pointer, fraction] of phases) {
        const touches = Array.from({length: fingers}, (_, identifier) => ({
          identifier, target: hit, clientX: sx + dx * fraction + identifier * 25, clientY: sy + dy * fraction
        }));
        for (const {identifier, clientX, clientY} of touches) {
          hit.dispatchEvent(new doc.defaultView.PointerEvent(pointer, {bubbles: true, cancelable: true,
            pointerType: 'touch', pointerId: identifier + 1, isPrimary: identifier === 0, clientX, clientY}));
        }
        const event = new doc.defaultView.Event(type, {bubbles: true, cancelable: true});
        Object.defineProperties(event, {changedTouches: {value: touches},
          touches: {value: type === 'touchend' || type === 'touchcancel' ? [] : touches}});
        hit.dispatchEvent(event);
        if (type === 'touchstart' && hold) await new Promise(resolve => setTimeout(resolve, 420));
      }
    }, {x, y, dx, dy, fingers, cancel, hold});
  }
  try {
    await settings('paged', 'horizontal');
    assert.ok(Number((await counter.innerText()).split(' / ')[1]) >= 2);
    const heading = reader.locator('#chapter-title');
    const article = reader.locator('#reader article');
    await swipe(heading, -40, 27);
    assert.equal(await currentPage(), 2, 'short diagonal swipe starting on heading advances exactly once');
    await swipe(article, 48, 3, {y: 0.01});
    assert.equal(await currentPage(), 1, 'backward swipe starting in the top margin');
    await swipe(prose, -40, 20);
    assert.equal(await currentPage(), 2, 'short diagonal swipe in prose');
    await tap(0.15);
    assert.equal(await currentPage(), 1, 'horizontal left tap goes back one page');
    await tap(0.85);
    assert.equal(await currentPage(), 2, 'horizontal right tap advances one page');
    await tap(0.5);
    assert.equal(await currentPage(), 2, 'center tap preserves the page');
    for (const [action, dx, dy, options] of [
      ['small drag at the right edge', -18, -4, {x: 0.85}],
      ['vertical pan', -18, -80], ['two-finger pan', -45, 2, {fingers: 2}],
      ['cancelled swipe', -44, 2, {cancel: true}], ['long press', 0, 0, {x: 0.85, hold: true}]
    ]) {
      await swipe(prose, dx, dy, options);
      assert.equal(await currentPage(), 2, action + ' preserves the page');
    }
    await prose.locator('p').first().evaluate(p => {
      const range = p.ownerDocument.createRange();
      range.selectNodeContents(p);
      const selection = p.ownerDocument.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await swipe(prose, -50, 0);
    assert.equal(await currentPage(), 2, 'swiping with text selected preserves the page');
    await prose.evaluate(p => p.ownerDocument.getSelection().removeAllRanges());
    await tap(0.15);
    await settings('paged', 'vertical');
    assert.equal(await currentPage(), 1);
    await swipe(prose, 40, -20);
    assert.equal(await currentPage(), 2, 'vertical writing advances on a rightward swipe');
    await tap(0.85);
    assert.equal(await currentPage(), 1, 'vertical writing goes back on a right tap');
    await tap(0.15);
    assert.equal(await currentPage(), 2, 'vertical writing advances on a left tap');
    await swipe(heading, -40, 0);
    assert.equal(await currentPage(), 1, 'vertical writing goes back on a leftward swipe');
    await settings('scroll', 'horizontal');
  } finally { await session?.detach(); }
}

async function verifyStore(page) {
  const stats = await page.evaluate(async novelKey => {
    const {putNovelChapter, putPage, readNovelChapter, readNovelCatalog, readExportChapters, markComicChapterRead,
      setFavorite, setLimit, shelf} = await import('/store.js');
    const first = [...novelKey, 'c1'];
    const third = [...novelKey, 'c3'];
    const paragraphs = await readNovelChapter(first);
    const textBytes = new TextEncoder().encode(JSON.stringify(paragraphs)).byteLength;
    const exportRejected = await readExportChapters([first], () => {}, new AbortController().signal)
      .then(() => false, () => true);
    const {chapters} = await shelf();
    const [site, workId, chapterId] = first;
    const {workTitle, chapterTitle, order} = chapters.find(chapter => chapter.key[2] === chapterId);
    await putNovelChapter({site, workId, chapterId, workTitle, chapterTitle, order}, paragraphs);
    const before = await shelf();
    const catalogBytes = new TextEncoder().encode(JSON.stringify(await readNovelCatalog(workId))).byteLength;
    await readNovelChapter(third); // Read more recently than the favorite.
    await putPage({site: location.origin, workId: 'comic', chapterId: 'ch1', index: 1}, new Blob(['comic']));
    await setLimit(catalogBytes + textBytes + 5);
    const after = await shelf();
    const firstKept = Boolean(await readNovelChapter(first));
    const thirdKept = Boolean(await readNovelChapter(third));
    await setFavorite(first, false);
    await markComicChapterRead([location.origin, 'comic', 'ch1']);
    await setLimit(5);
    const afterEviction = await shelf();
    return {
      before: before.state.used, after: after.state.used, textBytes, catalogBytes, exportRejected,
      first: firstKept, third: thirdKept,
      comic: after.chapters.some(chapter => chapter.key[1] === 'comic'),
      catalogRemoved: await readNovelCatalog(workId) === undefined, finalBytes: afterEviction.state.used,
    };
  }, novelKey);
  assert.deepEqual(stats, {
    before: stats.catalogBytes + stats.textBytes * 3, after: stats.catalogBytes + stats.textBytes + 5,
    textBytes: stats.textBytes, catalogBytes: stats.catalogBytes, exportRejected: true,
    first: true, third: false, comic: true, catalogRemoved: true, finalBytes: 5,
  });
}

async function verifyManagedNovel(page, reader) {
  const context = page.context();
  await page.evaluate(async ({novelKey, catalog, titles}) => {
    const {DEFAULT_LIMIT, putNovelChapter, renameShelfItem, saveNovelCatalog, setLimit} = await import('/store.js');
    await setLimit(DEFAULT_LIMIT);
    const [site, workId] = novelKey;
    const entries = titles.map((title, index) => ({
      id: 'c' + (index + 1), title, order: index + 1, url: catalog + '/c' + (index + 1)
    }));
    for (const {id, title, order} of [entries[0], entries[2]]) {
      await putNovelChapter({site, workId, chapterId: id, workTitle: '潮汐小說', chapterTitle: title, order}, [title]);
    }
    entries[1].title = '舊目錄第二章';
    await saveNovelCatalog(workId, entries);
    await renameShelfItem(novelKey, '我的潮汐小說');
    await renameShelfItem([...novelKey, 'c3'], '我的回港');
  }, {novelKey, catalog, titles});
  await context.setOffline(true);
  await page.getByRole('link', {name: '全部作品', exact: true}).click();
  await page.getByRole('heading', {name: '我的潮汐小說', exact: true}).waitFor();
  await page.getByRole('link', {name: '潮聲', exact: true}).click();
  await reader.getByRole('heading', {name: '潮聲', exact: true}).waitFor();
  await reader.getByRole('button', {name: '目錄', exact: true}).click();
  const toc = reader.locator('#mobile-toc');
  await toc.getByRole('button', {name: /舊目錄第二章/}).waitFor();
  await toc.getByRole('button', {name: /我的回港/}).waitFor();
  await context.setOffline(false);
  await toc.getByRole('button', {name: /候船室/}).waitFor();
  // A reader already open during removal can download a chapter again.
  await page.evaluate(async novelKey => {
    const {removeShelfChapters} = await import('/store.js');
    await removeShelfChapters(['c1', 'c3'].map(id => [...novelKey, id]));
  }, novelKey);
  await toc.getByRole('button', {name: /我的回港/}).click();
  await reader.getByText(body(3)).waitFor();
  const names = await page.evaluate(async novelKey => {
    const {chapter} = await (await import('/store.js')).readChapter([...novelKey, 'c3']);
    return [chapter.workTitle, chapter.chapterTitle];
  }, novelKey);
  assert.deepEqual(names, ['潮汐小說', '回港']);
}

async function verifyResume(context, page, reader, ios) {
  const menus = ['開啟 KomaGlide 書庫', '小說書庫', 'KomaGlide 小說閱讀器'];
  for (const event of ['pageshow', 'visibilitychange', 'reinjection']) {
    await page.evaluate(event => {
      window.commands.clear();
      if (event === 'pageshow') window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true}));
      if (event === 'visibilitychange') {
        Object.defineProperty(document, 'visibilityState', {configurable: true, value: 'visible'});
        document.dispatchEvent(new Event('visibilitychange'));
        delete document.visibilityState;
      }
    }, event);
    if (event === 'reinjection') await page.addScriptTag({path: dist});
    await page.waitForFunction(() => window.commands.size === 3);
    assert.deepEqual(await page.evaluate(() => [...window.commands.keys()]), menus, event + ' restores menus');
    assert.equal(await reader.locator('#reader').count(), 1, 'A live reader is not mounted twice');
  }
  await reader.locator('#reader').evaluate(element => {
    const doc = element.ownerDocument;
    const area = doc.documentElement.classList.contains('native-scroll') ? doc.scrollingElement : element;
    area.scrollTop = 450;
    doc.defaultView.dispatchEvent(new PageTransitionEvent('pagehide', {persisted: true}));
  });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('kg1.novel.czbooks.sample.progress.c3'))?.offset > 0);
  if (ios) {
    // A new JS realm with the old HTML models a discarded Stay context. No
    // event listeners, manager commands, or tab session storage survive here.
    const html = await page.evaluate(() => {
      const root = document.documentElement.cloneNode(true);
      root.querySelectorAll('script').forEach(script => script.remove());
      return '<!doctype html>' + root.outerHTML;
    });
    const restored = await context.newPage();
    await restored.route(catalog, route => route.fulfill({contentType: 'text/html', body: html}));
    await restored.goto(catalog);
    await restored.getByText(body(3)).waitFor();
    assert.ok(await restored.evaluate(() => scrollY) > 300, 'Inert reader HTML restores its saved position');
    await restored.getByRole('button', {name: '閱讀設定'}).click();
    await restored.getByRole('button', {name: '關閉設定'}).click();
    await restored.unroute(catalog);
    await restored.getByRole('button', {name: '返回原站'}).click();
    await restored.getByRole('button', {name: 'KomaGlide 小說閱讀器', exact: true}).waitFor();
    await restored.close();
  }
  // A discarded whole tab reloads the source document. Its tab-local resume
  // record must reopen the current chapter, rather than the original entry.
  await page.reload();
  await reader.getByText(body(3)).waitFor();
  assert.ok(await reader.locator('#reader').evaluate(element =>
    Math.max(element.scrollTop, element.ownerDocument.scrollingElement.scrollTop)) > 300,
    'Reloading restores the active chapter and its position');
  await reader.getByRole('button', {name: '返回原站'}).click();
  await page.getByRole('button', {name: 'KomaGlide 小說閱讀器', exact: true}).waitFor();
  assert.equal(await page.evaluate(() => sessionStorage.getItem('kg1.novel-resume')), null,
    'Explicitly closing the reader clears automatic resume');
  await page.evaluate(() => window.commands.get('KomaGlide 小說閱讀器')());
  await reader.getByText(body(3)).waitFor();
}

async function run(ios) {
  const options = {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true,
    ...(ios ? {userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS like Mac OS X) AppleWebKit/605.1.15"} : {})};
  const browser = useWebKit ? await webkit.launchPersistentContext('', options) : await launchSiteBrowser();
  try {
    const context = useWebKit ? browser : await browser.newContext(options);
    context.on('page', page => page.on('pageerror', error => console.error('Page error:', error)));
    await context.addInitScript(installManager, ios);
    await context.addInitScript({path: dist});
    const fetched = [];
    await context.route(origin + '/**', route => {
      const {pathname} = new URL(route.request().url());
      if (pathname === '/store.js' || pathname === '/i18n.js') {
        return route.fulfill({path: path.join(libraryPath, pathname), contentType: 'application/javascript'});
      }
      if (pathname === '/n/sample') {
        const links = titles.map((title, i) => '<a href="/n/sample/c' + (i + 1) + '">' + title + '</a>').join('');
        return route.fulfill({contentType: 'text/html', body:
          '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
          '<div class="novel-detail"><h1 class="title">《潮汐小說》</h1><div id="chapter-list">' + links + '</div></div>'});
      }
      const index = Number(pathname.match(/\/c(\d+)$/)?.[1]);
      if (!index) return route.abort();
      fetched.push(index);
      return route.fulfill({contentType: 'text/html', body:
        '<!doctype html><meta charset="utf-8"><div class="chapter-detail">' +
        '<h1 class="name">《潮汐小說》' + titles[index - 1] + '</h1><div class="content"><p>' + body(index) + '</p></div></div>'});
    });

    const page = await context.newPage();
    await page.goto(catalog);
    const launch = page.getByRole('button', {name: 'KomaGlide 小說閱讀器', exact: true});
    await launch.waitFor();
    await page.addScriptTag({path: dist});
    assert.equal(await launch.count(), 1);
    await launch.evaluate(button => { button.click(); button.click(); });
    const reader = ios ? page : page.frameLocator('iframe[title="KomaGlide 小說閱讀器"]');
    await reader.getByText(body(1)).waitFor();
    await page.addScriptTag({path: dist});
    assert.equal(await reader.locator('#reader').count(), 1);
    await page.waitForFunction(() => window.commands.size === 3);
    assert.deepEqual(await page.evaluate(() => [...window.commands.keys()]),
      ['開啟 KomaGlide 書庫', '小說書庫', 'KomaGlide 小說閱讀器'], 'Menus survive reinjection without duplicate entries');
    await verifyPagedGestures(page, reader);
    if (ios) {
      assert.equal(await page.evaluate(() => {
        window.scrollTo(0, 300);
        return window.scrollY >= 300 && document.getElementById('reader').scrollTop === 0;
      }), true, 'The top-level document scrolls on iOS');
    }
    await reader.locator('#reader').evaluate(element => {
      const doc = element.ownerDocument;
      const area = doc.documentElement.classList.contains('native-scroll') ? doc.scrollingElement : element;
      area.scrollTop = 450;
    });
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('kg1.novel.czbooks.sample.progress.c1'))?.offset > 0);
    await reader.getByRole('button', {name: '目錄', exact: true}).click();
    await reader.locator('#mobile-toc').getByRole('button', {name: /回港/}).click();
    await reader.getByText(body(3)).waitFor();
    await verifyResume(context, page, reader, ios);
    await reader.getByRole('button', {name: '返回原站'}).click();
    await page.getByRole('button', {name: 'KomaGlide 小說閱讀器'}).click();
    await reader.getByText(body(3)).waitFor();
    await reader.getByRole('button', {name: '返回原站'}).click();
    assert.deepEqual(fetched, [1, 3], 'Reopening the source reader uses the saved chapter');
    const direct = await context.newPage();
    const directUrl = catalog + '/c3';
    await direct.route(catalog, route => route.abort());
    await direct.route(directUrl, route => route.fulfill({contentType: 'text/html', body:
      '<!doctype html><meta charset="utf-8"><div class="chapter-detail"><h1 class="name">《潮汐小說》回港</h1>' +
      '<div class="content"><p>' + body(3) + '</p></div></div>'}));
    await direct.goto(directUrl);
    await direct.getByRole('button', {name: 'KomaGlide 小說閱讀器'}).click();
    const directReader = ios ? direct : direct.frameLocator('iframe[title="KomaGlide 小說閱讀器"]');
    await directReader.getByText(body(3)).waitFor();
    await directReader.getByRole('button', {name: '目錄', exact: true}).click();
    await directReader.locator('#mobile-toc .chapter-link').filter({hasText: '候船室'}).waitFor();
    await direct.close();
    await page.evaluate(() => window.commands.get('開啟 KomaGlide 書庫')());
    await page.waitForFunction(() => window.shelfUrl?.endsWith('#komaglide/shelf'));
    assert.equal(await page.evaluate(() => window.shelfUrl), catalog + '#komaglide/shelf');

    const other = await context.newPage();
    const otherSite = 'https://unrelated.example/';
    await other.route(otherSite, route => route.fulfill({contentType: 'text/html', body: '<!doctype html><title>Other site</title>'}));
    await other.goto(otherSite);
    await other.exposeFunction('sharedValue', (key, fallback) =>
      page.evaluate(([key, fallback]) => GM.getValue(key, fallback), [key, fallback]));
    await other.evaluate(() => { GM.getValue = window.sharedValue; });
    await other.waitForFunction(() => window.commands.has('小說書庫'));
    await other.evaluate(() => window.commands.get('小說書庫')());
    const novelShelf = await other.evaluate(() => window.shelfUrl);
    assert.equal(novelShelf, catalog + '#komaglide/novels');
    await other.goto(novelShelf);
    await other.getByRole('heading', {name: '小說書庫', exact: true}).waitFor();
    await other.getByText('小說狂人 · 已存 2 章').waitFor();
    // Simulate a book cached by a version that stored text but no catalog.
    await page.evaluate(async () => (await import('/store.js')).saveNovelCatalog('sample', []));
    let releaseCatalog;
    const gate = new Promise(resolve => { releaseCatalog = resolve; });
    await other.route(catalog, async route => {
      await gate;
      await route.fallback();
    });
    await other.getByRole('link', {name: '潮聲'}).click();
    const otherReader = ios ? other : other.frameLocator('iframe[title="KomaGlide 小說閱讀器"]');
    await otherReader.getByText(body(1)).waitFor();
    assert.equal(await otherReader.locator('#next').isDisabled(), true, 'Wait for the missing catalog entry instead of skipping a chapter');
    releaseCatalog();
    assert.equal(await otherReader.locator('#toc .chapter-link, #mobile-toc .chapter-link').count(), 0,
      'The mobile reader leaves both catalogs unmounted until requested');
    await otherReader.getByRole('button', {name: '目錄', exact: true}).click();
    await otherReader.locator('#mobile-toc .chapter-link').filter({hasText: '候船室'}).waitFor();
    await page.waitForFunction(async () => (await (await import('/store.js')).readNovelCatalog('sample'))?.length === 3);
    await other.close();

    await page.reload();
    await context.setOffline(true);
    await page.evaluate(() => window.commands.get('開啟 KomaGlide 書庫')());
    await page.getByRole('heading', {name: '潮汐小說'}).waitFor();
    await page.getByText('小說狂人 · 已存 2 章').waitFor();
    assert.equal(await page.getByText('可離線讀').count(), 2);
    assert.equal(await page.getByRole('link', {name: '候船室'}).count(), 0);
    await page.getByRole('link', {name: '潮聲'}).click();
    await reader.getByText(body(1)).waitFor();
    assert.ok(await reader.locator('#reader').evaluate(element =>
      Math.max(element.scrollTop, element.ownerDocument.scrollingElement.scrollTop)) > 300,
      'Opening a previously read chapter from the offline shelf restores its text position');
    await reader.getByRole('button', {name: '目錄', exact: true}).click();
    await reader.locator('#mobile-toc .chapter-link').filter({hasText: '候船室'}).waitFor();
    await reader.getByRole('button', {name: '關閉目錄'}).click();
    assert.deepEqual(fetched, [1, 3], 'The full catalog does not prefetch any chapter text');
    await swipeAtChapterEnd(page, reader);
    await reader.getByRole('button', {name: '重試'}).waitFor();
    assert.equal(await reader.locator('#chapter-title').innerText(), '潮聲');
    await context.setOffline(false);
    await reader.getByRole('button', {name: '重試'}).click();
    await reader.getByText(body(2)).waitFor();
    assert.deepEqual(fetched, [1, 3, 2], 'Retry downloads just the missing chapter');
    await context.setOffline(true);
    await swipeAtChapterEnd(page, reader);
    await reader.getByText(body(3)).waitFor();
    await reader.getByText('第 3 章', {exact: true}).waitFor();
    await page.reload();
    await reader.getByText(body(3)).waitFor();
    await reader.getByRole('button', {name: '返回書庫'}).click();
    await page.getByRole('heading', {name: '潮汐小說'}).waitFor();
    await page.getByRole('link', {name: '候船室'}).click();
    await reader.getByText(body(2)).waitFor();
    await reader.getByRole('button', {name: '返回書庫'}).click();
    assert.deepEqual(fetched, [1, 3, 2], 'Downloaded chapter can be reopened offline');

    await page.getByRole('button', {name: '收藏本章'}).first().click();
    await page.getByRole('button', {name: '已收藏本章', exact: true}).waitFor();
    await page.getByRole('link', {name: '收藏', exact: true}).click();
    await page.getByRole('link', {name: '潮聲'}).waitFor();
    await page.getByRole('link', {name: '回港'}).waitFor({state: 'detached'});
    await page.getByRole('link', {name: '匯出模式'}).click();
    await page.getByRole('heading', {name: '書架上還沒有漫畫'}).waitFor();
    assert.equal(await page.getByRole('checkbox').count(), 0);
    await context.setOffline(false);
    await verifyStore(page);
    await verifyManagedNovel(page, reader);
    console.log('Czbooks gestures, lifecycle/menu recovery, cache, offline reader, chapter order, favorites, quota, comic ZIP exclusion and managed titles passed');
  } finally {
    await browser.close();
  }
}

run(false).then(() => run(true)).catch(error => { console.error(error); process.exitCode = 1; });
