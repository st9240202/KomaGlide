const lalaBookPath = /^\/book\/(\d+)\/?$/;
const lalaChapterPath = /^\/book\/chapter\/(\d+)\/?$/;
const lalaBody = '.novelread .chapterContent .novelcontent';

function lalaChapterInfo(root, address) {
  const title = root.querySelector('.novelread > h2');
  const book = webUrl(root.querySelector('.novelread .footer .startp a[href]')?.getAttribute('href'), address);
  const workId = book?.origin === address.origin && lalaBookPath.exec(book.pathname)?.[1];
  const workName = title?.querySelector('em');
  if (!workId || !workName) return null;
  const heading = workName.textContent.trim();
  const workTitle = heading.replace(/^《(.*)》$/, '$1');
  const chapterTitle = title.textContent.trim().slice(heading.length).trim();
  if (!workTitle || !chapterTitle) return null;
  return {workId, title, workTitle, chapterTitle};
}

function lalaParagraphs(root) {
  const body = root.querySelector(lalaBody);
  if (!body) return [];
  // This site displays some characters via CSS-generated content on empty <i> tags.
  const characters = new Map();
  for (const style of root.querySelectorAll('style')) {
    for (const [, name, hex] of style.textContent.matchAll(/\.(icon-\d+)::?before\s*\{\s*content\s*:\s*"\\([0-9a-f]{1,6})"\s*;/gi)) {
      const codePoint = Number.parseInt(hex, 16);
      if (codePoint > 0 && codePoint <= 0x10ffff) characters.set(name, String.fromCodePoint(codePoint));
    }
  }
  return [...body.querySelectorAll(':scope > p')].flatMap(paragraph => {
    const clean = paragraph.cloneNode(true);
    clean.querySelectorAll('script,style,noscript,iframe,ins,[hidden],[aria-hidden="true"]').forEach(node => node.remove());
    for (const node of clean.querySelectorAll('i[class^="icon-"]:empty')) {
      const character = characters.get(node.className);
      if (!character) throw new Error('無法讀取章節字元');
      node.replaceWith(character);
    }
    clean.querySelectorAll('br').forEach(node => node.replaceWith('\n'));
    return clean.textContent.split('\n').map(line => line.trim()).filter(Boolean);
  });
}

novelAdapters.push({
  id: '412lala',
  siteName: '鳳梨原創故事',
  matchesHost: hostname => hostname === '412lala.com',
  bookUrl: (workId, address) => new URL('/book/' + workId, address),
  chapterUrl: (_workId, chapterId, address) => new URL('/book/chapter/' + chapterId, address),
  detect(root, address) {
    const chapterId = lalaChapterPath.exec(address.pathname)?.[1];
    if (chapterId) {
      const info = lalaChapterInfo(root, address);
      if (info && root.querySelector(lalaBody + ' > p')) return {...info, chapterId};
      return null;
    }
    const workId = lalaBookPath.exec(address.pathname)?.[1];
    const title = root.querySelector('.bookinfocont h2.title');
    const workTitle = title?.querySelector('.name')?.textContent.trim();
    if (!workId || !workTitle || !root.querySelector('#chapterlist a[href]')) return null;
    const launchContainer = title.parentElement.querySelector('.funbtn');
    return {workId, title, workTitle, launchContainer};
  },
  catalog(root, address, _workId, chapterId) {
    const chapters = new Map();
    for (const link of root.querySelectorAll('#chapterlist li > a[href]')) {
      const url = webUrl(link.getAttribute('href'), address);
      const id = url?.origin === address.origin && lalaChapterPath.exec(url.pathname)?.[1];
      const title = link.querySelector('h3 em')?.textContent.trim();
      const order = Number(link.querySelector('h3 i')?.textContent.trim());
      if (!id || !title || !Number.isSafeInteger(order) || order < 1 || chapters.has(id)) continue;
      url.search = url.hash = '';
      chapters.set(id, {id, title, order, url: url.href});
    }
    if (!chapters.size || (chapterId && !chapters.has(chapterId))) throw new Error('找不到章節目錄');
    return [...chapters.values()].sort((a, b) => a.order - b.order);
  },
  readChapter(root, address) {
    const info = lalaChapterInfo(root, address);
    if (!info) throw new Error('找不到小說章節');
    const paragraphs = lalaParagraphs(root);
    if (!paragraphs.length) throw new Error('找不到可讀的小說正文');
    return {workTitle: info.workTitle, chapterTitle: info.chapterTitle, paragraphs};
  },
});
