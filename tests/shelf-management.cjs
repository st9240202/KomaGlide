// Run node scripts/build.mjs, then node tests/shelf-management.cjs with Playwright Core.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium, webkit} = require('playwright-core');

const origin = 'https://shelf.example';
const root = path.resolve(__dirname, '..');

async function run() {
  const useWebKit = process.env.PLAYWRIGHT_BROWSER === 'webkit';
  const context = await (useWebKit ? webkit : chromium).launchPersistentContext('', {
    viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true,
    ...(useWebKit ? {} : {channel: 'chromium', executablePath: process.env.CHROMIUM_PATH}),
  });
  try {
    context.setDefaultTimeout(10000);
    await context.route(origin + '/**', route => {
      const {pathname} = new URL(route.request().url());
      if (['/store.js', '/i18n.js'].includes(pathname)) return route.fulfill({
        path: path.join(root, 'library', pathname), contentType: 'application/javascript',
      });
      if (pathname === '/') return route.fulfill({contentType: 'text/html', body: '<!doctype html><title>書庫測試</title>'});
      return route.abort();
    });
    await context.addInitScript(() => {
      window.GM_getValue = (_key, fallback) => fallback;
      window.GM_setValue = () => {};
      window.GM_registerMenuCommand = () => {};
    });
    await context.addInitScript({path: path.join(root, 'dist/komaglide.user.js')});
    const page = await context.newPage();
    await page.goto(origin);
    await page.evaluate(async () => {
      const {putPage, putNovelChapter, saveNovelCatalog, setFavorite} = await import('/store.js');
      const comic = {site: location.origin, workId: 'book', chapterId: 'c1', index: 1, workTitle: '漫畫', chapterTitle: '開場'};
      const image = await new Promise(resolve => document.createElement('canvas').toBlob(resolve));
      await putPage(comic, image);
      await putPage({...comic, site: 'other', workTitle: '另一部作品'}, new Blob(['other']));
      const novel = {site: '小說狂人', workId: 'book', workTitle: '小說'};
      const catalog = [{id: 'n1', title: '春'}, {id: 'n2', title: '夏'}];
      for (const {id, title} of catalog) await putNovelChapter({...novel, chapterId: id, chapterTitle: title}, [title]);
      await saveNovelCatalog('book', catalog);
      for (const site of [location.origin, 'other', '小說狂人']) await setFavorite([site, 'book'], true);
      await setFavorite(['小說狂人', 'book', 'n1'], true);
    });

    const peer = await context.newPage();
    // The userscript replaces the host document before its load event.
    await peer.goto(origin + '/#komaglide/export', {waitUntil: 'commit'});
    await peer.locator('.work').filter({has: peer.getByRole('heading', {name: '漫畫', exact: true})})
      .getByRole('checkbox').check();
    await peer.locator('#export-prepare').click();
    await peer.locator('#export-download').waitFor();

    await page.goto(origin + '/?library#komaglide/shelf', {waitUntil: 'commit'});
    await page.locator('#manage-tab').click();
    await page.locator('#manage-tools').waitFor();
    assert.equal(new URL(page.url()).hash, '#komaglide/manage');
    const remove = page.locator('#manage-remove');
    assert.equal(await remove.isDisabled(), true);
    const work = name => page.locator('.work').filter({has: page.getByRole('heading', {name, exact: true})});
    const row = (workName, chapterName) => work(workName).locator('.chapter-row').filter({hasText: chapterName});
    const confirm = page.locator('#manage-confirm');
    async function rename(container, name) {
      await container.locator('.rename-item').click();
      await page.locator('#manage-title').fill(name);
      await confirm.click();
      await page.locator('dialog[open]').waitFor({state: 'hidden'});
    }
    await rename(work('漫畫').locator('.work-head'), '我的漫畫');
    await peer.locator('#export-download').waitFor({state: 'hidden'});
    await rename(row('我的漫畫', '開場'), '序幕');
    await rename(row('小說', '春'), '春日');

    // Simulate more caching by the source site, then cold-open the management route.
    await page.evaluate(async () => {
      const {putPage, putNovelChapter, readerBlob} = await import('/store.js');
      const comic = {site: location.origin, workId: 'book', workTitle: '漫畫', index: 1};
      const image = await readerBlob([location.origin, 'book', 'c1'], 1);
      await putPage({...comic, chapterId: 'c1', chapterTitle: '開場', index: 2}, image);
      await putPage({...comic, chapterId: 'c2', chapterTitle: '續篇'}, new Blob(['1']));
      await putNovelChapter({site: '小說狂人', workId: 'book', chapterId: 'n1', chapterTitle: '春', workTitle: '小說'}, ['新版春']);
    });
    await page.reload({waitUntil: 'commit'});
    await row('我的漫畫', '續篇').waitFor();
    await row('我的漫畫', '序幕').waitFor();
    await row('小說', '春日').waitFor();
    await row('另一部作品', '開場').waitFor();
    await peer.locator('#star-tab').click();
    const savedLink = peer.getByRole('link', {name: '序幕', exact: true});
    const reader = await context.newPage();
    await reader.goto(await savedLink.evaluate(link => link.href), {waitUntil: 'commit'});
    await reader.locator('#pages img[data-index="1"]').evaluate(img => img.decode());
    await reader.getByRole('button', {name: '頁面導覽', exact: true}).waitFor();
    await context.setOffline(true);

    await page.locator('#manage-select-all').click();
    assert.equal(await page.locator('.manage-check input:checked').count(), 5);
    await page.locator('#manage-select-all').click();
    await work('我的漫畫').locator('.work-check input').check();
    await row('小說', '春日').locator('.manage-check input').check();
    assert.equal(await work('小說').locator('.work-check input').evaluate(input => input.indeterminate), true);
    await remove.click();
    const listed = await page.locator('#manage-items').innerText();
    for (const name of ['序幕', '續篇', '春日']) assert(listed.includes(name));
    assert.doesNotMatch(listed, /另一部作品|夏/);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.manage-check input:checked').count(), 3);
    await remove.click();
    await confirm.click();
    await work('我的漫畫').waitFor({state: 'detached'});
    await savedLink.waitFor({state: 'detached'});
    await reader.getByRole('heading', {name: '無法開啟這一話', exact: true}).waitFor();
    assert.equal(await reader.locator('#pages > *, #reader-tools button, #reader-end a').count(), 0);
    await context.setOffline(false);
    await page.reload({waitUntil: 'commit'});
    await row('小說', '夏').waitFor();
    assert.equal(await page.locator('.manage-check input').count(), 2);

    const state = await page.evaluate(async () => {
      const {shelf, readNovelCatalog, readNovelChapter, removeShelfChapters} = await import('/store.js');
      const deleted = [location.origin, 'book', 'c1'];
      const novel = ['小說狂人', 'book', 'n2'];
      const partial = await shelf();
      const catalog = await readNovelCatalog('book');
      const body = await readNovelChapter(novel);
      const retried = await removeShelfChapters([deleted]);
      const last = await removeShelfChapters([novel, novel]);
      const after = await shelf();
      const db = await new Promise((resolve, reject) => {
        const open = indexedDB.open('komaglide-library-v1');
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        const pages = await new Promise((resolve, reject) => {
          const keys = db.transaction('pages').objectStore('pages').getAllKeys();
          keys.onsuccess = () => resolve(keys.result);
          keys.onerror = () => reject(keys.error);
        });
        return {partialFavorites: partial.favorites, partialBytes: partial.state.used,
          catalog, body, retried, last, pages, remainingBytes: after.state.used,
          remainingFavorites: after.favorites, hasCatalog: !!await readNovelCatalog('book')};
      } finally { db.close(); }
    });
    assert.deepEqual(state.partialFavorites, [['other', 'book'], ['小說狂人', 'book']]);
    assert.deepEqual(state.body, ['夏']);
    assert.equal(state.catalog.length, 2);
    assert.equal(state.partialBytes, 5 + Buffer.byteLength(JSON.stringify(state.body)) + Buffer.byteLength(JSON.stringify(state.catalog)));
    assert.equal(state.retried, 0);
    assert.equal(state.last, 1);
    assert.deepEqual(state.pages, [['other', 'book', 'c1', 1]]);
    assert.equal(state.remainingBytes, 5);
    assert.deepEqual(state.remainingFavorites, [['other', 'book']]);
    assert.equal(state.hasCatalog, false);
    console.log('Shelf management passed: persistent titles, cross-tab ZIP refresh, selection, safe removal and storage accounting');
  } finally { await context.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
