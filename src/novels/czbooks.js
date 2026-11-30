function czbooksParagraphs(doc, chapterTitle) {
  const body = doc.querySelector('.chapter-detail .content');
  if (!body) throw new Error('找不到小說正文');
  const clean = body.cloneNode(true);
  clean.querySelectorAll('script,style,iframe,ins,noscript,[hidden],[aria-hidden="true"]').forEach(node => node.remove());
  for (const br of clean.querySelectorAll('br')) br.replaceWith('\n');
  for (const block of clean.querySelectorAll('p,div')) block.after('\n');
  const paragraphs = clean.textContent.split(/\n+/).map(line => line.trim()).filter(Boolean);
  if (chapterTitle && paragraphs[0] === chapterTitle) paragraphs.shift();
  if (/^[（(]本章完[）)]$/.test(paragraphs.at(-1))) paragraphs.pop();
  if (!paragraphs.length) throw new Error('小說正文是空的');
  return paragraphs;
}

function czbooksCatalog(catalog, bookUrl, workId, chapterId) {
  const chapters = new Map();
  for (const link of catalog.querySelectorAll('#chapter-list a[href]')) {
    const url = webUrl(link.getAttribute('href'), bookUrl);
    if (url?.origin !== bookUrl.origin) continue;
    const parts = url.pathname.split('/');
    const id = parts[3];
    const name = link.textContent.trim().replace(/^\d+\.\s*/, '');
    if (parts.length !== 4 || parts[1] !== 'n' || parts[2] !== workId ||
        !/^[a-z0-9]+$/i.test(id) || !name || chapters.has(id)) continue;
    url.hash = '';
    chapters.set(id, {id, title: name, url: url.href});
  }
  if (!chapters.size || (chapterId && !chapters.has(chapterId))) throw new Error('找不到章節目錄');
  const ordered = [...chapters.values()];
  ordered.forEach((chapter, index) => { chapter.order = index + 1; });
  return ordered;
}

novelAdapters.push({
  id: 'czbooks',
  siteName: '小說狂人',
  matchesHost: hostname => hostname === 'czbooks.net',
  bookUrl: (workId, address) => new URL('/n/' + encodeURIComponent(workId), address),
  chapterUrl: (workId, chapterId, address) =>
    new URL('/n/' + encodeURIComponent(workId) + '/' + encodeURIComponent(chapterId), address),
  catalog: czbooksCatalog,
  detect(root, address) {
    const route = /^\/n\/([a-z0-9]+)(?:\/([a-z0-9]+))?\/?$/i.exec(address.pathname);
    if (!route) return null;
    const [, workId, chapterId] = route;
    const title = root.querySelector(chapterId ? '.chapter-detail h1.name' : '.novel-detail h1.title');
    if (!title || (chapterId && !root.querySelector('.chapter-detail .content'))) return null;

    const heading = title.textContent.trim();
    const workTitle = /^《([^》]+)》/.exec(heading)?.[1] || heading.replace(/\s*《目錄》$/, '');
    const chapterTitle = heading.replace(/^《[^》]+》\s*(?:\d+\.\s*)?/, '') || workTitle;
    return {workId, chapterId, title, workTitle, chapterTitle};
  },
  readChapter(doc) {
    const heading = doc.querySelector('.chapter-detail h1.name')?.textContent.trim() || '';
    const chapterTitle = heading.replace(/^《[^》]+》\s*(?:\d+\.\s*)?/, '');
    const workTitle = /^《([^》]+)》/.exec(heading)?.[1];
    return {paragraphs: czbooksParagraphs(doc, chapterTitle), chapterTitle, workTitle};
  },
});
