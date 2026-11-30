const novelAdapters = [];
let disposeSourceNovel;

function novelSiteFor(hostname) {
  return novelAdapters.find(adapter => adapter.matchesHost(hostname));
}

function novelStorageKey(adapter, workId) {
  return PREFIX + 'novel.' + adapter.id + '.' + workId;
}

async function readNovelPage(url, signal) {
  const response = await fetch(url, {signal, mode: 'same-origin'});
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return new DOMParser().parseFromString(await response.text(), 'text/html');
}

function novelLoader(adapter, workId, currentPage, saveCatalog) {
  return async (chapter, signal) => {
    const fromPage = currentPage && currentPage.chapterId === chapter.id;
    if (!fromPage || adapter.paginatedChapters || !navigator.onLine) {
      const cached = await readNovelChapter([adapter.siteName, workId, chapter.id]).catch(() => null);
      signal.throwIfAborted();
      if (cached) return cached;
      if (!fromPage && !navigator.onLine) throw new Error('離線時無法下載本章。');
    }
    const url = fromPage ? currentPage.address : new URL(chapter.url);
    const doc = fromPage ? currentPage.root : await (adapter.readPage || readNovelPage)(url, signal);
    const content = await adapter.readChapter(doc, url, signal, chapter);
    signal.throwIfAborted();
    try {
      const evicted = await putNovelChapter({
        site: adapter.siteName, workId, chapterId: chapter.id,
        workTitle: currentPage?.workTitle || content.workTitle || workId,
        chapterTitle: chapter.catalogTitle || (currentPage ? chapter.title : content.chapterTitle || chapter.id),
        order: chapter.order
      }, content.paragraphs);
      getShelfEvents().announce({kind: 'novel-saved', evicted});
    } catch (error) {
      chapter.cacheFailed = true;
      console.warn('[KomaGlide]', error.message);
      return content.paragraphs;
    }
    void saveCatalog?.();
    void rememberSite();
    return content.paragraphs;
  };
}

async function refreshNovelCatalog(adapter, bookUrl, workId, signal, update, initialChapter) {
  if (!navigator.onLine) return;
  const root = await (adapter.readPage || readNovelPage)(bookUrl, signal);
  const fresh = await adapter.catalog(root, bookUrl, workId, initialChapter, signal);
  signal.throwIfAborted();
  await update(fresh);
}

// The catalog and the reading site can be different origins. Carry only the
// selected book's catalog through the site's own top-level chapter navigation.
async function novelLaunchSlot(adapter, workId, chapterId) {
  const key = novelStorageKey(adapter, workId) + '.launch.' + chapterId;
  if (typeof GM_getTab !== 'function' || typeof GM_saveTab !== 'function') {
    return {read: () => read(key), write: value => write(key, value)};
  }
  const tab = await new Promise(resolve => GM_getTab(resolve));
  return {
    read: () => tab.novelLaunch,
    write(value) {
      if (value) tab.novelLaunch = value;
      else delete tab.novelLaunch;
      return GM_saveTab(tab);
    }
  };
}

async function pendingNovelLaunch(adapter, book, address) {
  const {workId, chapterId} = book;
  const slot = await novelLaunchSlot(adapter, workId, chapterId);
  const pending = await slot.read();
  if (!pending) return;
  if (pending.expires <= Date.now()) {
    await slot.write(null);
    return;
  }
  if (pending.workId !== workId || pending.targetPath !== address.pathname ||
      webUrl(pending.sourceUrl)?.origin !== adapter.bookUrl(workId, address).origin) return;
  if (address.origin === adapter.readingOrigin) await slot.write(null);
  return pending;
}

async function startNovelLaunch(adapter, book, address, chapterId, destination, signal, chapters) {
  const slot = await novelLaunchSlot(adapter, book.workId, chapterId);
  signal.throwIfAborted();
  await slot.write({expires: Date.now() + 120_000, workId: book.workId, workTitle: book.workTitle,
    sourceUrl: address.href, targetPath: destination.pathname,
    chapters: chapters?.map(({id, title}) => [id, title]) || null});
  if (signal.aborted) {
    await slot.write(null);
    signal.throwIfAborted();
  }
  location.assign(destination.href);
}

async function openSourceNovel(adapter, book, root, address, signal, pending) {
  const {workId, chapterId, chapterTitle} = book;
  const workTitle = pending?.workTitle || book.workTitle;
  const bookUrl = adapter.bookUrl(workId, address);
  const moveToReader = adapter.readingOrigin && adapter.readingOrigin !== address.origin;
  if (moveToReader && chapterId) {
    const destination = adapter.readingPageUrl(address);
    if (pending) location.replace(destination.href);
    else await startNovelLaunch(adapter, book, address, chapterId, destination, signal);
    return;
  }
  let fullCatalog;
  if (pending?.chapters) {
    fullCatalog = pending.chapters.map(([id, title], index) => ({
      id, title, order: index + 1, url: adapter.chapterUrl(workId, id, address).href
    }));
  } else if (chapterId) {
    fullCatalog = await readNovelCatalog(workId).catch(() => null);
  } else {
    fullCatalog = await adapter.catalog(root, bookUrl, workId, undefined, signal);
    if (moveToReader) {
      const first = fullCatalog[0];
      await startNovelLaunch(adapter, book, address, first.id,
        adapter.catalogEntryUrl(workId, first, address), signal, fullCatalog);
      return;
    }
  }
  signal.throwIfAborted();
  if (chapterId && !fullCatalog?.some(chapter => chapter.id === chapterId)) fullCatalog = null;
  let savedCatalog = chapterId && !pending?.chapters ? fullCatalog : null;
  const chapters = fullCatalog?.slice() || [{
    id: chapterId, title: chapterTitle, order: book.order, url: adapter.chapterUrl(workId, chapterId, address).href
  }];
  const saveCatalog = async () => {
    const entries = fullCatalog;
    if (entries && entries !== savedCatalog && await saveNovelCatalog(workId, entries).catch(() => false)) {
      savedCatalog = entries;
    }
  };
  void saveCatalog();
  const shelfEntry = bookUrl.origin === address.origin ? bookUrl : address;
  void write(PREFIX + 'novel-shelf-entry', shelfEntry.href).catch(() => {});
  return {
    chapters, workTitle, siteName: adapter.siteName, initialChapter: pending?.chapters ? undefined : chapterId,
    storageKey: novelStorageKey(adapter, workId), cacheFailure: t('novelCacheFailed'),
    loadChapter: novelLoader(adapter, workId, {chapterId, workTitle, root, address}, saveCatalog),
    partialCatalog: !fullCatalog,
    refreshCatalog: chapterId && !pending?.chapters ? (signal, update) => refreshNovelCatalog(adapter, bookUrl, workId, signal, async fresh => {
      fullCatalog = fresh;
      update(fresh);
      await saveCatalog();
    }, chapterId) : undefined,
  };
}

function showNovelReader(source, request, onClose) {
  const shell = new DOMParser().parseFromString(/* INSERT_NOVEL_DOCUMENT */, 'text/html');
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) {
    const original = document.documentElement;
    const scroll = [window.scrollX, window.scrollY];
    const root = document.importNode(shell.documentElement, true);
    root.setAttribute('data-komaglide-started', '');
    original.replaceWith(root);
    function dispose() {
      if (request.signal.aborted) return;
      request.abort();
      root.replaceWith(original);
      window.scrollTo(...scroll);
    }
    try {
      mountNovelReader(document, window, {...source, nativeScroll: true, signal: request.signal,
        close() { dispose(); onClose(); }});
    } catch (error) {
      dispose();
      throw error;
    }
    return dispose;
  }
  const overlay = document.createElement('dialog');
  overlay.setAttribute('aria-label', 'KomaGlide 小說閱讀器');
  overlay.style.cssText = 'position:fixed;inset:0;margin:0;width:100%;height:100%;max-width:none;max-height:none;border:0;padding:0;background:#fbfaf5;overflow:hidden';
  const frame = document.createElement('iframe');
  frame.title = 'KomaGlide 小說閱讀器';
  frame.style.cssText = 'display:block;width:100%;height:100%;border:0';
  overlay.append(frame);
  document.body.append(overlay);
  const restoreViewport = fitReaderViewport();
  function dispose() {
    if (request.signal.aborted) return;
    request.abort();
    overlay.remove();
    void restoreViewport?.();
  }
  function close() {
    if (request.signal.aborted) return;
    dispose();
    onClose();
  }
  overlay.addEventListener('close', close, {once:true});
  try {
    overlay.showModal();
    const readerDocument = frame.contentDocument;
    readerDocument.documentElement.replaceWith(readerDocument.importNode(shell.documentElement, true));
    mountNovelReader(readerDocument, frame.contentWindow, {...source, close, signal:request.signal});
    frame.contentWindow.focus();
  } catch (error) {
    dispose();
    throw error;
  }
  return dispose;
}

function openShelfNovel(chapter, related, close) {
  const [site, workId, initialChapter] = chapter.key;
  const adapter = novelSiteFor(location.hostname);
  if (!adapter || adapter.siteName !== site) throw new Error(t('invalidChapterUrl'));
  const address = new URL(location.href);
  const editedTitles = new Map(related.filter(item => item.chapterTitleEdited)
    .map(item => [item.key[2], item.chapterTitle]));
  const catalogTitles = entries => entries.map(item => ({
    ...item, catalogTitle: item.title, title: editedTitles.get(item.id) || item.title
  }));
  return showNovelReader({
    chapters: related.map(item => ({id: item.key[2], title: item.chapterTitle, order: item.order,
      url: adapter.chapterUrl(workId, item.key[2], address).href})),
    workTitle: chapter.workTitle,
    siteName: site,
    initialChapter,
    storageKey: novelStorageKey(adapter, workId),
    closeLabel: t('backToLibrary'),
    cacheFailure: t('novelCacheFailed'),
    // Cache publisher metadata when an open reader fetches a removed chapter again.
    loadChapter: novelLoader(adapter, workId),
    partialCatalog: true,
    async refreshCatalog(signal, update) {
      const saved = await readNovelCatalog(workId).catch(() => null);
      if (signal.aborted) return;
      if (saved?.length) update(catalogTitles(saved));
      const bookUrl = adapter.bookUrl(workId, address);
      await refreshNovelCatalog(adapter, bookUrl, workId, signal, async fresh => {
        update(catalogTitles(fresh));
        await saveNovelCatalog(workId, fresh);
      });
    },
  }, new AbortController(), close);
}

function runSourceNovel() {
  const address = new URL(location.href);
  const adapter = novelSiteFor(address.hostname);
  const root = document.documentElement;
  const book = adapter?.detect(root, address);
  if (!book) return false;
  const launch = document.createElement('button');
  launch.type = 'button';
  launch.textContent = 'KomaGlide 小說閱讀器';
  launch.style.cssText = 'margin:8px 0 14px;padding:8px 14px;border:1px solid #305c46;border-radius:5px;color:#fff;background:#305c46;font:600 14px system-ui;cursor:pointer';
  book.title.after(launch);
  let active;
  async function open(pending) {
    if (active || !root.isConnected) return;
    const request = new AbortController();
    active = request;
    disposeSourceNovel = () => request.abort();
    launch.disabled = true;
    launch.textContent = '載入章節目錄…';
    try {
      const source = await openSourceNovel(adapter, book, root, address, request.signal, pending);
      if (!source || request.signal.aborted) return;
      disposeSourceNovel = showNovelReader(source, request, () => {
        disposeSourceNovel = undefined;
        active = null;
        launch.disabled = false;
        launch.focus({preventScroll:true});
        if (pending) location.assign(pending.sourceUrl);
      });
    } catch (error) {
      disposeSourceNovel = undefined;
      active = null;
      launch.disabled = false;
      console.warn('[KomaGlide]', error.message);
      launch.textContent = '載入失敗，重試小說閱讀器';
      return;
    }
    launch.textContent = 'KomaGlide 小說閱讀器';
  }
  // Some catalog links redirect, while others first land on a full chapter
  // on the catalog origin. In both cases mount the reader on its storage origin.
  let pending = adapter.readingOrigin && book.chapterId
    ? pendingNovelLaunch(adapter, book, address).catch(() => null) : null;
  launch.onclick = async () => open(await pending);
  if (pending) void pending.then(value => {
    pending = null;
    if (value) void open(value);
  });
  // Browsers may restore the catalog from their back/forward cache after navigation.
  if (adapter.readingOrigin && adapter.readingOrigin !== address.origin) {
    window.addEventListener('pageshow', event => {
      if (!event.persisted) return;
      active = null;
      disposeSourceNovel = undefined;
      launch.disabled = false;
      launch.textContent = 'KomaGlide 小說閱讀器';
    });
  }
  return true;
}
