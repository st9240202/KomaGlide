// Simulates suspended page timers, not a fully suspended iPad WebKit process.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {mkdtemp, readFile, rm} = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {launchSiteBrowser, readSavedChapter} = require('./site-fixture.cjs');

const origin = 'https://reader.example';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAEElEQVR4nGNQSOiAIwacHADslwxhjmTwNAAAAABJRU5ErkJggg==', 'base64');

(async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'komaglide-background-'));
  let browser;
  try {
    execFileSync(process.execPath, [path.join(__dirname, '../scripts/build.mjs'), directory]);
    const bundle = await readFile(process.argv[2] || path.join(directory, 'komaglide.user.js'), 'utf8');
    browser = await launchSiteBrowser();
    const context = process.env.PLAYWRIGHT_BROWSER === 'webkit' ? browser : await browser.newContext();
    await context.addInitScript(() => {
      window.GM = {getValue: async key => key === 'kg1.reader-view' ? {mode:'single'} : null, setValue: async () => {}};
      window.GM_registerMenuCommand = window.GM_addValueChangeListener = () => {};
      const timer = window.setTimeout;
      window.blockedTimers = 0;
      window.setTimeout = (callback, delay, ...args) => timer(() => {
        if (window.suspendTimers) { window.blockedTimers++; return; }
        callback(...args);
      }, delay);
      window.hideTab = () => {
        window.suspendTimers = true;
        Object.defineProperty(document, 'hidden', {configurable:true, value:true});
        document.dispatchEvent(new Event('visibilitychange'));
      };
      window.showTab = () => {
        window.suspendTimers = false;
        Object.defineProperty(document, 'hidden', {configurable:true, value:false});
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true}));
      };
    });
    const page = await context.newPage();
    const requests = [];
    let releaseFirst, firstStarted;
    let started = new Promise(resolve => { firstStarted = resolve; });
    let gate = new Promise(resolve => { releaseFirst = resolve; });
    await context.route(origin + '/**', async route => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('.png')) {
        requests.push(url.pathname);
        if (url.pathname === '/preload/1.png') {
          firstStarted();
          await gate;
        }
        return route.fulfill({contentType:'image/png', body:png});
      }
      const slots = Array.from({length:5}, (_, i) => '<img data-src="' + url.pathname + '/' + (i + 1) + '.png">').join('');
      return route.fulfill({contentType:'text/html', body:'<!doctype html><h1>Chapter</h1><span data-comic-work="Fixture"></span><div id="comic">' + slots + '</div>'});
    });
    async function visit(route) {
      await page.goto(origin + route);
      await page.addScriptTag({content:bundle});
      await page.getByRole('button', {name:'開始載入', exact:true}).waitFor();
    }
    async function waitForSaved(chapter) {
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        if ((await readSavedChapter(page, 'Fixture', chapter)).pages.length === 5) break;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      assert.deepEqual((await readSavedChapter(page, 'Fixture', chapter)).pages.map(row => row.index), [1,2,3,4,5]);
      assert.equal(requests.filter(url => url.startsWith(chapter + '/')).length, 5, 'each page downloads once');
    }

    await visit('/preload');
    await page.getByRole('button', {name:'開始載入', exact:true}).click();
    await started;
    await page.evaluate(() => window.hideTab());
    releaseFirst();
    await waitForSaved('/preload');
    await page.evaluate(() => window.showTab());
    await page.getByRole('button', {name:'開始載入', exact:true}).waitFor();

    // Lose the initial idle timer, then return: visibility/pageshow must wake
    // it without creating two batches or waiting for the old timer callback.
    await visit('/resume');
    await page.getByRole('button', {name:'直向閱讀器', exact:true}).click();
    await page.locator('dialog img[data-index="1"]').waitFor();
    await page.evaluate(() => window.hideTab());
    await new Promise(resolve => setTimeout(resolve, 1500));
    assert(await page.evaluate(() => window.blockedTimers > 0));
    assert(!requests.includes('/resume/5.png'), 'the idle timer is held before resuming');
    await page.evaluate(() => window.showTab());
    await waitForSaved('/resume');
    console.log('Timer-suspended buffering and foreground recovery passed');
  } finally {
    await browser?.close();
    await rm(directory, {recursive:true, force:true});
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
