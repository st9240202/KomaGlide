const novel543CatalogOrigin = 'https://www.novel543.com';
const novel543ReadingOrigin = 'https://look.twword.com';
const novel543ChapterPath = /^\/(\d+)\/(\d+_(\d+))(?:_([1-9]\d*))?\.html$/;
const novel543PageSuffix = /\s*[（(](\d+)\s*\/\s*(\d+)[）)]\s*$/;

function novel543ChapterUrl(workId, chapterId) {
  return new URL('/' + workId + '/' + chapterId + '.html', novel543ReadingOrigin);
}

function novel543WorkTitle(doc, workId) {
  const breadcrumb = doc.querySelector('.breadcrumb a[href="/' + workId + '/"]')?.textContent.trim();
  const description = doc.querySelector('meta[name="description"]')?.content || '';
  return breadcrumb || /^(.+?)[,，]\1小說閱讀/.exec(description)?.[1] || description.split(',')[0].trim() || workId;
}

async function readNovel543Page(url, signal) {
  const catalog = url.origin === novel543CatalogOrigin && /^\/\d+\/dir$/.test(url.pathname);
  const chapter = url.origin === novel543ReadingOrigin && novel543ChapterPath.test(url.pathname);
  if (!catalog && !chapter) throw new Error('無效的稷下書院網址');
  if (url.origin === location.origin) return readNovelPage(url, signal);
  if (!catalog || location.origin !== novel543ReadingOrigin) throw new Error('請從稷下書院章節頁開啟');

  // The reader and its public directory are served on different origins.
  signal.throwIfAborted();
  let request;
  const abort = () => request?.abort();
  const html = await new Promise((resolve, reject) => {
    const fail = () => reject(new Error('無法讀取稷下書院目錄'));
    request = GM_xmlhttpRequest({method: 'GET', url: url.href, timeout: 20000, redirect: 'error',
      onload(response) {
        if (response.status !== 200 || (response.finalUrl && response.finalUrl !== url.href)) return fail();
        resolve(response.responseText);
      },
      onerror: fail, ontimeout: fail, onabort: fail
    });
    signal.addEventListener('abort', abort, {once: true});
  }).finally(() => signal.removeEventListener('abort', abort));
  signal.throwIfAborted();
  return new DOMParser().parseFromString(html, 'text/html');
}

async function novel543Catalog(doc, bookUrl, workId, chapterId, signal) {
  // The book overview links to the full directory and only shows recent chapters.
  if (!doc.querySelector('.chaplist ul.all') && doc.querySelector('.info a[href$="/dir"]')) {
    doc = await readNovel543Page(bookUrl, signal);
  }
  const entries = new Map();
  for (const link of doc.querySelectorAll('.chaplist ul.all a[href]')) {
    const url = webUrl(link.getAttribute('href'), bookUrl);
    const route = url?.origin === bookUrl.origin && novel543ChapterPath.exec(url.pathname);
    const title = link.textContent.trim();
    if (!route || route[1] !== workId || route[4] || !title || entries.has(route[2])) continue;
    entries.set(route[2], {id: route[2], title, url: novel543ChapterUrl(workId, route[2]).href,
      order: Number(route[3])});
  }
  if (!entries.size || (chapterId && !entries.has(chapterId))) throw new Error('找不到章節目錄');
  // The directory can display in descending order. Its URLs retain publication order.
  const chapters = [...entries.values()].sort((a, b) => a.order - b.order);
  chapters.forEach((entry, index) => { entry.order = index + 1; });
  return chapters;
}

async function readNovel543Chapter(initialDoc, address, signal, chapter) {
  const route = novel543ChapterPath.exec(address.pathname);
  if (!route || address.origin !== novel543ReadingOrigin || route[2] !== chapter.id) throw new Error('無效的章節網址');
  const [, workId, chapterId] = route;
  const initialPage = Number(route[4] || 1);
  let url = novel543ChapterUrl(workId, chapterId);
  let total, chapterTitle, workTitle;
  const paragraphs = [];
  for (let page = 1; ; page++) {
    signal.throwIfAborted();
    const doc = page === initialPage ? initialDoc : await readNovel543Page(url, signal);
    const heading = doc.querySelector('.chapter-content h1')?.textContent.trim();
    if (!heading) throw new Error('找不到章節標題');
    const suffix = novel543PageSuffix.exec(heading);
    if (suffix && (Number(suffix[1]) !== page || Number(suffix[2]) < page ||
        (total && total !== Number(suffix[2])))) throw new Error('章節分頁不符');
    if (suffix) total = Number(suffix[2]);
    if (page === 1) {
      chapterTitle = heading.replace(novel543PageSuffix, '');
      workTitle = novel543WorkTitle(doc, workId);
    }
    const lines = [...doc.querySelectorAll('.chapter-content .content > p')].map(p => p.textContent.trim()).filter(Boolean);
    if (!lines.length) throw new Error('小說正文是空的');
    paragraphs.push(...lines);
    // The site labels both the next part and the next chapter 「下一章」.
    const nextPage = [...doc.querySelectorAll('.foot-nav a[href]')].map(a => webUrl(a.getAttribute('href'), url))
      .find(link => {
        const next = link?.origin === novel543ReadingOrigin && novel543ChapterPath.exec(link.pathname);
        return next && next[1] === workId && next[2] === chapterId && Number(next[4]) === page + 1;
      });
    if (!nextPage) {
      if (page < initialPage || page < total) throw new Error('找不到章節續頁');
      break;
    }
    url = nextPage;
  }
  return {paragraphs, workTitle, chapterTitle};
}

novelAdapters.push({
  id: 'novel543', siteName: '稷下書院', readingOrigin: novel543ReadingOrigin, paginatedChapters: true,
  matchesHost: host => host === 'www.novel543.com' || host === 'look.twword.com',
  bookUrl: workId => new URL('/' + workId + '/dir', novel543CatalogOrigin),
  chapterUrl: novel543ChapterUrl,
  readingPageUrl: address => new URL(address.pathname, novel543ReadingOrigin),
  catalogEntryUrl: (workId, chapter) => new URL('/' + workId + '/' + chapter.id + '.html', novel543CatalogOrigin),
  catalog: novel543Catalog, readPage: readNovel543Page, readChapter: readNovel543Chapter,
  detect(root, address) {
    const book = /^\/(\d+)(?:\/dir)?\/?$/.exec(address.pathname);
    if (address.origin === novel543CatalogOrigin && book) {
      const title = root.querySelector('.info h1.title');
      if (!title) return null;
      const workTitle = title.textContent.trim().replace(/\s+章[節节]列表$/, '');
      return {workId: book[1], title, workTitle};
    }
    const route = novel543ChapterPath.exec(address.pathname);
    const title = root.querySelector('.chapter-content h1');
    if (![novel543ReadingOrigin, novel543CatalogOrigin].includes(address.origin) || !route || !title ||
        !root.querySelector('.chapter-content .content > p')) return null;
    return {workId: route[1], chapterId: route[2], order: Number(route[3]), title, workTitle: novel543WorkTitle(root, route[1]),
      chapterTitle: title.textContent.trim().replace(novel543PageSuffix, '')};
  }
});
