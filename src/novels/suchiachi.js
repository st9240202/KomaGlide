const suchiachiBooks = new WeakMap();
const suchiachiRequests = new WeakMap();

function suchiachiUrl(workId, address) {
  return new URL('/blog-entry-' + workId + '.html', address);
}

function suchiachiEntry(root, workId) {
  const desktop = root.querySelector('#e' + workId);
  const entry = desktop || root.querySelector('#entry');
  const title = entry?.querySelector(desktop ? '.entry_header' : '.entry_title h2');
  const bodies = entry?.querySelectorAll(desktop ? '.entry_body' : '.entry_body, #more' + workId);
  if (title && bodies.length) return {title, bodies};
}

function suchiachiBook(root, workId) {
  const parsed = suchiachiBooks.get(root);
  if (parsed) return parsed;
  const entry = suchiachiEntry(root, workId);
  if (!entry) throw new Error('找不到小說文章');
  const workTitle = entry.title.textContent.trim();
  const text = [];
  function visit(node) {
    if (node.nodeType === 3) { text.push(node.nodeValue); return; }
    if (node.nodeType !== 1) return;
    if (node.tagName === 'BR') { text.push('\n'); return; }
    if (node.matches('script,style,noscript,iframe,ins,[hidden],[aria-hidden="true"],#_clapfc2com,a[href*="clap.fc2.com/"]')) return;
    const block = node.matches('div,p,section,h2,h3,h4,li');
    if (block) text.push('\n');
    for (const child of node.childNodes) visit(child);
    if (block) text.push('\n');
  }
  for (const body of entry.bodies) visit(body);
  const sections = new Map();
  let current = {id: 'intro', title: '前言', paragraphs: []};
  const heading = /^(第\s*[0-9０-９零〇一二三四五六七八九十百千兩]+\s*[章回節]|番外(?:[篇編]?\s*[0-9０-９一二三四五六七八九十]+)?)(?=$|[\s：:（(·、])/u;
  for (const raw of text.join('').split(/\n+/)) {
    const line = raw.trim();
    if (!line) continue;
    const match = heading.exec(line);
    if (match) {
      const base = match[1].normalize('NFKC').replace(/\s+/g, '');
      let id = base;
      for (let n = 2; sections.has(id); n++) id = base + '-' + n;
      current = {id, title: line, paragraphs: []};
    }
    if (!sections.has(current.id)) sections.set(current.id, current);
    if (!match) current.paragraphs.push(line);
  }
  if (!sections.size) throw new Error('小說正文是空的');
  if (sections.size === 1 && sections.has('intro')) current.title = workTitle;
  const book = {workTitle, sections};
  suchiachiBooks.set(root, book);
  return book;
}

novelAdapters.push({
  id: 'suchiachi',
  siteName: '耽美私藏書庫',
  matchesHost: hostname => hostname === 'suchiachi.blog.fc2.com',
  singlePageBook: true,
  bookUrl: suchiachiUrl,
  chapterUrl: (workId, _chapterId, address) => suchiachiUrl(workId, address),
  detect(root, address) {
    const workId = /^\/blog-entry-(\d+)\.html$/.exec(address.pathname)?.[1];
    if (!workId) return null;
    const entry = suchiachiEntry(root, workId);
    return entry && {workId, title: entry.title, workTitle: entry.title.textContent.trim()};
  },
  catalog(root, bookUrl, workId) {
    const sections = [...suchiachiBook(root, workId).sections.values()];
    const first = Number(/^第(\d+)章$/.exec(sections[0].id)?.[1]);
    const start = sections.every(({id}, i) => id === '第' + (first + i) + '章') ? first : 1;
    return sections.map(({id, title}, i) => ({id, title, order: start + i, url: bookUrl.href}));
  },
  // The shelf can request the catalog and several chapters from the same article.
  readPage(url, signal) {
    const cached = suchiachiRequests.get(signal);
    if (cached?.url === url.href) return cached.request;
    const request = readNovelPage(url, signal).catch(error => {
      suchiachiRequests.delete(signal);
      throw error;
    });
    suchiachiRequests.set(signal, {url: url.href, request});
    return request;
  },
  readChapter(root, url, _signal, chapter) {
    const workId = /^\/blog-entry-(\d+)\.html$/.exec(url.pathname)[1];
    const {workTitle, sections} = suchiachiBook(root, workId);
    const section = sections.get(chapter.id);
    if (!section) throw new Error('找不到小說章節');
    return {workTitle, chapterTitle: section.title, paragraphs: section.paragraphs};
  },
});
