// Build first. Exercises the bundled iPad reader, including the desktop iPad UA.
const assert = require('node:assert/strict');
const path = require('node:path');
const {launchSiteBrowser} = require('./site-fixture.cjs');
const origin = 'https://czbooks.net';
const url = origin + '/n/tablet/c1';
const key = 'kg1.novel.czbooks.tablet';
const paragraphs = Array.from({length: 30}, (_, i) =>
  `第 ${i + 1} 段。` + '海風沿著月台吹來，旅人慢慢讀著手中的信，想起遠方的家。'.repeat(12));

async function run() {
  const browser = await launchSiteBrowser();
  try {
    const context = await browser.newContext({viewport: {width: 834, height: 1194}, isMobile: true, hasTouch: true,
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15'});
    const errors = [];
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'platform', {get: () => 'MacIntel'});
      Object.defineProperty(navigator, 'maxTouchPoints', {get: () => 5});
      window.GM = {getValue: async (_key, fallback) => fallback, setValue: async () => {},
        registerMenuCommand: () => {}, openInTab: () => {}};
    });
    await context.addInitScript({path: path.resolve(__dirname, '../dist/komaglide.user.js')});
    await context.route(origin + '/**', route => route.fulfill({contentType: 'text/html', body:
      '<!doctype html><meta charset="utf-8"><div class="chapter-detail"><h1 class="name">《平板試讀》海風來信</h1>' +
      '<div class="content">' + paragraphs.map(p => '<p>' + p + '</p>').join('') + '</div></div>'}));
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url);
    await page.getByRole('button', {name: 'KomaGlide 小說閱讀器'}).click();
    await page.locator('#prose p').first().waitFor();
    assert.equal(await page.locator('html').getAttribute('class'), 'native-scroll');
    assert.equal(await page.locator('#size').inputValue(), '22');

    // iPad mini, iPad Air, iPad Pro, Split View and a narrow floating window.
    for (const [width, height, sidebar] of [[768,1024,false],[1024,768,true],[834,1194,false],
      [1194,834,true],[1024,1366,false],[1366,1024,true],[600,1024,false],[507,768,false],[390,844,false]]) {
      await page.setViewportSize({width, height});
      await page.waitForFunction(expected =>
        Boolean(document.querySelector('aside').getClientRects().length) === expected, sidebar);
      const geometry = await page.evaluate(() => {
        const rect = selector => {
          const {x,y,width,height,right,bottom} = document.querySelector(selector).getBoundingClientRect();
          return {x,y,width,height,right,bottom};
        };
        return {viewport: innerWidth, page: document.documentElement.scrollWidth,
          controls: ['#previous','#next','#settings-open'].map(rect), footer: rect('footer')};
      });
      assert.ok(geometry.page <= width + 1, `No horizontal overflow at ${width}×${height}`);
      for (const control of geometry.controls) {
        assert.ok(control.x >= 0 && control.right <= width + 1 && control.height >= 44);
        assert.ok(control.y >= geometry.footer.y && control.bottom <= height + 1);
      }
      if (!sidebar) {
        await page.locator('#contents-open').tap();
        const panel = await page.locator('#contents').boundingBox();
        assert.equal(panel.width, width >= 600 ? 420 : width);
        await page.locator('#chapter-search').fill('1');
        await page.getByRole('button', {name: '目前章節'}).tap();
        await page.getByRole('button', {name: '關閉目錄'}).tap();
      }
    }

    await page.setViewportSize({width: 834, height: 1194});
    // Finish the resize layout before simulating the reader's next scroll.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
      scrollTo(0, 2400); resolve();
    }))));
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.anchor?.paragraph > 0, key);
    const anchor = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).anchor, key);
    for (const viewport of [{width:1194,height:834},{width:600,height:1024},{width:834,height:1194}]) {
      await page.setViewportSize(viewport);
      await page.waitForFunction(anchor => {
        const p = document.querySelectorAll('#prose p')[anchor.paragraph];
        const range = document.createRange();
        range.setStart(p.firstChild, anchor.offset);
        range.setEnd(p.firstChild, anchor.offset + 1);
        const top = range.getBoundingClientRect().top;
        const edge = document.querySelector('header').getBoundingClientRect().bottom;
        return Math.abs(top - edge) < 50;
      }, anchor);
    }

    await page.setViewportSize({width:1194,height:834});
    const narrow = await page.locator('#prose').evaluate(p => p.clientWidth);
    await page.locator('#sidebar-toggle').tap();
    assert.ok(await page.locator('#prose').evaluate(p => p.clientWidth) > narrow + 100,
      'Collapsing the rail gives continuous text a wider measure');
    await page.locator('#contents-open').tap();
    await page.getByRole('button', {name:'關閉目錄'}).tap();
    await page.locator('#sidebar-toggle').tap();
    await page.setViewportSize({width:834,height:1194});

    await page.locator('#settings-open').tap();
    const session = await context.newCDPSession(page);
    const slider = await page.locator('#size').boundingBox();
    const y = slider.y + slider.height / 2;
    await session.send('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[{x:slider.x+slider.width/3,y}]});
    await session.send('Input.dispatchTouchEvent', {type:'touchMove',touchPoints:[{x:slider.x+slider.width*0.8,y}]});
    await session.send('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
    assert.ok(Number(await page.locator('#size').inputValue()) >= 25, 'The font slider responds to a touch drag');
    await page.locator('#mode').selectOption('paged');
    await page.getByRole('button', {name: '關閉設定'}).tap();
    for (const writing of ['horizontal','vertical']) {
      await page.locator('#settings-open').tap();
      await page.locator('#writing').selectOption(writing);
      await page.getByRole('button', {name: '關閉設定'}).tap();
      assert.ok(await page.locator('#reader').evaluate(reader => {
        const title = reader.querySelector('.chapter-heading').getBoundingClientRect();
        const prose = reader.querySelector('#prose').getBoundingClientRect();
        return title.height < 36 && prose.top - reader.getBoundingClientRect().top < 70;
      }), 'A compact chapter heading leaves space for paged and vertical text');
      const before = Number((await page.locator('#percent').innerText()).split(' / ')[0]);
      const prose = await page.locator('#prose').boundingBox();
      const x = prose.x + prose.width / 2, y = prose.y + prose.height / 2;
      await session.send('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[{x,y}]});
      await session.send('Input.dispatchTouchEvent', {type:'touchMove',touchPoints:[{x:x+(writing === 'vertical' ? 90 : -90),y}]});
      await session.send('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
      assert.equal(Number((await page.locator('#percent').innerText()).split(' / ')[0]), before+1);
      const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
      const fragment = paragraphs[saved.anchor.paragraph].slice(saved.anchor.offset, saved.anchor.offset+12);
      await page.setViewportSize({width:1194,height:834});
      await page.waitForFunction(fragment => {
        const p = document.querySelector('#prose');
        return p.textContent.includes(fragment) && p.scrollWidth <= p.clientWidth+1 && p.scrollHeight <= p.clientHeight+1;
      }, fragment);
      await page.setViewportSize({width:834,height:1194});
    }
    // A spread contains two independently numbered pages. Reading every
    // spread must reproduce the chapter exactly across the page boundary.
    await page.setViewportSize({width:1366,height:1024});
    await page.locator('#settings-open').tap();
    await page.locator('#writing').selectOption('horizontal');
    await page.locator('#size').evaluate(input => { input.value='22'; input.dispatchEvent(new Event('input')); });
    await page.getByRole('button', {name:'關閉設定'}).tap();
    await page.locator('#sidebar-toggle').tap();
    const spread = await page.locator('#prose').evaluate(p => ({
      width:p.clientWidth, column:p.firstElementChild.getClientRects()[0].width,
      scrollWidth:p.scrollWidth, scrollHeight:p.scrollHeight, height:p.clientHeight,
    }));
    assert.ok(spread.width > 1100 && spread.column < spread.width * 0.55,
      'The collapsed wide reader uses two readable pages');
    assert.ok(spread.scrollWidth <= spread.width+1 && spread.scrollHeight <= spread.height+1);
    assert.equal(await page.locator('.reading-leaf').count(), 2);
    const pageNumber = async () => {
      const [range, total] = (await page.locator('#percent').innerText()).split(' / ');
      const [first, last = first] = range.split('–').map(Number);
      return [first, Number(total), last];
    };
    while ((await pageNumber())[0] > 1) await page.locator('#previous').tap();
    assert.deepEqual(await page.locator('.leaf-number').allTextContents(), ['1','2']);
    await page.locator('#next').tap();
    assert.deepEqual(await page.locator('.leaf-number').allTextContents(), ['3','4']);
    await page.keyboard.press('ArrowLeft');
    assert.deepEqual(await page.locator('.leaf-number').allTextContents(), ['1','2']);
    let read = '';
    for (;;) {
      read += (await page.locator('#prose p').allTextContents()).join('');
      const [current, total, last] = await pageNumber();
      assert.ok(last === current + 1 || last === total);
      assert.ok(await page.locator('.leaf-body').evaluateAll(nodes => nodes.every(p =>
        p.scrollWidth <= p.clientWidth+1 && p.scrollHeight <= p.clientHeight+1)));
      if (last === total) break;
      assert.ok(total < 150);
      await page.locator('#next').tap();
    }
    assert.equal(read, paragraphs.join(''), 'Double-page pagination never skips or duplicates text');
    const savedAnchor = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).anchor, key);
    const targetText = paragraphs[savedAnchor.paragraph].slice(savedAnchor.offset, savedAnchor.offset+12);
    await page.locator('#settings-open').tap();
    await page.locator('#page-layout').selectOption('single');
    await page.getByRole('button', {name:'關閉設定'}).tap();
    assert.equal(await page.locator('.reading-leaf').count(), 0, 'Explicit single-page choice overrides automatic spread');
    assert.ok((await page.locator('#prose').innerText()).includes(targetText));
    await page.locator('#settings-open').tap();
    await page.locator('#page-layout').selectOption('double');
    await page.getByRole('button', {name:'關閉設定'}).tap();
    assert.equal(await page.locator('.reading-leaf').count(), 2);
    assert.ok((await page.locator('#prose').innerText()).includes(targetText));
    await page.setViewportSize({width:390,height:844});
    await page.waitForFunction(() => !document.querySelector('.reading-leaf'));
    assert.ok((await page.locator('#prose').innerText()).includes(targetText), 'Phone fallback keeps the reading anchor');
    await page.setViewportSize({width:1366,height:1024});
    await page.waitForFunction(() => document.querySelectorAll('.reading-leaf').length === 2);
    // Enlarging type in auto mode falls back instead of squeezing short lines.
    await page.setViewportSize({width:1194,height:834});
    await page.locator('#settings-open').tap();
    await page.locator('#page-layout').selectOption('auto');
    await page.locator('#size').evaluate(input => { input.value='30'; input.dispatchEvent(new Event('input')); });
    await page.getByRole('button', {name:'關閉設定'}).tap();
    assert.ok(await page.locator('#prose').evaluate(p => p.firstElementChild.getClientRects()[0].width > p.clientWidth*0.9));
    await page.locator('#sidebar-toggle').tap();
    assert.ok(await page.locator('#prose').evaluate(p => p.scrollWidth <= p.clientWidth+1 && p.scrollHeight <= p.clientHeight+1));
    await session.detach();
    const size = await page.locator('#size').inputValue();
    await page.reload();
    await page.locator('#prose p').first().waitFor();
    assert.equal(await page.locator('#size').inputValue(), size, 'Tablet defaults do not replace a saved preference');
    assert.equal(await page.locator('#page-layout').inputValue(), 'auto');
    assert.deepEqual(errors, []);
    console.log('iPad desktop UA, portrait/landscape/Split View, touch controls, rotation anchors, paged gestures and saved settings passed');
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
