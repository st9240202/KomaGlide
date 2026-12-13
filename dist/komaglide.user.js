// ==UserScript==
// @name         KomaGlide
// @namespace    https://komaglide.local/
// @version      0.7.57
// @updateURL    https://raw.githubusercontent.com/st9240202/KomaGlide/main/dist/komaglide.user.js
// @downloadURL  https://raw.githubusercontent.com/st9240202/KomaGlide/main/dist/komaglide.user.js
// @description  閱讀漫畫與小說、保存漫畫圖片，並從腳本選單開啟本站書庫。
// @description:en Read and save comic pages, and open your site library from the script menu.
// @description:ja 漫画ページを読みながら画像を保存し、スクリプトメニューからサイトの本棚を開けます。
// @description:zh-CN 在漫画页面阅读、保存图片，并从脚本菜单打开本站书库。
// @match        http://*/*
// @match        https://*/*
// @noframes
// @run-at       document-start
// @grant        GM.getValue
// @grant        GM_getValue
// @grant        GM.setValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_getTab
// @grant        GM_saveTab
// @grant        GM_openInTab
// @grant        GM.openInTab
// @grant        GM_registerMenuCommand
// @grant        GM.registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        GM.unregisterMenuCommand
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      imgs.xkcd.com
// @connect      img7.8comic.com
// @connect      img9.8comic.com
// @connect      hath.network
// @connect      hamreus.com
// @connect      manhuapi.dwdghg.com
// @connect      nhentai.net
// @connect      www.novel543.com
// ==/UserScript==

// 開發用範本。安裝到腳本管理器時請選 dist/komaglide.user.js。
(() => {
  'use strict';

  if (window.top !== window.self) return;

  // DOM markers can outlive Stay's JavaScript context. Ask the running
  // instance to acknowledge before deciding this is a duplicate injection.
  const probeEvent = 'komaglide:probe';
  if (!document.dispatchEvent(new Event(probeEvent, {cancelable: true}))) return;

  const PREFIX = 'kg1.';
  const SHELF_HASH = '#komaglide/';
  const IMAGE_LIMIT = 32 * 1024 * 1024;
  const MIME = /^image\/(?:jpeg|png|apng|webp|gif|avif|bmp|x-icon)$/i;
  const manager = typeof GM === 'undefined' ? {} : GM;
  const read = async key => typeof manager.getValue === 'function'
    ? manager.getValue(key, null) : GM_getValue(key, null);
  const write = async (key, value) => typeof manager.setValue === 'function'
    ? manager.setValue(key, value) : GM_setValue(key, value);

  const menuCommands = new Map();
  let menuRefresh = Promise.resolve();
  function registerMenu(label, action) {
    const command = {label, action};
    menuCommands.set(label, command);
    command.id = typeof manager.registerMenuCommand === 'function'
      ? manager.registerMenuCommand(label, action) : GM_registerMenuCommand(label, action);
  }
  function refreshMenus() {
    menuRefresh = menuRefresh.catch(() => {}).then(async () => {
      for (const command of menuCommands.values()) {
        const id = await command.id;
        if (id != null) {
          try {
            if (typeof manager.unregisterMenuCommand === 'function') await manager.unregisterMenuCommand(id);
            else if (typeof GM_unregisterMenuCommand === 'function') await GM_unregisterMenuCommand(id);
          } catch { /* Stay may already have discarded this registration. */ }
        }
        command.id = typeof manager.registerMenuCommand === 'function'
          ? manager.registerMenuCommand(command.label, command.action)
          : GM_registerMenuCommand(command.label, command.action);
      }
    });
    void menuRefresh.catch(() => {});
  }

  function webUrl(value, base = document.baseURI) {
    if (!value) return null;
    try {
      const url = new URL(value, base);
      return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url : null;
    } catch {
      return null;
    }
  }

  const localeNames = { 'zh-Hant': '繁體中文', en: 'English', ja: '日本語', 'zh-Hans': '简体中文' };
let locale = 'zh-Hant';

function setLocale(value) {
  locale = typeof value === 'string' && Object.hasOwn(localeNames, value) ? value : 'zh-Hant';
}

const translations = {
  // Traditional Chinese is the default. Columns follow the order in localeNames.
  language: ['語言', 'Language', '言語', '语言'],
  languageSaveFailed: ['無法儲存語言設定，請再試一次。', 'Could not save the language preference. Try again.', '言語設定を保存できませんでした。もう一度お試しください。', '无法保存语言设置，请重试。'],
  library: ['書庫', 'Library', '本棚', '书库'],
  siteLibrary: ['本站書庫', 'Site Library', 'このサイトの本棚', '本站书库'],
  offlineLibrary: ['離線書庫', 'Offline Library', 'オフライン本棚', '离线书库'],
  siteLibraryHome: ['KomaGlide 本站書庫首頁', 'KomaGlide Site Library home', 'KomaGlide このサイトの本棚のトップ', 'KomaGlide 本站书库首页'],
  offlineLibraryHome: ['KomaGlide 離線書庫首頁', 'KomaGlide Offline Library home', 'KomaGlide オフライン本棚のトップ', 'KomaGlide 离线书库首页'],
  preparingLibrary: ['準備離線書庫中', 'Preparing Offline Library', 'オフライン本棚を準備中', '正在准备离线书库'],
  offlineReady: ['可離線開啟', 'Available offline', 'オフラインで利用可能', '可离线打开'],
  offlineReading: ['離線閱讀中', 'Reading offline', 'オフラインで閲覧中', '正在离线阅读'],
  offlineUnavailable: ['離線介面尚未就緒', 'Offline interface is not ready', 'オフライン画面の準備ができていません', '离线界面尚未就绪'],
  appearance: ['外觀', 'Appearance', '外観', '外观'],
  systemTheme: ['跟隨系統', 'System', 'システムに合わせる', '跟随系统'],
  lightTheme: ['淺色', 'Light', 'ライト', '浅色'],
  darkTheme: ['深色', 'Dark', 'ダーク', '深色'],
  storageSettings: ['容量設定', 'Storage Settings', '容量設定', '容量设置'],
  libraryFilters: ['書庫篩選', 'Library filters', '本棚の絞り込み', '书库筛选'],
  allWorks: ['全部作品', 'All Works', 'すべての作品', '全部作品'],
  favorites: ['收藏', 'Favorites', 'お気に入り', '收藏'],
  manageLibrary: ['管理', 'Manage', '管理', '管理'],
  renameItem: ['重新命名', 'Rename', '名前を変更', '重命名'],
  renameWork: ['重新命名作品', 'Rename work', '作品名を変更', '重命名作品'],
  renameChapter: ['重新命名章節', 'Rename chapter', '章の名前を変更', '重命名章节'],
  itemTitle: ['名稱', 'Name', '名前', '名称'],
  emptyTitle: ['請輸入名稱。', 'Enter a name.', '名前を入力してください。', '请输入名称。'],
  saveName: ['儲存名稱', 'Save name', '名前を保存', '保存名称'],
  nameSaved: ['已儲存新名稱。', 'Name saved.', '名前を保存しました。', '已保存新名称。'],
  selectWork: ['選取《{name}》的所有章節', 'Select all chapters of {name}', '「{name}」のすべての章を選択', '选择《{name}》的所有章节'],
  manageSelected: ['已選 {count} 個章節', 'Chapters selected: {count}', '{count} 章を選択中', '已选 {count} 个章节'],
  removeSelected: ['移除所選', 'Remove selected', '選択した章を削除', '移除所选'],
  removeHeading: ['移除所選的 {count} 個章節？', 'Remove selected chapters ({count})?', '選択した {count} 章を削除しますか？', '移除所选的 {count} 个章节？'],
  removeHint: ['選取章節的離線內容與收藏將從本機移除。這項操作無法復原。', 'This permanently removes the selected chapters and their favorites from this library.', '選択した章のオフラインデータとお気に入りをこの本棚から削除します。元に戻すことはできません。', '所选章节的离线内容与收藏将从本机移除。此操作无法撤销。'],
  confirmRemove: ['確認移除', 'Remove', '削除する', '确认移除'],
  chaptersRemoved: ['已移除 {count} 個章節。', 'Chapters removed: {count}.', '{count} 章を削除しました。', '已移除 {count} 个章节。'],
  cancelAction: ['取消', 'Cancel', 'キャンセル', '取消'],
  exportMode: ['匯出模式', 'Export Mode', 'エクスポート', '导出模式'],
  exportSelectAll: ['全選', 'Select All', 'すべて選択', '全选'],
  exportClear: ['清除選取', 'Clear Selection', '選択を解除', '清除选择'],
  exportPrepare: ['準備 ZIP', 'Prepare ZIP', 'ZIP を作成', '准备 ZIP'],
  exportDownload: ['下載 ZIP', 'Download ZIP', 'ZIP をダウンロード', '下载 ZIP'],
  exportSelected: ['已選 {count} 話，共 {pages} 頁', 'Selected chapters: {count} · Saved pages: {pages}', '{count} 話を選択・保存済み {pages} ページ', '已选 {count} 话，共 {pages} 页'],
  exportSavedOnly: ['ZIP 包含已儲存的漫畫頁。', 'The ZIP contains saved comic pages.', 'ZIP には保存済みの漫画ページが含まれます。', 'ZIP 包含已保存的漫画页。'],
  exportReading: ['正在讀取已儲存的頁面…', 'Reading saved pages…', '保存済みのページを読み込み中…', '正在读取已保存的页面…'],
  exportPackaging: ['正在打包 {done}／{total} 頁…', 'Packing pages {done}/{total}…', 'ZIP を作成中（{done}/{total} ページ）…', '正在打包 {done}／{total} 页…'],
  exportReady: ['ZIP 已準備好。', 'The ZIP is ready.', 'ZIP をダウンロードできます。', 'ZIP 已准备好。'],
  exportFailed: ['無法準備 ZIP，請重試。', 'Could not prepare the ZIP. Try again.', 'ZIP を作成できませんでした。もう一度お試しください。', '无法准备 ZIP，请重试。'],
  exportTooLarge: ['選取的漫畫超出單一 ZIP 的容量或檔案數上限，請減少勾選後分批下載。', 'The selection exceeds the size or file count limit for one ZIP. Select fewer chapters and download in batches.', '選択した漫画が ZIP 1 個の容量またはファイル数の上限を超えています。選択する話を減らして、分けてダウンロードしてください。', '所选漫画超出单个 ZIP 的容量或文件数上限，请减少勾选后分批下载。'],
  exportChapterMissing: ['部分選取的章節已無法讀取，請確認選取後重試。', 'Some selected chapters are no longer available. Check your selection and try again.', '選択した話の一部を読み込めません。選択内容を確認してもう一度お試しください。', '部分所选章节已无法读取，请确认选择后重试。'],
  exportChapterChanged: ['所選章節的頁面已更新，請重新準備 ZIP。', 'The selected pages changed. Prepare the ZIP again.', '選択した話のページが更新されました。ZIPを作り直してください。', '所选章节的页面已更新，请重新准备 ZIP。'],
  backToLibrary: ['返回書庫', 'Back to Library', '本棚に戻る', '返回书库'],
  storageLimit: ['書庫容量上限（MiB）', 'Library storage limit (MiB)', '本棚の容量上限（MiB）', '书库容量上限（MiB）'],
  saveLimit: ['儲存上限', 'Save Limit', '上限を保存', '保存上限'],
  limitHint: ['收藏和一般快取共用容量。調低上限時，書庫會優先移除最久沒讀且未收藏的章節。', 'Favorites and the reading cache share this storage. Lowering the limit removes the least recently read, unfavorited chapters first.', 'お気に入りとキャッシュは容量を共有します。上限を下げると、最後に読んだ時期が古い未登録の章から削除されます。', '收藏和普通缓存共用容量。调低上限时，书库会优先移除最久未读且未收藏的章节。'],
  storageProtection: ['瀏覽器儲存保護', 'Browser Storage Protection', 'ブラウザーのストレージ保護', '浏览器存储保护'],
  storageProtectionHint: ['空間不足時，瀏覽器可能清除未受保護的網站資料。', 'The browser may clear unprotected site data when storage runs low.', '空き容量が少なくなると、ブラウザーが保護されていないサイトデータを削除する場合があります。', '空间不足时，浏览器可能清除未受保护的网站数据。'],
  requestPersistence: ['申請持久儲存', 'Request Persistent Storage', '永続ストレージをリクエスト', '申请持久存储'],
  chapterNavigation: ['話數導覽', 'Chapter navigation', '話の移動', '章节导航'],
  thumbnails: ['小圖選頁', 'Page Thumbnails', 'サムネイルでページ選択', '缩略图选页'],
  thumbnailSize: ['縮圖大小', 'Thumbnail Size', 'サムネイルのサイズ', '缩略图大小'],
  small: ['小', 'Small', '小', '小'],
  medium: ['中', 'Medium', '中', '中'],
  large: ['大', 'Large', '大', '大'],
  close: ['關閉', 'Close', '閉じる', '关闭'],
  closeThumbnails: ['關閉小圖', 'Close page thumbnails', 'サムネイルを閉じる', '关闭缩略图'],
  previousBatch: ['上一組', 'Previous Set', '前の組', '上一组'],
  nextBatch: ['下一組', 'Next Set', '次の組', '下一组'],
  noPreview: ['無預覽', 'No preview', 'プレビューなし', '无预览'],
  pageCount: ['{count} 頁', '{count} pages', '{count} ページ', '{count} 页'],
  pageCountOne: ['{count} 頁', '{count} page', '{count} ページ', '{count} 页'],
  pageRange: ['{start}–{end} / {total} 頁', '{start}–{end} of {total} pages', '{start}–{end} / {total} ページ', '{start}–{end} / {total} 页'],
  pageNumber: ['第 {page} 頁', 'Page {page}', '{page} ページ', '第 {page} 页'],
  readerSettings: ['閱讀設定', 'Reading Settings', '閲覧設定', '阅读设置'],
  readFromStart: ['從頭讀', 'Read from start', '最初から読む', '从头读'],
  settings: ['設定', 'Settings', '設定', '设置'],
  pageNavigation: ['頁面導覽', 'Page Navigation', 'ページ移動', '页面导航'],
  navigation: ['導覽', 'Navigate', '移動', '导航'],
  readingMode: ['閱讀模式', 'Reading Mode', '閲覧モード', '阅读模式'],
  verticalScroll: ['直向捲動', 'Vertical Scroll', '縦スクロール', '纵向滚动'],
  singlePage: ['單頁', 'Single Page', '単ページ', '单页'],
  doublePage: ['雙頁', 'Double Page', '見開き', '双页'],
  bufferMode: ['緩衝模式', 'Preload Mode', '先読みモード', '缓冲模式'],
  bufferChapter: ['停留時緩衝整話', 'Preload chapter when idle', '操作を止めると全ページを先読み', '停留时预载整话'],
  bufferAhead: ['只預載後面 3 頁', 'Preload next 3 pages', '次の3ページだけ先読み', '只预载后面 3 页'],
  parallelPreload: ['並行預載數', 'Parallel Preloads', '同時先読み数', '并行预载数'],
  siteDefaultPreload: ['使用網站預設（{pages}）', 'Site default ({pages})', 'サイトの既定値（{pages}）', '使用网站默认值（{pages}）'],
  pageDirection: ['翻頁方向', 'Reading Direction', 'ページをめくる方向', '翻页方向'],
  rtl: ['從右到左', 'Right to Left', '右から左', '从右到左'],
  ltr: ['從左到右', 'Left to Right', '左から右', '从左到右'],
  tapToTurn: ['點按翻頁', 'Tap to Turn Pages', 'タップでページをめくる', '点击翻页'],
  previousPage: ['上一頁', 'Previous Page', '前のページ', '上一页'],
  nextPage: ['下一頁', 'Next Page', '次のページ', '下一页'],
  tapRtl: ['點畫面左側前進，右側返回', 'Tap left to advance and right to go back', '画面左側をタップで次へ、右側で前へ', '点击屏幕左侧前进，右侧返回'],
  tapLtr: ['點畫面右側前進，左側返回', 'Tap right to advance and left to go back', '画面右側をタップで次へ、左側で前へ', '点击屏幕右侧前进，左侧返回'],
  previousChapter: ['上一話', 'Previous Chapter', '前の話', '上一话'],
  nextChapter: ['下一話', 'Next Chapter', '次の話', '下一话'],
  continuePage: ['接上下一頁', 'Continue to Next Page', '次のページを表示', '接上下一页'],
  continueChapter: ['接上下一話', 'Continue to Next Chapter', '次の話を表示', '接上下一话'],
  connecting: ['正在接續…', 'Loading next section…', '続きのページを読み込み中…', '正在接续…'],
  autoContinue: ['自動接下一話', 'Continue Automatically', '自動で次の話へ', '自动接下一话'],
  closeReader: ['關閉閱讀器', 'Close Reader', 'リーダーを閉じる', '关闭阅读器'],
  novelShelf: ['小說書庫', 'Novel Library', '小説の本棚', '小说书库'],
  openSiteLibrary: ['開啟本站書庫', 'Open Site Library', 'このサイトの本棚を開く', '打开本站书库'],
  openKomaGlideLibrary: ['開啟 KomaGlide 書庫', 'Open KomaGlide Library', 'KomaGlide の本棚を開く', '打开 KomaGlide 书库'],
  verticalReader: ['直向閱讀器', 'Vertical Reader', '縦読みリーダー', '纵向阅读器'],
  retry: ['重試', 'Retry', '再試行', '重试'],
  retryPages: ['重試缺頁', 'Retry Missing Pages', '未取得のページを再試行', '重试缺页'],
  startPreload: ['開始載入', 'Start Preload', '先読み開始', '开始预载'],
  preloading: ['載入中…', 'Preloading…', '先読み中…', '正在预载…'],
  waitingForPage: ['等候原站載入第 {page} 頁…', 'Waiting for the site to load page {page}…', 'サイトが {page} ページを読み込むのを待っています…', '等待原网站加载第 {page} 页…'],
  sitePageFailed: ['原站未能載入第 {page} 頁。', 'The site could not load page {page}.', 'サイトが {page} ページを読み込めませんでした。', '原网站未能加载第 {page} 页。'],
  pageNotSavedOnSite: ['第 {page} 頁尚未儲存，請在原站載入此頁。', 'Page {page} is not saved. Load it on the original site.', '{page} ページは未保存です。元のサイトで開いてください。', '第 {page} 页尚未保存，请在原网站加载此页。'],
  bufferProgress: ['已保存 {count}／{total} 頁', 'Pages saved: {count}/{total}', '保存済み {count}／{total} ページ', '已保存 {count}／{total} 页'],
  bufferProgressMissing: ['已保存 {count}／{total} 頁 · 有缺頁，見閱讀設定', 'Pages saved: {count}/{total} · See Reading Settings for missing pages', '保存済み {count}／{total} ページ · 未取得のページは閲覧設定を確認', '已保存 {count}／{total} 页 · 有缺页，请查看阅读设置'],
  bufferProgressFailed: ['無法讀取緩衝進度', 'Could not read preload progress', '先読みの進行状況を取得できません', '无法读取缓冲进度'],
  bufferMissing: ['緩衝缺 {count} 頁（第 {page} 頁：{reason}）', 'Pages missing: {count} (page {page}: {reason})', '未取得 {count} ページ（{page} ページ：{reason}）', '缓冲缺 {count} 页（第 {page} 页：{reason}）'],
  onlineDisplay: ['線上顯示 · {reason}', 'Showing online · {reason}', 'オンラインで表示 · {reason}', '在线显示 · {reason}'],
  imageDisplayFailed: ['圖檔無法顯示', 'Image could not be displayed', '画像を表示できません', '无法显示图片'],
  savingPaused: ['保存暫停', 'Saving paused', '保存を一時停止', '保存暂停'],
  savedPages: ['已保存 {count} 頁', 'Pages saved: {count}', '保存済み {count} ページ', '已保存 {count} 页'],
  savedPagesOfTotal: ['已保存 {count} 頁 / 共 {total} 頁', 'Pages saved: {count}/{total}', '保存済み {count}／{total} ページ', '已保存 {count} 页 / 共 {total} 页'],
  savedCountFailed: ['無法讀取保存頁數', 'Could not read the saved page count', '保存済みのページ数を取得できません', '无法读取已保存页数'],
  savingPage: ['正在保存第 {page} 頁', 'Saving page {page}', '{page} ページを保存中', '正在保存第 {page} 页'],
  persistenceGranted: ['瀏覽器已授予持久儲存。', 'The browser granted persistent storage.', 'ブラウザーが永続ストレージを許可しました。', '浏览器已授予持久存储。'],
  persistenceNotGranted: ['本站目前尚未獲得持久儲存保護。', 'This site does not have persistent storage protection.', 'このサイトのデータは永続ストレージで保護されていません。', '本站目前尚未获得持久存储保护。'],
  persistenceDenied: ['瀏覽器未核准這次持久儲存申請。', 'The browser declined the persistent storage request.', 'ブラウザーが永続ストレージのリクエストを拒否しました。', '浏览器未批准此次持久存储申请。'],
  persistenceCheckUnsupported: ['目前的瀏覽器環境未提供持久儲存查詢功能。', 'This browser cannot check persistent storage status.', 'このブラウザーでは永続ストレージの状態を確認できません。', '当前浏览器不支持查询持久存储状态。'],
  persistenceRequestUnsupported: ['目前的瀏覽器環境未提供持久儲存申請功能。', 'This browser cannot request persistent storage.', 'このブラウザーでは永続ストレージをリクエストできません。', '当前浏览器不支持申请持久存储。'],
  persistenceCheckFailed: ['瀏覽器查詢持久儲存時發生錯誤。', 'Could not check persistent storage status.', '永続ストレージの状態を確認できませんでした。', '查询持久存储状态时发生错误。'],
  persistenceRequestFailed: ['瀏覽器申請持久儲存時發生錯誤。', 'Could not request persistent storage.', '永続ストレージをリクエストできませんでした。', '申请持久存储时发生错误。'],
  returnedFalse: ['{api} 回傳 false', '{api} returned false', '{api} が false を返しました', '{api} 返回 false'],
  checkingPersistence: ['正在查詢本站的持久儲存狀態。', 'Checking persistent storage for this site…', 'このサイトの永続ストレージの状態を確認中…', '正在查询本站的持久存储状态。'],
  requestingPersistence: ['正在向瀏覽器申請持久儲存。', 'Requesting persistent storage…', '永続ストレージをリクエスト中…', '正在向浏览器申请持久存储。'],
  savedKnownTotal: ['已存 {count} / {total} 頁', 'Pages saved: {count}/{total}', '保存済み {count}／{total} ページ', '已存 {count} / {total} 页'],
  novelSaved: ['可離線讀', 'Available offline', 'オフラインで読めます', '可离线读'],
  novelCacheFailed: ['未能儲存供離線閱讀', 'Could not save for offline reading', 'オフライン用に保存できませんでした', '未能保存供离线阅读'],
  novelChapterCount: ['已存 {count} 章', 'Chapters saved: {count}', '保存済み {count} 章', '已存 {count} 章'],
  savedUnknownTotal: ['已存 {count} 頁 · 總頁數未知', 'Pages saved: {count} · Total unknown', '保存済み {count} ページ · 総ページ数不明', '已存 {count} 页 · 总页数未知'],
  favoriteWork: ['收藏作品', 'Favorite Work', '作品をお気に入りに追加', '收藏作品'],
  favoritedWork: ['已收藏作品', 'Work Favorited', '作品はお気に入りに登録済み', '已收藏作品'],
  favoriteChapter: ['收藏單話', 'Favorite Chapter', 'この話をお気に入りに追加', '收藏单话'],
  favoritedChapter: ['已收藏單話', 'Chapter Favorited', 'この話はお気に入りに登録済み', '已收藏单话'],
  favoriteNovelChapter: ['收藏本章', 'Favorite Chapter', 'この章をお気に入りに追加', '收藏本章'],
  favoritedNovelChapter: ['已收藏本章', 'Chapter Favorited', 'この章はお気に入りに登録済み', '已收藏本章'],
  removedFavorite: ['已取消收藏。', 'Removed from favorites.', 'お気に入りから削除しました。', '已取消收藏。'],
  addedFavorite: ['已收藏。', 'Added to favorites.', 'お気に入りに追加しました。', '已收藏。'],
  storageDiagnostics: ['查看儲存診斷', 'View Storage Diagnostics', 'ストレージの詳細を見る', '查看存储诊断'],
  ungrouped: ['尚未歸入作品', 'Unassigned Chapters', '作品未分類', '尚未归入作品'],
  chapterCount: ['{count} 話', '{count} chapters', '{count} 話', '{count} 话'],
  chapterCountOne: ['{count} 話', '{count} chapter', '{count} 話', '{count} 话'],
  noFavorites: ['還沒有收藏', 'No Favorites Yet', 'お気に入りはまだありません', '还没有收藏'],
  noComics: ['書架上還沒有漫畫', 'Your Library Is Empty', '本棚に漫画がありません', '书架上还没有漫画'],
  emptyLibrary: ['書庫還沒有作品', 'Your Library Is Empty', '本棚に作品がありません', '书库还没有作品'],
  favoritesHint: ['在全部作品中收藏作品或章節，即可在這裡找到。', 'Favorite a work or chapter in All Works to find it here.', '「すべての作品」で作品や章をお気に入りに追加すると、ここに表示されます。', '在全部作品中收藏作品或章节，即可在这里找到。'],
  emptyShelfHint: ['在支援的網站使用 KomaGlide 閱讀，已儲存的漫畫頁和小說章節會出現在這裡。', 'Use KomaGlide to read on a supported site. Saved comic pages and novel chapters will appear here.', '対応サイトで KomaGlide を使って読むと、保存した漫画のページや小説の章がここに表示されます。', '在支持的网站使用 KomaGlide 阅读，已保存的漫画页和小说章节会出现在这里。'],
  pageRemoved: ['此頁已從書庫移除。', 'This page was removed from the library.', 'このページは本棚から削除されました。', '此页已从书库移除。'],
  decodeFailed: ['第 {page} 頁的圖片無法解碼。', 'The image for page {page} could not be decoded.', '{page} ページの画像を読み取れませんでした。', '第 {page} 页的图片无法解码。'],
  missingPages: ['第 {range} 頁尚未儲存', 'Not saved: {range}', '{range} ページは未保存です', '第 {range} 页尚未保存'],
  loadingChapter: ['載入這一話中', 'Loading Chapter', '話を読み込み中', '正在加载这一话'],
  invalidChapterUrl: ['這個閱讀網址不完整，請返回書庫重新選話。', 'This reading link is incomplete. Go back to the library and select a chapter.', '閲覧リンクが不完全です。本棚に戻って話を選び直してください。', '此阅读链接不完整，请返回书库重新选择章节。'],
  chapterNotFound: ['書庫裡找不到這一話，請返回書庫選擇其他話。', 'This chapter is missing. Go back to the library and pick another chapter.', 'この話は本棚にありません。本棚に戻って別の話を選んでください。', '书库里找不到这一话，请返回书库选择其他章节。'],
  chapterOpenFailed: ['無法開啟這一話', 'Could Not Open Chapter', 'この話を開けません', '无法打开这一话'],
  storageUsage: ['已使用 {used}，目前上限 {limit}。', '{used} used out of {limit}.', '{used} 使用中。上限は {limit} です。', '已使用 {used}，当前上限 {limit}。'],
  storageLimitSaved: ['已更新書庫容量上限。', 'Library storage limit updated.', '本棚の容量上限を更新しました。', '已更新书库容量上限。'],
  newPagesSaved: ['這一話有新儲存的頁面。', 'New pages were saved for this chapter.', 'この話に新しく保存されたページがあります。', '这一话有新保存的页面。'],
  refreshPages: ['更新頁面', 'Refresh Pages', 'ページを更新', '更新页面'],
  quotaExceeded: ['瀏覽器儲存空間不足，請釋放空間後再試。', 'Browser storage is full. Free up space and try again.', 'ブラウザーの保存領域が不足しています。空き容量を確保して再試行してください。', '浏览器存储空间不足，请释放空间后再试。'],
  libraryAccessFailed: ['無法存取本站書庫。', 'Could not access the site library.', 'このサイトの本棚にアクセスできません。', '无法访问本站书库。'],
  offlineAccessFailed: ['無法存取本機書庫，請再試一次。', 'Could not access the local library. Try again.', 'ローカルの本棚にアクセスできません。再試行してください。', '无法访问本地书库，请重试。'],
  writeAborted: ['書庫寫入已中斷，請重試。', 'The library write was interrupted. Try again.', '本棚への保存が中断されました。再試行してください。', '书库写入已中断，请重试。'],
  incompletePage: ['頁面識別資料不完整，無法存取漫畫頁。', 'The page could not be identified in the library.', 'ページの識別情報が不足しているため、本棚からアクセスできません。', '页面识别信息不完整，无法访问漫画页。'],
  insufficientStorage: ['容量不足。請調高書庫上限或解除收藏，再重新儲存。', 'The library is full. Raise the storage limit or remove some favorites, then try again.', '本棚の空き容量がありません。容量上限を上げるか、お気に入りを解除して再試行してください。', '容量不足。请调高书库上限或取消部分收藏后重试。'],
  emptyImage: ['圖片沒有內容，請重新載入這一頁。', 'The image is empty. Reload this page.', '画像が空です。このページを読み込み直してください。', '图片没有内容，请重新加载这一页。'],
  chapterTooLarge: ['這一話的圖片超過書庫上限。請調高上限後重試。', 'This chapter exceeds the library storage limit. Raise the limit and try again.', 'この話の画像は本棚の容量上限を超えています。上限を上げて再試行してください。', '这一话的图片超过书库上限。请调高上限后重试。'],
  invalidLimit: ['請輸入有效的容量上限。', 'Enter a valid storage limit.', '有効な容量上限を入力してください。', '请输入有效的容量上限。'],
  noWork: ['尚未確認這一話所屬的作品。', 'The work this chapter belongs to is unknown.', 'この話がどの作品に属するか確認できません。', '尚未确认这一话所属的作品。'],
  chapterRemoved: ['書庫已移除這一話，請重新開啟書架。', 'This chapter was removed. Reopen the library.', 'この話は本棚から削除されました。本棚を開き直してください。', '书库已移除这一话，请重新打开书库。'],
  offlineRequiresSecure: ['請從 HTTPS 或 localhost 開啟書庫，才能準備離線介面。', 'Open the library over HTTPS or localhost to set up offline access.', 'オフラインで利用できるようにするには、HTTPS または localhost から本棚を開いてください。', '请通过 HTTPS 或 localhost 打开书库，以准备离线界面。'],
  offlineSetupFailed: ['書庫未能安裝離線介面，請連線後重新整理。', 'Could not set up offline access. Connect to the internet and reload.', 'オフラインで利用する準備ができませんでした。インターネットに接続して再読み込みしてください。', '书库未能安装离线界面，请联网后刷新。'],
  offlineInstallFailed: ['離線介面安裝失敗，請連線後重新整理。', 'Offline setup failed. Connect to the internet and reload.', 'オフラインで利用するための設定に失敗しました。インターネットに接続して再読み込みしてください。', '离线界面安装失败，请联网后刷新。'],
  galleryFailed: ['無法讀取圖庫目錄', 'Could not load the gallery index', 'ギャラリーの目次を読み込めません', '无法读取图库目录'],
  unsupportedImage: ['圖檔格式不支援', 'Unsupported image format', '対応していない画像形式です', '不支持此图片格式'],
  imageReadFailed: ['無法讀取漫畫圖檔', 'Could not load the comic image', '漫画画像を読み込めません', '无法读取漫画图片'],
  imageHttpStatus: ['圖站回應 HTTP {status}', 'Image host returned HTTP {status}', '画像サーバーが HTTP {status} を返しました', '图片服务器返回 HTTP {status}'],
  onlineOnly: ['此圖片限線上閱讀', 'This image is available online only', 'この画像はオンラインでのみ閲覧できます', '此图片仅限在线阅读'],
  imageHttpFailed: ['讀取圖檔失敗（HTTP {status}）', 'Could not load the image (HTTP {status})', '画像を読み込めませんでした（HTTP {status}）', '读取图片失败（HTTP {status}）'],
  imageTooLarge: ['單頁超過 32 MiB', 'This page exceeds 32 MiB', 'ページの画像が 32 MiB を超えています', '单页超过 32 MiB'],
  blankImage: ['圖檔為空', 'The image is empty', '画像ファイルが空です', '图片文件为空'],
  nextPageNotHtml: ['下一頁沒有傳回章節網頁', 'The next page did not return chapter HTML', '次のページから話の HTML が取得できませんでした', '下一页未返回章节网页'],
  chapterHtmlTooLarge: ['章節網頁過大', 'The chapter HTML is too large', '話の HTML が大きすぎます', '章节网页过大'],
  nextChapterUnrecognized: ['無法辨識接續章節', 'Could not identify the next chapter', '次の話を識別できません', '无法识别后续章节'],
  siteImageTimeout: ['原站載圖逾時', 'The site timed out loading the image', 'サイトでの画像読み込みがタイムアウトしました', '原网站加载图片超时'],
  imageNotAvailable: ['原站尚未提供圖檔', 'The site has not provided the image yet', 'サイトから画像をまだ取得できません', '原网站尚未提供图片'],
};

const locales = Object.keys(localeNames);

function t(key, values) {
  const message = translations[key][locales.indexOf(locale)];
  return values ? message.replace(/\{(\w+)\}/g, (_, name) => values[name]) : message;
}

const languageKey = 'kg1.language';

function localizeDocument() {
  document.documentElement.lang = locale;
  for (const node of document.querySelectorAll('[data-i18n]')) {
    node.textContent = t(node.dataset.i18n);
  }
  for (const node of document.querySelectorAll('[data-i18n-label]')) {
    node.setAttribute('aria-label', t(node.dataset.i18nLabel));
  }
}

  const DB_NAME = 'komaglide-library-v1';
const MiB = 1024 ** 2;
const DEFAULT_LIMIT = 1024 * MiB;
const stores = ['pages', 'chapters', 'favoriteWorks', 'settings'];
let opening;
let useImageBytes = false;

function catalogKey(workId) { return ['novelCatalog', workId]; }
function workTitleKey([site, workId]) { return ['workTitle', site, workId]; }
function workChapters(key) { return IDBKeyRange.bound(key, [...key, []], true, true); }
function catalogBytes(entries) { return new TextEncoder().encode(JSON.stringify(entries)).byteLength; }
function emptyState() { return { used: 0, limit: DEFAULT_LIMIT, clock: 0 }; }

function migrateNovelCatalogs(tx) {
  const settings = tx.objectStore('settings');
  const chapters = tx.objectStore('chapters').getAll();
  const metadata = settings.get('storage');
  metadata.onsuccess = () => {
    const state = metadata.result || emptyState();
    const works = new Set(chapters.result.filter(chapter => chapter.kind === 'novel').map(chapter => chapter.key[1]));
    const scan = settings.openCursor(IDBKeyRange.bound(['novelCatalog'], ['novelCatalog', []], true, true));
    scan.onsuccess = () => {
      const cursor = scan.result;
      if (!cursor) {
        settings.put(state, 'storage');
        return;
      }
      const workId = cursor.key[1];
      const entries = cursor.value;
      const bytes = Array.isArray(entries) && works.has(workId) ? catalogBytes(entries) : 0;
      if (bytes && state.used + bytes <= state.limit) {
        state.catalogs = { ...state.catalogs, [workId]: bytes };
        state.used += bytes;
      } else cursor.delete();
      cursor.continue();
    };
  };
}

function database() {
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = event => {
      if (!event.oldVersion) for (const store of stores) req.result.createObjectStore(store);
      else migrateNovelCatalogs(req.transaction);
    };
    req.onerror = () => {
      opening = undefined;
      reject(req.error);
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => {
        req.result.close();
        opening = undefined;
      };
      resolve(req.result);
    };
  });
  return opening;
}

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function transaction(names, mode, run) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, mode);
    const tables = Object.fromEntries(names.map(name => [name, tx.objectStore(name)]));
    let result;
    let failure;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure || tx.error || new Error(t('writeAborted')));
    Promise.resolve().then(() => run(tables)).then(value => {
      result = value;
    }, error => {
      failure = error;
      try { tx.abort(); } catch { reject(error); }
    });
  });
}

async function readState(settings) {
  return await request(settings.get('storage')) || emptyState();
}

function touch(state, chapter) {
  state.clock = Math.max(Date.now(), state.clock + 1);
  chapter.lastRead = state.clock;
}

function identity(page) {
  if (!page || typeof page.site !== 'string' || !page.site || typeof page.chapterId !== 'string' || !page.chapterId ||
      (page.workId != null && typeof page.workId !== 'string') ||
      !Number.isSafeInteger(page.index) || page.index < 1) {
    throw new Error(t('incompletePage'));
  }
  return [page.site, page.workId || '', page.chapterId];
}

function indices(key) {
  return IDBKeyRange.bound([...key, 1], [...key, Number.MAX_SAFE_INTEGER]);
}

// Explicit removals and capacity evictions release the same records, in the
// same transaction. A work being saved can retain its title and novel catalog
// even when making room requires replacing its last existing chapter.
function removeStoredChapters(tables, state, chapters, candidates, required, incomingKey, keepNovelWork) {
  const remainingWorks = new Map();
  const remainingNovels = new Map();
  const incomingWork = incomingKey && JSON.stringify(incomingKey.slice(0, 2));
  for (const chapter of chapters) {
    if (chapter.workKnown) {
      const id = JSON.stringify(chapter.key.slice(0, 2));
      remainingWorks.set(id, (remainingWorks.get(id) || 0) + 1);
    }
    if (chapter.kind === 'novel') remainingNovels.set(chapter.key[1], (remainingNovels.get(chapter.key[1]) || 0) + 1);
  }
  const victims = [];
  const emptyWorks = [];
  const catalogs = [];
  let bytes = 0;
  for (const chapter of candidates) {
    victims.push(chapter.key);
    bytes += chapter.bytes;
    if (chapter.workKnown) {
      const workKey = chapter.key.slice(0, 2);
      const id = JSON.stringify(workKey);
      const count = remainingWorks.get(id) - 1;
      remainingWorks.set(id, count);
      if (!count && id !== incomingWork) emptyWorks.push(workKey);
    }
    const workId = chapter.key[1];
    if (chapter.kind === 'novel' && workId !== keepNovelWork) {
      const count = remainingNovels.get(workId) - 1;
      remainingNovels.set(workId, count);
      if (!count && Object.hasOwn(state.catalogs || {}, workId)) {
        catalogs.push(workId);
        bytes += state.catalogs[workId];
      }
    }
    if (required && bytes >= required) break;
  }
  if (bytes < required) throw new Error(t('insufficientStorage'));
  for (const key of victims) {
    tables.chapters.delete(key);
    tables.pages.delete(indices(key));
  }
  for (const workKey of emptyWorks) {
    tables.favoriteWorks.delete(workKey);
    tables.settings.delete(workTitleKey(workKey));
  }
  for (const workId of catalogs) {
    tables.settings.delete(catalogKey(workId));
    delete state.catalogs[workId];
  }
  state.used -= bytes;
  return victims;
}

async function makeRoom(tables, state, required, skipKey, keepNovelWork) {
  if (required <= 0) return [];
  const [chapters, favorites] = await Promise.all([
    request(tables.chapters.getAll()), request(tables.favoriteWorks.getAllKeys())
  ]);
  const protectedWorks = new Set(favorites.map(key => JSON.stringify(key)));
  const candidates = chapters.filter(chapter =>
    !chapter.favorite && !(chapter.workKnown && protectedWorks.has(JSON.stringify(chapter.key.slice(0, 2)))) &&
    (!skipKey || indexedDB.cmp(chapter.key, skipKey) !== 0)
  ).sort((a, b) => a.lastRead - b.lastRead);
  return removeStoredChapters(tables, state, chapters, candidates, required, skipKey, keepNovelWork);
}

function title(value, fallback) {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

async function putPage(page, blob) {
  const key = identity(page);
  if (!(blob instanceof Blob) || !blob.size) throw new Error(t('emptyImage'));
  let blobRejected = false;
  function save(image) {
    return transaction(stores, 'readwrite', async tables => {
      const pageKey = [...key, page.index];
      const [state, previous, present, customWorkTitle] = await Promise.all([
        readState(tables.settings), request(tables.chapters.get(key)),
        request(page.confirmedSource ? tables.pages.get(pageKey) : tables.pages.getKey(pageKey)),
        key[1] && request(tables.settings.get(workTitleKey(key)))
      ]);
      const chapter = previous || { key, favorite: false, count: 0, bytes: 0, total: null };
      const imageUrl = title(page.imageUrl, '');
      const replace = present && page.confirmedSource && !present.confirmedSource && present.imageUrl !== imageUrl;
      let evicted = [];
      if (!present || replace) {
        const previousBytes = replace ? (present.blob?.size ?? present.bytes.byteLength) : 0;
        const delta = blob.size - previousBytes;
        if (delta + chapter.bytes > state.limit) {
          throw new Error(t('chapterTooLarge'));
        }
        evicted = await makeRoom(tables, state, state.used + delta - state.limit, key);
        try {
          const row = { ...image, imageUrl, confirmedSource: !!page.confirmedSource };
          await request(replace ? tables.pages.put(row, pageKey) : tables.pages.add(row, pageKey));
        } catch (error) {
          blobRejected = !!image.blob && (error.name === 'UnknownError' || error.name === 'DataCloneError');
          throw error;
        }
        state.used += delta;
        chapter.bytes += delta;
        if (!present) chapter.count++;
        state.imageRevision = (state.imageRevision || 0) + 1;
        chapter.imageRevision = state.imageRevision;
      }
      chapter.workTitle = customWorkTitle || title(page.workTitle, chapter.workTitle || key[1]);
      if (!chapter.chapterTitleEdited) chapter.chapterTitle = title(page.chapterTitle, chapter.chapterTitle || key[2]);
      if (typeof page.chapterSubtitle === 'string') chapter.chapterSubtitle = page.chapterSubtitle;
      chapter.chapterUrl = title(page.chapterUrl, chapter.chapterUrl || '');
      chapter.workKnown = !!key[1] && (page.workKnown ?? chapter.workKnown ?? true);
      chapter.lastIndex = Math.max(chapter.lastIndex || 0, page.index);
      if (Number.isSafeInteger(page.total) && page.total >= chapter.lastIndex) {
        chapter.total = Math.max(chapter.total || 0, page.total);
      }
      if (chapter.total && chapter.lastIndex > chapter.total) chapter.total = null;
      if (Number.isFinite(page.chapterOrder)) chapter.order = page.chapterOrder;
      if (!previous) touch(state, chapter);
      tables.chapters.put(chapter, key);
      tables.settings.put(state, 'storage');
      return evicted;
    });
  }

  if (!useImageBytes) {
    try { return await save({ blob }); }
    catch (error) { if (!blobRejected) throw error; }
  }
  // Some WebKit contexts cannot persist Blob records. Convert outside the
  // transaction, after a rejected write and its evictions have rolled back.
  const bytes = await blob.arrayBuffer();
  const evicted = await save({ bytes, mime: blob.type });
  useImageBytes = true;
  return evicted;
}

function readNovelCatalog(workId) {
  return transaction(['settings'], 'readonly', ({settings}) => request(settings.get(catalogKey(workId))));
}

function saveNovelCatalog(workId, chapters) {
  const entries = chapters.map(({id, title, order, url}) => ({id, title, order, url}));
  const bytes = catalogBytes(entries);
  return transaction(['settings', 'chapters'], 'readwrite', async tables => {
    const {settings} = tables;
    const [state, saved] = await Promise.all([
      readState(settings), request(tables.chapters.getAll())
    ]);
    if (!saved.some(chapter => chapter.kind === 'novel' && chapter.key[1] === workId)) return false;
    const delta = bytes - (Object.hasOwn(state.catalogs || {}, workId) ? state.catalogs[workId] : 0);
    if (state.used + delta > state.limit) return false;
    state.catalogs = { ...state.catalogs, [workId]: bytes };
    state.used += delta;
    settings.put(entries, catalogKey(workId));
    settings.put(state, 'storage');
    return true;
  });
}

async function putNovelChapter(novel, paragraphs) {
  const key = [novel.site, novel.workId, novel.chapterId];
  const bytes = new TextEncoder().encode(JSON.stringify(paragraphs)).byteLength;
  return transaction(stores, 'readwrite', async tables => {
    const [state, previous, customWorkTitle] = await Promise.all([
      readState(tables.settings), request(tables.chapters.get(key)), request(tables.settings.get(workTitleKey(key)))
    ]);
    if (bytes > state.limit) throw new Error(t('chapterTooLarge'));
    const delta = bytes - (previous?.bytes || 0);
    const evicted = await makeRoom(tables, state, state.used + delta - state.limit, key, novel.workId);
    const chapter = {
      key, kind: 'novel', workKnown: true, favorite: previous?.favorite ?? false,
      workTitle: customWorkTitle || novel.workTitle, chapterTitleEdited: !!previous?.chapterTitleEdited,
      chapterTitle: previous?.chapterTitleEdited ? previous.chapterTitle : novel.chapterTitle, order: novel.order, bytes
    };
    // A novel chapter has one text record. The existing compound key range
    // lets the same eviction transaction remove either text or image records.
    tables.pages.put({ paragraphs }, [...key, 1]);
    state.used += delta;
    touch(state, chapter);
    tables.chapters.put(chapter, key);
    tables.settings.put(state, 'storage');
    return evicted;
  });
}

// Keep saved pages readable when the browser can no longer commit recency data.
async function chapterRead(key, read) {
  async function run(tables) {
    const chapter = await request(tables.chapters.get(key));
    if (!chapter) return null;
    const result = await read(tables.pages, chapter);
    if (result && tables.settings) {
      const state = await readState(tables.settings);
      touch(state, chapter);
      tables.chapters.put(chapter, key);
      tables.settings.put(state, 'storage');
    }
    return result;
  }
  try {
    return await transaction(['pages', 'chapters', 'settings'], 'readwrite', run);
  } catch (error) {
    if (error.name !== 'QuotaExceededError') throw error;
    return transaction(['pages', 'chapters'], 'readonly', run);
  }
}

async function lookupPage(page, includeBlob) {
  const key = identity(page);
  const pageKey = [...key, page.index];
  const data = await transaction(['pages', 'chapters'], 'readonly', async ({pages, chapters}) => {
    const chapter = await request(chapters.get(key));
    if (!chapter || chapter.kind === 'novel') return null;
    return request(includeBlob || page.confirmedSource ? pages.get(pageKey) : pages.getKey(pageKey));
  });
  const matches = data &&
    (!page.confirmedSource || data.confirmedSource || data.imageUrl === page.imageUrl);
  if (!includeBlob) return { exists: !!matches };
  return { exists: !!matches, blob: matches ? storedImage(data) : null };
}

function markComicChapterRead(key) {
  return chapterRead(key, (_pages, chapter) => chapter.kind !== 'novel');
}

function storedImage(data) {
  return data.blob || new Blob([data.bytes], { type: data.mime });
}

function readExportMetadata(keys) {
  return transaction(['chapters'], 'readonly', ({chapters}) =>
    Promise.all(keys.map(key => request(chapters.get(key)))));
}

async function readExportChapters(keys, validate, signal) {
  return transaction(['chapters', 'pages'], 'readonly', async tables => {
    const chapters = await Promise.all(keys.map(key => request(tables.chapters.get(key))));
    signal.throwIfAborted();
    if (chapters.some(chapter => !chapter?.count || chapter.kind === 'novel')) throw new Error(t('exportChapterMissing'));
    validate(chapters);
    const result = [];
    for (const chapter of chapters) {
      signal.throwIfAborted();
      const pages = await new Promise((resolve, reject) => {
        const images = [];
        const scan = tables.pages.openCursor(indices(chapter.key));
        scan.onerror = () => reject(scan.error);
        scan.onsuccess = () => {
          const cursor = scan.result;
          if (signal.aborted) return reject(signal.reason);
          if (!cursor) return resolve(images);
          try {
            const blob = storedImage(cursor.value);
            if (!blob.size) throw new Error(t('exportChapterMissing'));
            images.push({ index: cursor.key[3], blob });
            cursor.continue();
          } catch (error) {
            reject(error);
          }
        };
      });
      if (pages.length !== chapter.count) throw new Error(t('exportChapterMissing'));
      result.push({ chapter, pages });
    }
    return result;
  });
}

async function shelf() {
  return transaction(['chapters', 'favoriteWorks', 'settings'], 'readonly', async tables => ({
    chapters: await request(tables.chapters.getAll()),
    favorites: await request(tables.favoriteWorks.getAllKeys()),
    state: await readState(tables.settings)
  }));
}

async function savedPageCount(key) {
  const chapter = await transaction(['chapters'], 'readonly', tables => request(tables.chapters.get(key)));
  return chapter?.count || 0;
}

async function readChapterSubtitle(key) {
  const chapter = await transaction(['chapters'], 'readonly', tables => request(tables.chapters.get(key)));
  return chapter?.chapterSubtitle;
}

async function setChapterSubtitle(key, subtitle) {
  return transaction(['chapters'], 'readwrite', async ({chapters}) => {
    const chapter = await request(chapters.get(key));
    if (!chapter || chapter.chapterSubtitle === subtitle) return false;
    chapter.chapterSubtitle = subtitle;
    await request(chapters.put(chapter, key));
    return true;
  });
}

async function readChapter(key) {
  return transaction(['chapters', 'pages'], 'readonly', async ({chapters, pages}) => {
    const chapter = await request(chapters.get(key));
    if (!chapter) return null;
    if (chapter.kind === 'novel') return { chapter };
    const keys = await request(pages.getAllKeys(indices(key)));
    return { chapter, indices: keys.map(pageKey => pageKey[3]) };
  });
}

async function readNovelChapter(key) {
  return chapterRead(key, async (pages, chapter) => {
    if (chapter.kind !== 'novel') return null;
    return (await request(pages.get([...key, 1])))?.paragraphs ?? null;
  });
}

async function readerBlob(key, index) {
  const [site, workId, chapterId] = key;
  const result = await lookupPage({ site, workId, chapterId, index }, true);
  return result.blob;
}

async function setLimit(bytes) {
  if (!Number.isSafeInteger(bytes) || bytes < 1) throw new Error(t('invalidLimit'));
  return transaction(stores, 'readwrite', async tables => {
    const state = await readState(tables.settings);
    const evicted = await makeRoom(tables, state, state.used - bytes);
    state.limit = bytes;
    tables.settings.put(state, 'storage');
    return evicted;
  });
}

async function renameShelfItem(key, value) {
  const name = title(value, '');
  if (!name) throw new Error(t('emptyTitle'));
  return transaction(['chapters', 'settings'], 'readwrite', async ({chapters, settings}) => {
    if (key.length === 2) {
      const saved = (await request(chapters.getAll(workChapters(key)))).filter(chapter => chapter.workKnown);
      if (!saved.length) throw new Error(t('noWork'));
      settings.put(name, workTitleKey(key));
      for (const chapter of saved) {
        chapter.workTitle = name;
        chapters.put(chapter, chapter.key);
      }
    } else {
      const chapter = await request(chapters.get(key));
      if (!chapter) throw new Error(t('chapterRemoved'));
      chapter.chapterTitle = name;
      chapter.chapterTitleEdited = true;
      chapters.put(chapter, key);
    }
  });
}

async function removeShelfChapters(keys) {
  const selected = new Set(keys.map(key => JSON.stringify(key)));
  if (!selected.size) return 0;
  return transaction(stores, 'readwrite', async tables => {
    const [chapters, state] = await Promise.all([request(tables.chapters.getAll()), readState(tables.settings)]);
    const candidates = chapters.filter(chapter => selected.has(JSON.stringify(chapter.key)));
    if (!candidates.length) return 0;
    removeStoredChapters(tables, state, chapters, candidates, 0);
    tables.settings.put(state, 'storage');
    return candidates.length;
  });
}

async function setFavorite(key, enabled) {
  return transaction(['chapters', 'favoriteWorks'], 'readwrite', async tables => {
    if (key.length === 2) {
      if (!key[1]) throw new Error(t('noWork'));
      if (enabled) {
        const saved = await request(tables.chapters.getAll(workChapters(key)));
        if (!saved.some(chapter => chapter.workKnown)) throw new Error(t('noWork'));
        tables.favoriteWorks.put(true, key);
      } else tables.favoriteWorks.delete(key);
      return;
    }
    const chapter = await request(tables.chapters.get(key));
    if (!chapter) throw new Error(t('chapterRemoved'));
    chapter.favorite = enabled;
    tables.chapters.put(chapter, key);
  });
}

  let shelfEvents;

function getShelfEvents() {
  if (shelfEvents) return shelfEvents;
  const changes = new EventTarget();
  let channel;
  try {
    channel = new BroadcastChannel('komaglide-site-shelf-v1');
  } catch { /* A shelf opened later still reads the saved pages directly. */ }
  const dispatch = detail => changes.dispatchEvent(new CustomEvent('change', {detail}));
  if (channel) channel.onmessage = ({data}) => {
    if (typeof data?.kind === 'string') dispatch(data);
  };
  shelfEvents = {
    changes,
    announce(detail) {
      dispatch(detail);
      channel?.postMessage(detail);
    },
    messageFor(error) {
      return error?.name === 'QuotaExceededError'
        ? t('quotaExceeded')
        : error?.message || t('libraryAccessFailed');
    }
  };
  return shelfEvents;
}

function notifyPageSaved({site, workId, chapterId, index}, evicted) {
  getShelfEvents().announce({kind: 'saved', site, workId, chapterId, index, evicted});
}

  // ZIP32 reserves the maximum field values as ZIP64 markers.
const zipEntryLimit = 0xfffe;
const zipSizeLimit = 0xfffffffe;
const zipExtensions = {
  jpeg: 'jpg', png: 'png', apng: 'apng', webp: 'webp', gif: 'gif',
  avif: 'avif', bmp: 'bmp', 'x-icon': 'ico', 'vnd.microsoft.icon': 'ico',
};

function validateComicZip(chapters) {
  let entries = 0;
  let bytes = 22;
  for (const chapter of chapters) {
    entries += chapter.count;
    bytes += chapter.bytes + chapter.count * 76;
  }
  if (entries > zipEntryLimit || bytes > zipSizeLimit) throw new Error(t('exportTooLarge'));
}

function zipTitle(title) {
  const safe = title.normalize('NFC')
    .replace(/[<>:"/\\|?*\p{Cc}\p{Bidi_Control}]/gu, '_')
    .trim();
  return Array.from(safe).slice(0, 28).join('').replace(/[. ]+$/u, '') || '_';
}

function zipEntries(chapters) {
  const groups = new Map();
  for (const { chapter, pages } of chapters) {
    const key = JSON.stringify(chapter.workKnown ? chapter.key.slice(0, 2) : chapter.key);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ chapter, pages });
  }
  const entries = [];
  const encoder = new TextEncoder();
  const number = (index, width) => String(index).padStart(width, '0');
  let groupIndex = 0;
  for (const group of groups.values()) {
    const first = group[0].chapter;
    const groupNumber = number(++groupIndex, String(groups.size).length);
    const folder = groupNumber + ' - ' + zipTitle(first.workKnown ? first.workTitle : first.chapterTitle);
    for (const [index, { chapter, pages }] of group.entries()) {
      const path = chapter.workKnown
        ? folder + '/' + number(index + 1, String(group.length).length) + ' - ' + zipTitle(chapter.chapterTitle)
        : folder;
      const width = Math.max(3, String(pages.at(-1).index).length);
      for (const page of pages) {
        const subtype = /^image\/([a-z0-9.-]+)$/i.exec(page.blob.type)?.[1].toLowerCase();
        const extension = Object.hasOwn(zipExtensions, subtype) ? zipExtensions[subtype] : 'bin';
        const name = encoder.encode(path + '/' + number(page.index, width) + '.' + extension);
        entries.push({ name, blob: page.blob });
      }
    }
  }
  return entries;
}

const zipCrcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return value;
});

async function zipCrc(blob, signal, yieldIfNeeded) {
  const chunkSize = 1024 ** 2;
  let crc = 0xffffffff;
  for (let offset = 0; offset < blob.size; offset += chunkSize) {
    signal.throwIfAborted();
    const bytes = new Uint8Array(await blob.slice(offset, offset + chunkSize).arrayBuffer());
    for (const byte of bytes) crc = (crc >>> 8) ^ zipCrcTable[(crc ^ byte) & 0xff];
    const pause = yieldIfNeeded();
    if (pause) await pause;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipHeaders(name, size, crc, offset) {
  // APPNOTE 4.3.7 and 4.3.12. Method 0 stores the original image bytes.
  const local = new Uint8Array(30 + name.length);
  const file = new DataView(local.buffer);
  file.setUint32(0, 0x04034b50, true);
  file.setUint16(4, 10, true);
  file.setUint16(6, 1 << 11, true); // UTF-8 names.
  file.setUint16(12, 0x21, true); // DOS date 1980-01-01.
  file.setUint32(14, crc, true);
  file.setUint32(18, size, true);
  file.setUint32(22, size, true);
  file.setUint16(26, name.length, true);
  local.set(name, 30);

  const central = new Uint8Array(46 + name.length);
  const directory = new DataView(central.buffer);
  directory.setUint32(0, 0x02014b50, true);
  directory.setUint16(4, 20, true);
  central.set(local.subarray(4, 30), 6);
  directory.setUint32(42, offset, true);
  central.set(name, 46);
  return { local, central };
}

async function makeComicZip(chapters, { signal, progress }) {
  validateComicZip(chapters.map(({ chapter }) => chapter));
  const entries = zipEntries(chapters);
  const bytes = entries.reduce((sum, { name, blob }) => sum + 76 + 2 * name.length + blob.size, 22);
  if (entries.length > zipEntryLimit || bytes > zipSizeLimit) throw new Error(t('exportTooLarge'));
  const files = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;
  let lastYield = performance.now();
  function yieldIfNeeded() {
    if (performance.now() - lastYield < 32) return;
    return new Promise(resolve => setTimeout(() => {
      lastYield = performance.now();
      resolve();
    }, 0));
  }
  progress(0, entries.length);
  for (const [index, { name, blob }] of entries.entries()) {
    const crc = await zipCrc(blob, signal, yieldIfNeeded);
    signal.throwIfAborted();
    const { local, central } = zipHeaders(name, blob.size, crc, offset);
    files.push(local, blob);
    directory.push(central);
    offset += local.length + blob.size;
    directorySize += central.length;
    if (index % 16 === 0 || index + 1 === entries.length) progress(index + 1, entries.length);
  }

  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...files, ...directory, end.buffer], { type: 'application/zip' });
}

  
function mountShelfManagement({ el, notify, announce, messageFor }) {
  const $ = id => document.getElementById(id);
  const dialog = $('manage-dialog');
  const input = $('manage-title');
  const confirm = $('manage-confirm');
  const cancel = $('manage-cancel');
  const all = $('manage-select-all');
  const remove = $('manage-remove');
  const selection = new Set();
  const rows = new Map();
  const works = [];
  let editing;

  const idFor = key => key.map(encodeURIComponent).join('/');
  const number = count => count.toLocaleString(locale);

  function updateControls() {
    for (const [id, { checkbox }] of rows) checkbox.checked = selection.has(id);
    for (const { checkbox, ids } of works) {
      const count = ids.reduce((n, id) => n + Number(selection.has(id)), 0);
      checkbox.checked = count === ids.length;
      checkbox.indeterminate = count > 0 && count < ids.length;
    }
    all.disabled = !rows.size;
    all.textContent = t(rows.size && selection.size === rows.size ? 'exportClear' : 'exportSelectAll');
    remove.disabled = !selection.size;
    const summary = t('manageSelected', { count: number(selection.size) });
    if ($('manage-selection').textContent !== summary) $('manage-selection').textContent = summary;
  }

  function setSelected(ids, checked) {
    for (const id of ids) {
      if (checked) selection.add(id);
      else selection.delete(id);
    }
    updateControls();
  }
  all.onclick = () => setSelected(rows.keys(), selection.size !== rows.size);

  function checkboxFor(key, name, chapters) {
    const id = idFor(key);
    const checkbox = el('input');
    checkbox.type = 'checkbox';
    checkbox.id = 'kg-select-' + id;
    const isWork = key.length === 2;
    checkbox.setAttribute('aria-label', isWork ? t('selectWork', { name }) : name);
    const ids = isWork ? chapters.map(chapter => idFor(chapter.key)) : [id];
    if (isWork) works.push({ checkbox, ids });
    else rows.set(id, { checkbox, chapter: chapters[0] });
    checkbox.onchange = () => setSelected(ids, checkbox.checked);
    const label = el('label', null, isWork ? 'work-check' : 'manage-check');
    label.append(checkbox);
    return label;
  }

  function openDialog(action, heading) {
    editing = action;
    const renaming = !!action.key;
    $('manage-heading').textContent = heading;
    $('manage-title-field').hidden = !renaming;
    input.disabled = !renaming;
    input.value = action.name || '';
    input.setCustomValidity('');
    $('manage-removal').hidden = renaming;
    $('manage-items').replaceChildren();
    $('manage-error').hidden = true;
    confirm.textContent = t(renaming ? 'saveName' : 'confirmRemove');
    confirm.className = renaming ? 'primary' : 'confirm-remove';
    confirm.disabled = cancel.disabled = false;
    if (!renaming) {
      for (const chapter of action.chapters) {
        const label = chapter.workKnown ? chapter.workTitle + ' · ' + chapter.chapterTitle : chapter.chapterTitle;
        $('manage-items').append(el('li', label));
      }
    }
    dialog.showModal();
    if (renaming) {
      input.focus();
      input.select();
    } else cancel.focus();
  }

  function renameButton(key, name) {
    const button = el('button', t('renameItem'), 'rename-item');
    button.type = 'button';
    button.id = 'kg-rename-' + idFor(key);
    const heading = t(key.length === 2 ? 'renameWork' : 'renameChapter');
    button.setAttribute('aria-label', heading + ' · ' + name);
    button.onclick = () => openDialog({ key, name, opener: button.id }, heading);
    return button;
  }

  remove.onclick = () => {
    const chapters = [...rows].filter(([id]) => selection.has(id)).map(([, row]) => row.chapter);
    if (chapters.length) openDialog({ chapters, opener: remove.id }, t('removeHeading', { count: number(chapters.length) }));
  };

  function closeDialog() {
    const opener = $(editing?.opener);
    editing = undefined;
    dialog.close();
    (opener?.isConnected && !opener.disabled ? opener : $('manage-tab')).focus({ preventScroll: true });
  }
  cancel.onclick = closeDialog;
  dialog.oncancel = event => {
    event.preventDefault();
    if (!editing?.saving) closeDialog();
  };
  input.oninput = () => input.setCustomValidity('');
  $('manage-form').onsubmit = async event => {
    event.preventDefault();
    const action = editing;
    if (!action || action.saving) return;
    const name = input.value.trim();
    if (action.key && !name) {
      input.setCustomValidity(t('emptyTitle'));
      input.reportValidity();
      return;
    }
    action.saving = true;
    confirm.disabled = cancel.disabled = input.disabled = true;
    try {
      let message;
      if (action.key) {
        await renameShelfItem(action.key, name);
        announce({ kind: 'renamed', key: action.key });
        message = t('nameSaved');
      } else {
        const keys = action.chapters.map(chapter => chapter.key);
        const count = await removeShelfChapters(keys);
        announce({ kind: 'removed', evicted: keys });
        message = t('chaptersRemoved', { count: number(count) });
      }
      if (editing !== action) return;
      if (!action.key) {
        selection.clear();
        updateControls();
      }
      closeDialog();
      notify(message, 'success');
    } catch (error) {
      if (editing !== action) return;
      $('manage-error').textContent = messageFor(error);
      $('manage-error').hidden = false;
      action.saving = false;
      input.disabled = !action.key;
      confirm.disabled = cancel.disabled = false;
      confirm.focus();
    }
  };

  function beginRender() {
    rows.clear();
    works.length = 0;
  }

  return {
    renameButton, beginRender,
    workCheck: group => checkboxFor(group.workKey, group.recent.workTitle, group.chapters),
    chapterCheck: chapter => checkboxFor(chapter.key, chapter.chapterTitle, [chapter]),
    finishRender() {
      for (const id of selection) if (!rows.has(id)) selection.delete(id);
      updateControls();
    },
    reset() {
      if (dialog.open) {
        editing = undefined;
        dialog.close();
      }
      selection.clear();
      beginRender();
      updateControls();
    }
  };
}


function mountShelf(routePrefix, { announce, changes, messageFor, saveLanguage, openNovel, readNovelPreferences, legacyView }) {
  localizeDocument();
  const $ = id => document.getElementById(id);
  const languagePicker = $('library-language');
  for (const [value, label] of Object.entries(localeNames)) {
    const option = new Option(label, value);
    option.lang = value;
    languagePicker.add(option);
  }
  languagePicker.value = locale;
  languagePicker.addEventListener('change', async () => {
    languagePicker.disabled = true;
    try {
      await saveLanguage(languagePicker.value);
      location.reload();
    } catch {
      languagePicker.value = locale;
      languagePicker.disabled = false;
      notify(t('languageSaveFailed'));
    }
  });
  for (const link of document.querySelectorAll('a[href^="#"]')) {
    link.hash = routePrefix + link.hash.slice(1);
  }
  const collator = new Intl.Collator(locale, { numeric: true });
  let version = 0;
  let refreshTimer;
  let disposePages = () => {};
  let disposeNovel;
  let shelfHash = routePrefix + 'shelf';
  let pageAtViewport = () => 1;
  let activeKey;
  let retentionCheck = 0;
  let pendingRetentionRequest;
  const selectedChapters = new Set();
  let exportRows = [];
  let exportJob;
  let zipChapters;
  let zipClickedAt = 0;
  const MiB = 1024 ** 2;
  let libraryPreferences = readReaderPreferences(legacyView);
  let updateReaderPreferences;
  const themePicker = $('library-theme');
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const setLibraryTheme = watchReaderTheme(theme => {
    const root = document.documentElement;
    if (root.dataset.readerTheme === theme) return;
    root.dataset.readerTheme = theme;
    themeColor.content = getComputedStyle(root).getPropertyValue('--paper').trim();
  });

  function applyLibraryPreferences(next) {
    libraryPreferences = next;
    themePicker.value = next.theme;
    setLibraryTheme(next.theme);
    updateReaderPreferences?.(next);
  }

  function changePreference(field, value) {
    const next = { ...libraryPreferences, [field]: value };
    applyLibraryPreferences(next);
    writeReaderPreferences(next);
  }

  applyLibraryPreferences(libraryPreferences);
  themePicker.addEventListener('change', () => changePreference('theme', themePicker.value));
  window.addEventListener('storage', event => {
    if (event.key === readerPreferencesKey || event.key === null) applyLibraryPreferences(readReaderPreferences(legacyView));
  });

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function notify(text = '', tone = '') {
    const notice = $('notice');
    notice.dataset.tone = tone;
    notice.textContent = text;
    notice.hidden = !text;
    return notice;
  }

  const management = mountShelfManagement({ el, notify, announce, messageFor });

  async function readStorageProtection(method) {
    try {
      const storage = navigator.storage;
      if (typeof storage?.[method] !== 'function') return {state: 'unsupported'};
      return {state: await storage[method]() ? 'granted' : 'not-granted'};
    } catch (error) {
      return {state: 'error', detail: [error?.name, error?.message].filter(Boolean).join(' · ') || String(error)};
    }
  }

  function storageProtectionMessage({state}, isRequest) {
    if (state === 'granted') return t('persistenceGranted');
    if (state === 'not-granted') return t(isRequest ? 'persistenceDenied' : 'persistenceNotGranted');
    if (state === 'unsupported') return t(isRequest ? 'persistenceRequestUnsupported' : 'persistenceCheckUnsupported');
    return t(isRequest ? 'persistenceRequestFailed' : 'persistenceCheckFailed');
  }

  function showStorageDiagnostic(element, result, isRequest, api) {
    element.textContent = storageProtectionMessage(result, isRequest);
    if (result.state === 'granted') return;
    const detail = result.state === 'not-granted' ? t('returnedFalse', {api}) : [api, result.detail].filter(Boolean).join(' · ');
    element.append(el('span', detail, 'notice-detail'));
  }

  async function checkStorageProtection() {
    const check = ++retentionCheck;
    const status = $('retention');
    status.textContent = t('checkingPersistence');
    const result = await readStorageProtection('persisted');
    if (check === retentionCheck) showStorageDiagnostic(status, result, false, 'navigator.storage.persisted()');
  }

  function requestStorageProtection() {
    if (pendingRetentionRequest) return pendingRetentionRequest;
    // Start during the click so browser policies that require a gesture can apply.
    const pending = pendingRetentionRequest = readStorageProtection('persist');
    const button = $('request-retention');
    const status = $('retention-result');
    button.disabled = true;
    status.textContent = t('requestingPersistence');
    void pending.then(result => {
      pendingRetentionRequest = null;
      showStorageDiagnostic(status, result, true, 'navigator.storage.persist()');
      button.disabled = false;
      if (!$('storage').hidden) void checkStorageProtection();
    });
    return pending;
  }

  function size(bytes) {
    if (bytes >= 1024 * MiB) return (bytes / (1024 * MiB)).toLocaleString(locale, { maximumFractionDigits: 2 }) + ' GiB';
    if (bytes >= MiB) return (bytes / MiB).toLocaleString(locale, { maximumFractionDigits: 1 }) + ' MiB';
    if (bytes >= 1024) return Math.ceil(bytes / 1024) + ' KiB';
    return bytes + ' B';
  }

  function chapterHref(key) {
    return routePrefix + 'read/' + key.map(encodeURIComponent).join('/');
  }

  function japaneseSubtitle(chapter, tag, className) {
    const subtitle = el(tag, chapter.chapterSubtitle, className);
    subtitle.lang = 'ja';
    return subtitle;
  }

  function chapterLink(chapter, label = chapter.chapterTitle) {
    const link = el('a', label, 'chapter-link');
    link.href = chapterHref(chapter.key);
    return link;
  }

  function shelfChapterLink(chapter, checkboxId) {
    const link = checkboxId ? el('label', chapter.chapterTitle, 'chapter-link') : chapterLink(chapter);
    if (checkboxId) link.htmlFor = checkboxId;
    // Only separate an explicit chapter number from a named title. Keep the
    // original wording and separator for copying and assistive technology.
    const parts = /^(第\s*[0-9０-９〇零一二三四五六七八九十百千萬兩]+(?:[.．][0-9０-９]+)?\s*[話集章回卷冊]|(?:chapter|episode)\s+\d+(?:\.\d+)?)([：:]\s*|\s+)(\S[\s\S]*)$/iu.exec(chapter.chapterTitle);
    if (parts) {
      const [, number, separator, title] = parts;
      const punctuation = separator.trimEnd();
      const heading = el('span', null, 'chapter-heading');
      const ordinal = el('span', number + punctuation, 'chapter-ordinal');
      ordinal.append(el('span', separator.slice(punctuation.length), 'chapter-separator'));
      heading.append(ordinal, el('span', title));
      link.replaceChildren(heading);
    }
    if (chapter.chapterSubtitle) link.append(japaneseSubtitle(chapter, 'span', 'chapter-subtitle'));
    return link;
  }

  function chaptersInOrder(a, b) {
    if (Number.isFinite(a.order) && Number.isFinite(b.order) && a.order !== b.order) return a.order - b.order;
    return collator.compare(a.chapterTitle, b.chapterTitle) || collator.compare(a.key[2], b.key[2]);
  }

  function countText(chapter) {
    if (chapter.kind === 'novel') return t('novelSaved');
    return t(chapter.total ? 'savedKnownTotal' : 'savedUnknownTotal', {count: chapter.count, total: chapter.total});
  }

  function favoriteButton(key, enabled, novel = false) {
    const label = key.length === 3
      ? t(novel ? (enabled ? 'favoritedNovelChapter' : 'favoriteNovelChapter') :
        (enabled ? 'favoritedChapter' : 'favoriteChapter'))
      : t(enabled ? 'favoritedWork' : 'favoriteWork');
    const button = el('button', label, 'favorite');
    button.type = 'button';
    button.id = 'kg-favorite-' + key.map(encodeURIComponent).join('/');
    button.setAttribute('aria-pressed', String(enabled));
    if (key.length === 3) {
      const ns = 'http://www.w3.org/2000/svg';
      const icon = document.createElementNS(ns, 'svg');
      icon.setAttribute('aria-hidden', 'true');
      icon.setAttribute('viewBox', '0 0 24 24');
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', 'M6.25 4.75a1 1 0 0 1 1-1h9.5a1 1 0 0 1 1 1v15.5L12 16.3l-5.75 3.95z');
      icon.append(path);
      button.replaceChildren(icon);
      button.setAttribute('aria-label', label);
      button.title = label;
    }
    button.onclick = async () => {
      if (button.getAttribute('aria-disabled') === 'true') return;
      button.setAttribute('aria-disabled', 'true');
      const route = location.hash;
      const retention = enabled ? null : requestStorageProtection();
      try {
        await setFavorite(key, !enabled);
        announce({ kind: 'favorite' });
        if (location.hash !== route) return;
        const notice = notify(enabled ? t('removedFavorite') : t('addedFavorite'), 'success');
        if (retention) {
          const detail = el('span', '', 'notice-detail');
          notice.append(detail);
          void retention.then(result => {
            if (result.state === 'granted') return;
            const link = el('a', t('storageDiagnostics'));
            link.href = routePrefix + 'storage';
            detail.append(storageProtectionMessage(result, true), ' ', link);
          });
        }
      } catch (error) {
        notify(messageFor(error));
      } finally {
        button.removeAttribute('aria-disabled');
      }
    };
    return button;
  }

  function exportStatus(text = '', error = false) {
    const status = $('export-status');
    status.toggleAttribute('data-error', error);
    status.textContent = text;
    status.hidden = !text;
  }

  function clearPreparedZip() {
    exportJob?.abort();
    exportJob = undefined;
    zipChapters = undefined;
    const download = $('export-download');
    const url = download.getAttribute('href');
    if (url) {
      const delay = zipClickedAt ? 60_000 - (Date.now() - zipClickedAt) : 0;
      if (delay > 0) setTimeout(() => URL.revokeObjectURL(url), delay);
      else URL.revokeObjectURL(url);
      download.removeAttribute('href');
      download.removeAttribute('download');
    }
    download.hidden = true;
    $('export-prepare').hidden = false;
    zipClickedAt = 0;
    exportStatus();
  }

  function updateExportControls() {
    let pages = 0;
    for (const { checkbox, chapter } of exportRows) {
      checkbox.checked = selectedChapters.has(checkbox.id);
      checkbox.disabled = !!exportJob;
      if (checkbox.checked) pages += chapter.count;
    }
    const all = $('export-select-all');
    all.textContent = t(exportRows.length && selectedChapters.size === exportRows.length ? 'exportClear' : 'exportSelectAll');
    all.disabled = !!exportJob || !exportRows.length;
    $('export-prepare').disabled = !!exportJob || !selectedChapters.size;
    const summary = t('exportSelected', {count: selectedChapters.size.toLocaleString(locale), pages: pages.toLocaleString(locale)});
    if ($('export-selection').textContent !== summary) $('export-selection').textContent = summary;
  }

  function exportCheckbox(chapter, checkbox) {
    const target = el('label', null, 'export-check');
    target.append(checkbox);
    exportRows.push({ chapter, checkbox });
    checkbox.onchange = () => {
      clearPreparedZip();
      if (checkbox.checked) selectedChapters.add(checkbox.id);
      else selectedChapters.delete(checkbox.id);
      updateExportControls();
    };
    return target;
  }

  $('export-select-all').onclick = () => {
    clearPreparedZip();
    const clear = selectedChapters.size === exportRows.length;
    selectedChapters.clear();
    if (!clear) for (const { checkbox } of exportRows) selectedChapters.add(checkbox.id);
    updateExportControls();
  };
  $('export-download').onclick = () => { zipClickedAt = Date.now(); };
  const exportRevision = chapter => JSON.stringify([chapter.key, chapter.imageRevision, chapter.count, chapter.workTitle, chapter.chapterTitle]);
  function clearStaleZip(chapters) {
    if (chapters.some((chapter, i) => !chapter || exportRevision(chapter) !== zipChapters[i])) {
      clearPreparedZip();
      updateExportControls();
      exportStatus(t(chapters.every(Boolean) ? 'exportChapterChanged' : 'exportChapterMissing'), true);
      void render();
      return true;
    }
    return false;
  }
  $('export-prepare').onclick = async () => {
    if (exportJob || !selectedChapters.size) return;
    const prepare = $('export-prepare');
    const selected = exportRows.filter(({ checkbox }) => selectedChapters.has(checkbox.id)).map(({chapter}) => chapter);
    const keys = selected.map(chapter => chapter.key);
    clearPreparedZip();
    zipChapters = selected.map(exportRevision);
    const job = exportJob = new AbortController();
    const { signal } = job;
    updateExportControls();
    exportStatus(t('exportReading'));
    try {
      const chapters = await readExportChapters(keys, validateComicZip, signal);
      if (signal.aborted || clearStaleZip(chapters.map(({chapter}) => chapter))) return;
      const blob = await makeComicZip(chapters, { signal, progress: (done, total) => {
        if (!signal.aborted) exportStatus(t('exportPackaging', {done, total}));
      }});
      if (signal.aborted) return;
      const current = await readExportMetadata(keys);
      if (signal.aborted || clearStaleZip(current)) return;
      const download = $('export-download');
      const host = location.hostname.replace(/[^a-z0-9.-]/gi, '_');
      download.href = URL.createObjectURL(blob);
      download.download = 'KomaGlide-' + host + '-' + new Date().toISOString().slice(0, 10) + '.zip';
      download.hidden = false;
      if (document.activeElement === document.body || document.activeElement === prepare) download.focus({preventScroll: true});
      prepare.hidden = true;
      exportStatus(t('exportReady'));
    } catch (error) {
      if (signal.aborted) return;
      const known = ['exportChapterMissing', 'exportTooLarge'].map(key => t(key));
      exportStatus(known.includes(error?.message) ? error.message : t('exportFailed'), true);
    } finally {
      if (exportJob === job) {
        exportJob = undefined;
        updateExportControls();
      }
    }
  };

  function showBooks(data, starred, exporting, novels, managing) {
    const protectedWorks = new Set(data.favorites.map(key => JSON.stringify(key)));
    const groups = new Map();
    for (const chapter of data.chapters) {
      if (exporting && chapter.kind === 'novel' || novels && chapter.kind !== 'novel') continue;
      const workKey = chapter.key.slice(0, 2);
      const workStar = chapter.workKnown && protectedWorks.has(JSON.stringify(workKey));
      if (starred && !workStar && !chapter.favorite) continue;
      const id = JSON.stringify(chapter.workKnown ? workKey : chapter.key);
      if (!groups.has(id)) groups.set(id, { chapters: [], workKey, workStar, recent: chapter });
      const group = groups.get(id);
      group.chapters.push(chapter);
      if (chapter.lastRead > group.recent.lastRead) group.recent = chapter;
    }
    exportRows = [];
    management.beginRender();
    const frag = document.createDocumentFragment();
    for (const group of [...groups.values()].sort((a, b) => b.recent.lastRead - a.recent.lastRead)) {
      const { recent, workKey, workStar } = group;
      const article = el('article', null, managing ? 'work managing' : 'work');
      const head = el('div', null, 'work-head');
      const names = el('div');
      const count = group.chapters.length;
      const novel = recent.kind === 'novel';
      const saved = novel ? t('novelChapterCount', {count}) : t(count === 1 ? 'chapterCountOne' : 'chapterCount', {count});
      names.append(el('h2', recent.workKnown ? recent.workTitle : t('ungrouped')),
        el('span', recent.key[0] + ' · ' + saved, 'source'));
      head.append(names);
      if (recent.workKnown && managing) {
        head.prepend(management.workCheck(group));
        head.append(management.renameButton(workKey, recent.workTitle));
      } else if (!exporting && recent.workKnown) head.append(favoriteButton(workKey, workStar));
      article.append(head);
      for (const chapter of group.chapters.sort(chaptersInOrder)) {
        const row = el('div', null, 'chapter-row');
        const count = el('span', countText(chapter), 'count');
        if (managing) {
          const checkbox = management.chapterCheck(chapter);
          const link = shelfChapterLink(chapter, checkbox.firstChild.id);
          row.append(checkbox, link, count, management.renameButton(chapter.key, chapter.chapterTitle));
          article.append(row);
          continue;
        }
        const action = exporting ? el('input') : favoriteButton(chapter.key, chapter.favorite, novel);
        if (exporting) {
          action.type = 'checkbox';
          action.id = 'kg-export-' + chapter.key.map(encodeURIComponent).join('/');
        }
        const link = shelfChapterLink(chapter, exporting ? action.id : null);
        link.id = 'title-' + action.id;
        action.setAttribute(exporting ? 'aria-labelledby' : 'aria-describedby', link.id);
        row.append(link, count, exporting ? exportCheckbox(chapter, action) : action);
        article.append(row);
      }
      frag.append(article);
    }
    if (!groups.size) {
      const empty = el('div', null, 'empty');
      empty.append(el('h2', starred ? t('noFavorites') : t(exporting ? 'noComics' : 'emptyLibrary')));
      if (!exporting) empty.append(el('p', t(starred ? 'favoritesHint' : 'emptyShelfHint')));
      frag.append(empty);
    }
    const books = $('books');
    const focusedId = books.contains(document.activeElement) && document.activeElement.id;
    books.replaceChildren(frag);
    if (managing) management.finishRender();
    if (exporting) {
      const visible = new Set(exportRows.map(({ checkbox }) => checkbox.id));
      const previousCount = selectedChapters.size;
      for (const id of selectedChapters) if (!visible.has(id)) selectedChapters.delete(id);
      if (selectedChapters.size !== previousCount) {
        clearPreparedZip();
        exportStatus(t('exportChapterMissing'), true);
      } else if (zipChapters) {
        const revisions = new Set(exportRows.filter(({checkbox}) => selectedChapters.has(checkbox.id))
          .map(({chapter}) => exportRevision(chapter)));
        if (zipChapters.some(revision => !revisions.has(revision))) {
          clearPreparedZip();
          exportStatus(t('exportChapterChanged'), true);
        }
      }
      updateExportControls();
    }
    if (focusedId) {
      const nextFocus = $(focusedId) || $(managing ? 'manage-tab' : exporting ? 'export-tab' : starred ? 'star-tab' : 'all-tab');
      nextFocus.focus({ preventScroll: true });
    }
  }

  function addPages(key, chapter, indices, initialPage) {
    const list = $('pages');
    const toolbar = $('reader-tools');
    const saved = new Set(indices);
    const total = Math.max(chapter.total || 0, indices.at(-1) || 1);
    let current = Math.max(1, Math.min(initialPage, total));
    let preferences = libraryPreferences;
    let scrollAnchor;
    let scrollFrame;
    let lastReadAt = Date.now();
    const lifetime = new AbortController();
    const pending = new Map();
    const urls = new Map();
    function release(slot) {
      pending.delete(slot);
      if (urls.has(slot)) URL.revokeObjectURL(urls.get(slot));
      urls.delete(slot);
      slot.replaceChildren();
    }
    async function load(slot) {
      const token = Symbol();
      pending.set(slot, token);
      try {
        const index = Number(slot.dataset.index);
        const blob = await readerBlob(key, index);
        if (pending.get(slot) !== token) return;
        if (!blob) throw new Error(t('pageRemoved'));
        const img = el('img');
        const url = URL.createObjectURL(blob);
        urls.set(slot, url);
        img.dataset.index = String(index);
        img.alt = t('pageNumber', {page: index});
        img.onload = () => {
          if (img.naturalWidth && img.naturalHeight) slot.style.aspectRatio = img.naturalWidth + ' / ' + img.naturalHeight;
        };
        img.onerror = () => {
          if (pending.get(slot) === token) slot.replaceChildren(el('p', t('decodeFailed', {page: index}), 'gap'));
        };
        img.src = url;
        slot.replaceChildren(img);
      } catch (error) {
        if (pending.get(slot) === token) slot.replaceChildren(el('p', messageFor(error), 'gap'));
      }
    }
    const observer = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting && !pending.has(target) && list.contains(target)) load(target);
        if (!isIntersecting) release(target);
      }
    }, { rootMargin: '1400px 0px' });
    function gap(first, last) {
      if (first > last) return;
      const range = first === last ? String(first) : first + '–' + last;
      const missing = el('p', t('missingPages', {range}), 'gap');
      missing.dataset.first = first;
      missing.dataset.last = last;
      list.append(missing);
    }
    function figureAt(index) {
      const figure = el('figure');
      figure.dataset.first = index;
      const slot = el('div', null, 'page-slot');
      slot.dataset.index = String(index);
      figure.append(el('figcaption', t('pageNumber', {page: index})), slot);
      list.append(figure);
      observer.observe(slot);
    }
    function clear() {
      observer.disconnect();
      observer.takeRecords();
      for (const slot of pending.keys()) release(slot);
      list.replaceChildren();
    }
    function alignToPage() {
      const row = [...list.children].find(node => Number(node.dataset.first) <= current &&
        Number(node.dataset.last || node.dataset.first) >= current);
      if (!row) return;
      window.scrollBy(0, row.getBoundingClientRect().top);
      scrollAnchor = { page: current, y: window.scrollY };
    }
    pageAtViewport = () => {
      if (preferences.mode !== 'scroll') return current;
      // A short final page may share the viewport with its predecessor after a jump.
      if (scrollAnchor?.y === window.scrollY) return scrollAnchor.page;
      scrollAnchor = undefined;
      const row = [...list.children].find(node => node.getBoundingClientRect().bottom > 1);
      return row ? Number(row.dataset.first) : total;
    };
    function recordPosition(page) {
      writeComicPosition(key, page);
      if (Date.now() - lastReadAt >= 5000) {
        lastReadAt = Date.now();
        void markComicChapterRead(key).catch(() => {});
      }
    }
    function recordScroll() {
      if (scrollFrame) cancelAnimationFrame(scrollFrame);
      scrollFrame = undefined;
      if (preferences.mode !== 'scroll') return;
      const page = pageAtViewport();
      if (page === current) return;
      current = page;
      recordPosition(page);
      controls.update({ current });
    }
    function draw(align = false) {
      clear();
      scrollAnchor = undefined;
      $('reader').dataset.mode = preferences.mode;
      document.documentElement.classList.toggle('paged-reader', preferences.mode !== 'scroll');
      if (preferences.mode === 'scroll') {
        let next = 1;
        for (const index of indices) {
          gap(next, index - 1);
          figureAt(index);
          next = index + 1;
        }
        gap(next, total);
      } else {
        const first = preferences.mode === 'double' ? current - ((current - 1) % 2) : current;
        const last = preferences.mode === 'double' ? Math.min(first + 1, total) : first;
        for (let index = first; index <= last; index++) {
          if (saved.has(index)) figureAt(index);
          else gap(index, index);
        }
        if (align) window.scrollTo(0, 0);
      }
      controls.update({ ...preferences, current, total });
      if (align && preferences.mode === 'scroll') alignToPage();
    }
    function applyPreferences(next) {
      const modeChanged = next.mode !== preferences.mode;
      if (modeChanged) current = pageAtViewport();
      preferences = next;
      list.dir = next.mode === 'double' ? next.direction : 'ltr';
      if (modeChanged) draw(true);
      else controls.update({ ...preferences, current, total });
    }
    function pick(page) {
      current = page;
      recordPosition(page);
      if (preferences.mode === 'scroll') {
        alignToPage();
        controls.update({ current });
      } else draw();
    }
    const controls = mountReaderControls(toolbar, {
      ...preferences, keyTarget: document, tapTarget: list,
      settingsExtras: [$('chapter-head'), $('reader-return')],
      navigationExtras: $('reader-end').childElementCount ? [$('reader-end')] : [],
      onMode: mode => changePreference('mode', mode),
      onTheme: theme => changePreference('theme', theme),
      onDirection: direction => changePreference('direction', direction),
      onTapToTurn: enabled => changePreference('tapToTurn', enabled),
      onThumbnailSize: size => changePreference('thumbnailSize', size),
      getCurrentPage: () => pageAtViewport(),
      getThumbnail: async (index, size) => saved.has(index) ? makeReaderThumbnail(await readerBlob(key, index), size) : null,
      onPick: pick, onTurn: pick,
    });
    updateReaderPreferences = applyPreferences;
    list.dir = preferences.mode === 'double' ? preferences.direction : 'ltr';
    document.documentElement.classList.add('reading-chapter');
    draw(initialPage > 1);
    window.addEventListener('scroll', () => {
      scrollFrame ||= requestAnimationFrame(recordScroll);
    }, {passive: true, signal: lifetime.signal});
    window.addEventListener('pagehide', () => { if (scrollFrame) recordScroll(); }, {signal: lifetime.signal});
    disposePages = () => {
      disposePages = () => {};
      if (scrollFrame) recordScroll();
      lifetime.abort();
      updateReaderPreferences = undefined;
      controls.destroy();
      clear();
      delete $('reader').dataset.mode;
      document.documentElement.classList.remove('reading-chapter', 'paged-reader');
      pageAtViewport = () => 1;
    };
  }

  function chapterNeighbors(chapter, chapters) {
    const related = chapters.filter(c => c.workKnown && chapter.workKnown &&
      c.key[0] === chapter.key[0] && c.key[1] === chapter.key[1]).sort(chaptersInOrder);
    const i = related.findIndex(c => c.key[2] === chapter.key[2]);
    const links = [];
    if (i > 0) links.push(chapterLink(related[i - 1], t('previousChapter') + ' · ' + related[i - 1].chapterTitle));
    if (i >= 0 && related[i + 1]) links.push(chapterLink(related[i + 1], t('nextChapter') + ' · ' + related[i + 1].chapterTitle));
    return links;
  }

  async function render(reset = false) {
    if (disposeNovel && !reset) return;
    const token = ++version;
    const hash = location.hash.slice(routePrefix.length);
    const reading = hash.startsWith('read/');
    const storage = hash === 'storage';
    const novels = hash === 'novels';
    const starred = hash === 'favorites';
    const exporting = hash === 'export';
    const managing = hash === 'manage';
    if (reset) {
      disposeNovel?.();
      notify();
      disposePages();
      disposeNovel = undefined;
      if (exporting !== !$('export-tools').hidden || managing !== !$('manage-tools').hidden) $('books').replaceChildren();
      management.reset();
      clearPreparedZip();
      selectedChapters.clear();
      exportRows = [];
      updateExportControls();
      activeKey = undefined;
      window.scrollTo(0, 0);
    }
    $('shelf').hidden = reading || storage;
    $('reader').hidden = !reading;
    $('storage').hidden = !storage;
    $('export-tools').hidden = !exporting;
    $('manage-tools').hidden = !managing;
    themePicker.parentElement.hidden = reading;
    if (reading && reset) {
      $('chapter-head').replaceChildren(el('h1', t('loadingChapter')));
      $('reader-end').replaceChildren();
    }
    try {
      if (reading) {
        const key = hash.slice(5).split('/').map(decodeURIComponent);
        if (key.length !== 3) throw new Error(t('invalidChapterUrl'));
        const result = await readChapter(key);
        if (version !== token) return;
        if (!result) throw new Error(t('chapterNotFound'));
        const { chapter, indices } = result;
        const data = await shelf();
        if (version !== token) return;
        if (chapter.kind === 'novel' && openNovel) {
          const related = data.chapters.filter(item => item.kind === 'novel' &&
            item.key[0] === key[0] && item.key[1] === key[1]).sort(chaptersInOrder);
          if (!related.some(item => item.key[2] === key[2])) throw new Error(t('chapterRemoved'));
          const preferences = await readNovelPreferences();
          if (version !== token) return;
          $('reader').hidden = true;
          disposeNovel = openNovel(chapter, related, () => { location.hash = shelfHash; },
            {preferences, returnUrl: new URL(shelfHash, location.href).href});
          document.title = chapter.chapterTitle + ' · KomaGlide';
          return;
        }
        if (!indices) throw new Error(t('chapterNotFound'));
        const current = reset ? readComicPosition(key) || 1 : pageAtViewport();
        if (reset) void markComicChapterRead(key).catch(() => {});
        disposePages();
        activeKey = key;
        const source = (chapter.workKnown ? chapter.workTitle + ' · ' : '') + key[0];
        const heading = $('chapter-head');
        heading.replaceChildren(el('h1', chapter.chapterTitle));
        if (chapter.chapterSubtitle) heading.append(japaneseSubtitle(chapter, 'p', 'chapter-subtitle'));
        heading.append(el('p', source, 'source'), el('p', countText(chapter)));
        document.title = chapter.chapterTitle + ' · KomaGlide';
        $('reader-end').replaceChildren(...chapterNeighbors(chapter, data.chapters));
        addPages(key, chapter, indices, current);
        return;
      }
      const data = await shelf();
      if (version !== token) return;
      const { used, limit } = data.state;
      document.title = (storage ? t('storageSettings') : t(novels ? 'novelShelf' : 'library')) + ' · KomaGlide';
      if (storage) {
        $('storage-summary').textContent = t('storageUsage', {used: size(used), limit: size(limit)});
        if (reset) $('limit').value = String(limit / MiB);
        if (reset) void checkStorageProtection();
      } else {
        const novelTab = $('novel-tab');
        if (novelTab) {
          novelTab.hidden = novels;
          document.querySelector('.title-row h1').textContent = t(novels ? 'novelShelf' : 'siteLibrary');
        }
        if (!exporting && !managing) shelfHash = location.hash || routePrefix + 'shelf';
        $('usage').textContent = size(used) + ' / ' + size(limit);
        for (const [id, active] of [['all-tab', !starred && !exporting && !novels && !managing], ['star-tab', starred], ['export-tab', exporting], ['manage-tab', managing]]) {
          if (active) $(id).setAttribute('aria-current', 'page');
          else $(id).removeAttribute('aria-current');
        }
        showBooks(data, starred, exporting, novels, managing);
      }
    } catch (error) {
      if (version === token) {
        if (reading) {
          disposePages();
          activeKey = undefined;
          $('chapter-head').replaceChildren(el('h1', t('chapterOpenFailed')));
          $('reader-end').replaceChildren();
        }
        notify(messageFor(error));
      }
    }
  }

  $('request-retention').onclick = requestStorageProtection;
  $('limit-form').onsubmit = async event => {
    event.preventDefault();
    const button = event.submitter;
    if (button) button.disabled = true;
    try {
      const evicted = await setLimit(Number($('limit').value) * MiB);
      announce({ kind: 'limit', evicted });
      notify(t('storageLimitSaved'));
    } catch (error) {
      notify(messageFor(error));
    } finally {
      if (button) button.disabled = false;
    }
  };

  changes.addEventListener('change', ({ detail }) => {
    if (disposeNovel) return;
    if (detail.kind === 'error') {
      notify(detail.message);
      return;
    }
    if (location.hash.startsWith(routePrefix + 'read/')) {
      if (detail.kind === 'removed' && activeKey &&
          detail.evicted?.some(key => indexedDB.cmp(key, activeKey) === 0)) {
        void render();
        return;
      }
      // Avoid losing the reading position when background transfers arrive.
      if (activeKey && detail.kind === 'saved' && activeKey[0] === detail.site &&
          activeKey[1] === detail.workId && activeKey[2] === detail.chapterId) {
        notify(t('newPagesSaved'));
        const refresh = el('button', t('refreshPages'));
        refresh.onclick = () => { notify(); render(); };
        $('notice').append(' ', refresh);
      }
      return;
    }
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => render(), 120);
  });

  window.addEventListener('hashchange', () => render(true));
  render(true);
}


  // Remember the page that can host each site's shelf. Cached content stays in that site's IndexedDB.
  let rememberedSite = false;
  async function rememberSite() {
    if (rememberedSite) return;
    rememberedSite = true;
    const url = new URL(location.href);
    url.hash = '';
    url.username = url.password = '';
    try {
      await write(PREFIX + 'shelf-entry.' + url.origin, url.href);
      await write(PREFIX + 'last-shelf-site', url.origin);
    } catch {
      rememberedSite = false;
    }
  }

  function showLocalShelf(route) {
    if (location.hash.startsWith(SHELF_HASH)) location.hash = route;
    else {
      history.replaceState(history.state, '', route);
      displayShelf();
    }
  }

  async function openNovelShelf() {
    const localSite = novelSiteFor(location.hostname);
    const origin = localSite?.readingOrigin || location.origin;
    if (localSite && origin === location.origin && (!navigator.onLine || location.hash.startsWith(SHELF_HASH))) {
      showLocalShelf(SHELF_HASH + 'novels');
      return;
    }
    // Older caches predate the shared novel entry and were stored on czbooks.net.
    const last = webUrl(await read(PREFIX + 'novel-shelf-entry'));
    let entry = last || new URL('https://czbooks.net/');
    if (localSite && last?.origin !== origin) {
      const saved = webUrl(await read(PREFIX + 'shelf-entry.' + origin));
      entry = saved?.origin === origin ? saved : new URL(origin === location.origin ? location.href : origin);
    }
    entry.hash = SHELF_HASH + 'novels';
    return openShelfTab(entry);
  }

  async function openShelf() {
    const localSite = novelSiteFor(location.hostname);
    const origin = localSite?.readingOrigin || location.origin;
    if (!navigator.onLine && localSite && origin === location.origin) {
      showLocalShelf(SHELF_HASH + 'shelf');
      return;
    }
    const siteEntry = origin => read(PREFIX + 'shelf-entry.' + origin);
    const current = webUrl(await siteEntry(origin));
    let entry = current?.origin === origin ? current : null;
    if (!entry && origin !== location.origin) entry = new URL(origin);
    if (!entry) {
      const last = webUrl(await read(PREFIX + 'last-shelf-site'));
      const saved = last && webUrl(await siteEntry(last.origin));
      entry = saved && saved.origin === last.origin ? saved : new URL(location.href);
    }
    entry.hash = SHELF_HASH + 'shelf';
    return openShelfTab(entry);
  }

  function openShelfTab(entry) {
    const options = {active: true, setParent: false};
    if (typeof manager.openInTab === 'function') return manager.openInTab(entry.href, options);
    return GM_openInTab(entry.href, options);
  }

  async function displayShelf() {
    // The shelf uses the source site's storage origin. Its UI is bundled.
    disposeSourceNovel?.();
    disposeSourceNovel = undefined;
    // Keep the existing document and install the shelf just once.
    const shell = new DOMParser().parseFromString("<!doctype html>\n<html lang=\"zh-Hant\">\n<head>\n  <meta charset=\"utf-8\">\n  <meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n  <meta name=\"theme-color\" content=\"#f7f6f2\">\n  <meta name=\"referrer\" content=\"no-referrer\">\n  <link rel=\"icon\" type=\"image/svg+xml\" sizes=\"any\" href=\"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMjgiIGhlaWdodD0iMTI4IiB2aWV3Qm94PSIwIDAgMTI4IDEyOCIgcm9sZT0iaW1nIiBhcmlhLWxhYmVsbGVkYnk9InRpdGxlIj4KICA8dGl0bGUgaWQ9InRpdGxlIj5Lb21hR2xpZGU8L3RpdGxlPgogIDxzdHlsZT5AbWVkaWEgKHByZWZlcnMtY29sb3Itc2NoZW1lOiBkYXJrKSB7IGcgeyBmaWxsOiAjYjNkYmJjOyB9IH08L3N0eWxlPgogIDxnIGZpbGw9IiMzMDVjNDYiPgogICAgPHBhdGggZD0iTTE1IDEySDM5LjVRNDMgMTIgNDIuNiAxNS41TDI5LjMgMTEyLjVRMjguOCAxMTYgMjUuMyAxMTZIMTVROCAxMTYgOCAxMDlWMTlROCAxMiAxNSAxMloiLz4KICAgIDxwYXRoIGQ9Ik00NS43IDY4LjdMNDguOCA0NlE0OS4xIDQzLjggNTAuMyA0MS45TDY3LjkgMTVRNjkuOSAxMiA3My42IDEySDExNi42UTEyMi4xIDEyIDExOC44IDE2LjRMOTcuNCA0NC44UTk1LjggNDcgOTMuMiA0OC4xWiIvPgogICAgPHBhdGggZD0iTTQ0LjMgNzguN0w3Ny45IDY0LjJRODAuOSA2Mi45IDgzIDY1LjZMMTE1LjkgMTEwLjVRMTE5LjkgMTE2IDExMy4yIDExNkg2NC43UTYwLjkgMTE2IDU4LjggMTEyLjlMNDIgODcuOVE0MC44IDg2LjEgNDEuMSA4My45TDQxLjMgODIuNFE0MS43IDc5LjggNDQuMyA3OC43WiIvPgogIDwvZz4KPC9zdmc+Cg==\">\n  <title>本站書庫 · KomaGlide</title>\n<style>:root {\n  color-scheme: light;\n  font-family: \"DM Sans\", \"PingFang TC\", \"Microsoft JhengHei\", sans-serif;\n  line-height: 1.6;\n  color: var(--ink);\n  background: var(--paper);\n  --ink: #222520;\n  --muted: #586158;\n  --line: #d4d7cd;\n  --accent: #305c46;\n  --paper: #f7f6f2;\n  --panel: #e9ede2;\n  --slot: #edeee7;\n  --field: #fff;\n  --field-border: #9ca79b;\n  --hover: #e3e9df;\n  --active: #d3ded0;\n  --favorite-ink: #23492d;\n  --favorite-fill: #e3ecd7;\n  --favorite-border: #72866a;\n  --on-accent: #fff;\n  --accent-hover: #244432;\n  --remove-ink: #884337;\n  --remove-fill: #f3e4df;\n}\n:root[data-reader-theme=\"dark\"] {\n  color-scheme: dark;\n  --ink: #e8ebe5;\n  --muted: #b2baaf;\n  --line: #434c43;\n  --accent: #b3dbbc;\n  --paper: #161a17;\n  --panel: #202721;\n  --slot: #202520;\n  --field: #29302a;\n  --field-border: #798779;\n  --hover: #344238;\n  --active: #415146;\n  --favorite-ink: #c3dfbe;\n  --favorite-fill: #2d3d30;\n  --favorite-border: #798e78;\n  --on-accent: #192d20;\n  --accent-hover: #c5e5cd;\n  --remove-ink: #efb5a6;\n  --remove-fill: #422c28;\n}\n:root[data-reader-theme=\"dark\"] :focus-visible {\n  outline-color: #a4c790;\n}\n:root[data-reader-theme=\"dark\"] ::selection {\n  background: #416049;\n  color: #f2f5f0;\n}\n* { box-sizing: border-box; }\nbody { margin: 0; }\n[hidden] { display: none !important; }\nbutton, input { font: inherit; }\na { color: inherit; text-underline-offset: .24em; }\na:hover { color: var(--accent); }\nbutton { cursor: pointer; }\nbutton:disabled { opacity: .55; cursor: wait; }\n:focus-visible { outline: 3px solid #6a8552; outline-offset: 3px; }\n::selection { background: #d6e5c4; }\n.masthead { border-bottom: 1px solid var(--line); }\n.topline, main { width: min(100% - 3rem, 64rem); margin-inline: auto; }\n.topline { min-height: 3.35rem; display: flex; align-items: center; justify-content: space-between; gap: .5rem; }\n.masthead-tools { display: flex; min-width: 0; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: .25rem .75rem; padding-block: .5rem; }\n.brand { flex: none; display: block; padding-block: .125rem; }\n.brand img { display: block; width: 6rem; height: auto; }\n#offline-state, .source, .count, #usage, .hint, figcaption, .back { color: var(--muted); font-size: .88rem; }\n#offline-state { font-size: .75rem; overflow-wrap: anywhere; }\nmain { padding-block: 3rem 5rem; }\nh1, h2, p, figure { margin: 0; }\nh1, h2 { overflow-wrap: anywhere; line-height: 1.35; }\nh1 { font-size: 2.5rem; letter-spacing: -.025em; }\nh2 { font-size: 1.26rem; }\n.title-row, .work-head, .shelf-tools { display: flex; justify-content: space-between; align-items: center; gap: 1rem; }\n.title-row { margin-bottom: 1.1rem; }\n.title-row h1 { min-width: 0; font-size: clamp(1.8125rem, 3vw, 2.25rem); letter-spacing: .015em; }\n.nav-action, button { border: 1px solid var(--field-border); border-radius: .35rem; background: transparent; padding: .38rem .75rem; color: var(--ink); text-decoration: none; white-space: nowrap; }\n.nav-action { color: var(--muted); font-size: .8125rem; padding: .32rem .56rem; border-color: var(--line); }\n.nav-action:hover, button:enabled:hover { background: var(--hover); }\n.nav-action:active, button:enabled:active { background: var(--active); }\n.shelf-tools { border-bottom: 1px solid var(--line); flex-wrap: wrap; gap: .25rem 1rem; }\n.shelf-tools nav { display: flex; flex-wrap: wrap; column-gap: 1.3rem; }\n.shelf-tools a { display: flex; align-items: center; min-height: 44px; padding-bottom: .375rem; font-size: .875rem; color: var(--muted); text-decoration: none; }\n.shelf-tools a[aria-current] { color: var(--accent); box-shadow: inset 0 -2px var(--accent); font-weight: 700; }\n#usage, .count, figcaption { font-variant-numeric: tabular-nums; }\n#usage, .work .source, .chapter-row .count { font-size: .75rem; }\n.work { padding-top: clamp(1.5rem, 3vw, 2rem); }\n.work-head { margin-bottom: .875rem; }\n.work-head > div { min-width: 0; }\n.work-head h2 {\n  font: 700 clamp(1.9375rem, 3vw, 2.375rem)/1.35 \"Songti TC\", \"Noto Serif TC\", \"PMingLiU\", serif;\n  letter-spacing: .025em;\n}\n.source { overflow-wrap: anywhere; }\n.chapter-row {\n  display: grid;\n  grid-template-columns: minmax(0, 1fr) auto 44px;\n  align-items: center;\n  column-gap: 1rem;\n  border-top: 1px solid var(--line);\n  padding-block: .75rem;\n}\n.chapter-row:last-child { border-bottom: 1px solid var(--line); }\n.chapter-link { font-weight: 570; overflow-wrap: anywhere; }\n.chapter-row .chapter-link { display: block; min-width: 0; font-size: 1.125rem; line-height: 1.48; font-weight: 650; letter-spacing: .015em; text-decoration: none; }\n.chapter-row .chapter-link:is(:hover, :focus-visible) { color: var(--accent); text-decoration: underline; }\n.chapter-heading { display: flex; align-items: baseline; gap: .625rem; }\n.chapter-heading > span { min-width: 0; }\n.chapter-ordinal { flex: none; max-width: 42%; font-size: .8125rem; font-weight: 500; letter-spacing: normal; color: var(--muted); }\n.chapter-separator { font-size: 0; }\n.chapter-subtitle { display: block; color: var(--muted); font-size: .88rem; font-weight: normal; overflow-wrap: anywhere; }\n.favorite { color: var(--muted); font-size: .75rem; padding: .32rem .56rem; border-color: var(--line); }\n.favorite[aria-pressed=\"true\"] { color: var(--favorite-ink); border-color: var(--favorite-border); background: var(--favorite-fill); }\n.chapter-row .favorite { display: grid; place-items: center; justify-self: end; width: 44px; height: 44px; padding: 0; border: 0; background: transparent; }\n.chapter-row .favorite[aria-pressed=\"true\"] { color: var(--accent); }\n.chapter-row .favorite:hover { background: var(--hover); }\n.chapter-row .favorite:active { background: var(--active); }\n.favorite[aria-disabled=\"true\"] { opacity: .55; cursor: wait; }\n.chapter-row .favorite svg { width: 19px; height: 19px; stroke: currentColor; stroke-width: 1.6; stroke-linejoin: round; fill: none; }\n.chapter-row .favorite[aria-pressed=\"true\"] svg { fill: currentColor; }\n#export-tools { position: sticky; top: 0; z-index: 1; display: grid; gap: .25rem; padding-block: .75rem; background: var(--paper); border-bottom: 1px solid var(--line); }\n.export-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }\n.export-actions > :is(button, a) { display: inline-flex; align-items: center; min-height: 44px; font-size: .875rem; }\n#export-tools button:disabled { cursor: default; }\n#export-status { margin-top: .25rem; font-size: .875rem; overflow-wrap: anywhere; }\n#export-status[data-error] { font-weight: 650; }\n.export-check { display: grid; place-items: center; width: 44px; height: 44px; cursor: pointer; }\n.export-check input { margin: 0; width: 1.125rem; height: 1.125rem; accent-color: var(--accent); scroll-margin-top: 10rem; }\n.chapter-row label.chapter-link { cursor: pointer; }\n#manage-tools {\n  position: sticky;\n  top: 0;\n  z-index: 1;\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: space-between;\n  gap: .5rem;\n  padding-block: .625rem;\n  border-bottom: 1px solid var(--line);\n  background: var(--paper);\n}\n.manage-selection, .dialog-actions { display: flex; align-items: center; flex-wrap: wrap; gap: .625rem; }\n#manage-tools button, .dialog-actions button { min-height: 44px; font-size: .875rem; }\n#manage-tools button:disabled { cursor: default; }\n.remove-action:enabled { color: var(--remove-ink); border-color: currentColor; }\n.remove-action:enabled:hover { background: var(--remove-fill); }\n.managing .work-head, .managing .chapter-row { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto; column-gap: .625rem; }\n.managing .work-head > div { grid-column: 2; display: block; }\n.managing .chapter-row { grid-template-columns: 44px minmax(0, 1fr) auto auto; }\n.work-check, .manage-check { display: grid; place-items: center; width: 44px; min-height: 44px; cursor: pointer; }\n:is(.work-check, .manage-check) input { width: 1.125rem; height: 1.125rem; margin: 0; accent-color: var(--accent); scroll-margin-top: 6rem; }\n.rename-item { min-height: 44px; color: var(--accent); border-color: transparent; font-size: .8125rem; }\n.managing .chapter-row:has(input:checked) { background: var(--panel); }\n#manage-dialog {\n  width: min(26rem, calc(100% - 2rem));\n  max-height: calc(100dvh - 2rem);\n  padding: 1.5rem;\n  border: 1px solid var(--field-border);\n  border-radius: .5rem;\n  background: var(--paper);\n  color: var(--ink);\n}\n#manage-dialog::backdrop { background: rgb(15 22 17 / 55%); }\n#manage-form { margin: 0; }\n#manage-title-field, #manage-removal { margin-block: 1.25rem; }\n#manage-title-field label { margin-bottom: .375rem; font-size: .875rem; }\n#manage-title { width: 100%; min-height: 44px; }\n#manage-removal p { color: var(--muted); font-size: .9375rem; }\n#manage-items { max-height: 30dvh; overflow: auto; margin: .75rem 0 0; padding-inline-start: 1.35rem; overflow-wrap: anywhere; }\n#manage-error { margin-block: .75rem; color: var(--remove-ink); }\n.dialog-actions { justify-content: flex-end; }\n.confirm-remove { color: var(--paper); background: var(--remove-ink); border-color: var(--remove-ink); }\n.confirm-remove:enabled:is(:hover, :active) { background: var(--remove-fill); color: var(--remove-ink); }\n.empty { padding: 4.5rem 0; }\n.empty p, .hint { margin-top: .7rem; color: var(--muted); max-width: 39rem; }\n#notice { margin-bottom: 1.25rem; padding: .7rem 1rem; background: var(--notice-surface, #f2e9cf); color: var(--notice-ink, #574722); border-radius: .3rem; overflow-wrap: anywhere; }\n#notice[data-tone=\"success\"] { background: var(--favorite-fill); color: var(--favorite-ink); font-weight: 650; }\n.notice-detail { display: block; margin-top: .25rem; font-weight: 400; }\n.notice-detail:empty { display: none; }\n.notice-detail a { display: inline-block; }\n.storage-retention { margin-top: 1.75rem; overflow-wrap: anywhere; }\n#request-retention { margin-top: .75rem; min-height: 44px; }\n.back { display: inline-block; margin-bottom: 1.25rem; }\n#storage h1 { margin-bottom: 1rem; }\nform { margin: 1.75rem 0 0; }\nlabel { display: block; font-weight: 650; }\n.field { display: flex; gap: .65rem; margin-top: .5rem; }\ninput { min-width: 0; width: 9rem; padding: .4rem .6rem; border: 1px solid var(--field-border); border-radius: .35rem; background: var(--field); color: var(--ink); }\n.primary { color: var(--on-accent); background: var(--accent); border-color: var(--accent); }\n.primary:is(a, :enabled):is(:hover, :active) { color: var(--on-accent); background: var(--accent-hover); }\n#reader { max-width: 48rem; margin-inline: auto; }\n#chapter-head p { margin-top: .35rem; }\n.reading-chapter #chapter-head h1 { font-size: 1.12rem; }\n.reading-chapter #chapter-head p { color: var(--muted); font-size: .85rem; }\n.reading-chapter #reader-return { margin: 0; }\n#reader-end { display: grid; gap: .6rem; }\n#reader-end:empty { display: none; }\n#reader-tools { height: 0; }\n.reading-chapter .masthead { display: none; }\n.reading-chapter main { width: 100%; padding: 0; }\n.reading-chapter #notice {\n  position: fixed;\n  z-index: 1;\n  inset: auto 0 .75rem;\n  margin: auto;\n  width: max-content;\n  max-width: calc(100% - 2rem);\n  max-height: 35dvh;\n  overflow: auto;\n}\n#pages figcaption {\n  position: absolute;\n  width: 1px;\n  height: 1px;\n  overflow: hidden;\n  clip-path: inset(50%);\n  white-space: nowrap;\n}\n#reader[data-mode=\"scroll\"] #pages > * + * { margin-top: .25rem; }\n.page-slot { background: var(--slot); aspect-ratio: 2 / 3; width: 100%; }\n.page-slot img { display: block; width: 100%; height: auto; }\n.gap { padding: 1rem; text-align: center; background: var(--slot); color: var(--muted); }\n.theme-picker, .kg-reader-controls label {\n  display: flex;\n  align-items: center;\n  gap: .5rem;\n  font-size: .85rem;\n  font-weight: 500;\n  color: var(--muted);\n}\n.kg-reader-controls select, .theme-picker select {\n  border: 1px solid var(--field-border);\n  border-radius: .35rem;\n  color: var(--ink);\n  background: var(--field);\n  font: inherit;\n  font-size: .88rem;\n  padding: .3rem .55rem;\n  min-height: 2.1rem;\n}\n.kg-reader-controls select:hover, .theme-picker select:hover { background: var(--hover); }\n.theme-picker { flex: none; gap: .3125rem; font-size: .75rem; }\n.theme-picker select { min-height: 1.875rem; padding: .125rem .25rem; font-size: .75rem; border-color: var(--line); background: transparent; }\n.kg-reader-controls button:disabled { cursor: default; }\n.paged-reader #reader { max-width: none; }\n.paged-reader #pages {\n  display: flex;\n  justify-content: center;\n  width: 100%;\n  height: 100dvh;\n  gap: 2px;\n}\n.paged-reader #pages > * {\n  flex: 1 1 0;\n  min-width: 0;\n  direction: ltr;\n}\n.paged-reader .page-slot {\n  height: 100%;\n  background: transparent;\n}\n.paged-reader .page-slot img {\n  height: 100%;\n  object-fit: contain;\n}\n#pages[dir=\"rtl\"] { --first-spine: left; --second-spine: right; }\n#pages[dir=\"ltr\"] { --first-spine: right; --second-spine: left; }\n#reader[data-mode=\"double\"] figure:first-child:not(:only-child) img { object-position: var(--first-spine) center; }\n#reader[data-mode=\"double\"] figure:nth-child(2) img { object-position: var(--second-spine) center; }\n.paged-reader #pages > .gap { display: grid; place-items: center; }\n:root[data-reader-theme=\"dark\"] #notice { --notice-surface: #423b28; --notice-ink: #f0e2bc; }\n@media (max-width: 38rem) {\n  .topline, main { width: calc(100% - 2.5rem); }\n  main { padding-top: 1.6875rem; }\n  h1 { font-size: 1.95rem; }\n  .chapter-row { grid-template-columns: minmax(0, 1fr) 44px; column-gap: .375rem; padding-block: .8125rem .75rem; }\n  .chapter-row .count { grid-column: 1; margin-top: .125rem; }\n  .chapter-row :is(.favorite, .export-check) { grid-column: 2; grid-row: 1 / 3; }\n  .managing .chapter-row { grid-template-columns: 44px minmax(0, 1fr) auto; gap: 0 .25rem; }\n  .managing .work-head { column-gap: .25rem; }\n  .manage-check { grid-column: 1; grid-row: 1 / 3; }\n  .managing .chapter-row .count { grid-column: 2; }\n  .chapter-row .rename-item { grid-column: 3; grid-row: 1 / 3; }\n  .rename-item { padding-inline: .375rem; }\n}\n@media (max-width: 22rem) {\n  .work-head { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: .375rem .5rem; }\n  .work-head > div { display: contents; }\n  .work-head h2, .work-head > :only-child .source { grid-column: 1 / -1; }\n  .work-head .favorite { grid-column: 2; }\n}\n\n.kg-page-gestures { touch-action: pan-y pinch-zoom; }\n\n.kg-reader-controls input[type=\"checkbox\"] {\n  width: 1rem;\n  height: 1rem;\n  margin: 0;\n  padding: 0;\n  accent-color: var(--accent);\n}\n.kg-page-turns[data-direction=\"rtl\"] { flex-direction: row-reverse; }\n\ndialog.kg-thumb-picker {\n  position: fixed;\n  inset: 0;\n  margin: auto;\n  box-sizing: border-box;\n  width: 94vw;\n  height: 92dvh;\n  max-width: 100%;\n  max-height: 100dvh;\n  padding: 0;\n  overflow: hidden;\n  border: 1px solid var(--line);\n  border-radius: .6rem;\n  background: var(--paper);\n  color: var(--ink);\n  font: inherit;\n  text-align: start;\n}\ndialog.kg-thumb-picker[open] { display: flex; flex-direction: column; }\n.kg-thumb-picker::backdrop { background: rgb(9 14 10 / 68%); }\n.kg-thumb-head, .kg-thumb-footer {\n  display: flex;\n  flex: none;\n  align-items: center;\n  gap: .75rem;\n  padding: .75rem 1rem;\n}\n.kg-thumb-head { flex-wrap: wrap; border-bottom: 1px solid var(--line); }\n.kg-thumb-head strong { font-size: 1.1rem; margin: 0; }\n.kg-thumb-range {\n  color: var(--muted, var(--ink));\n  font-size: .85rem;\n  font-variant-numeric: tabular-nums;\n}\n.kg-thumb-head .kg-thumb-size {\n  display: inline-flex;\n  align-items: center;\n  gap: .4rem;\n  margin-inline-start: auto;\n  color: var(--muted, var(--ink));\n  font-size: .85rem;\n  white-space: nowrap;\n}\n.kg-thumb-size select { min-height: 2.1rem; }\n.kg-thumb-footer { justify-content: space-between; border-top: 1px solid var(--line); }\n.kg-thumb-grid {\n  --tile-min: 6rem;\n  display: grid;\n  flex: 1 1 0;\n  min-height: 0;\n  grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--tile-min)), 1fr));\n  grid-auto-rows: max-content;\n  align-content: start;\n  gap: .75rem;\n  padding: 1rem;\n  overflow-y: auto;\n  overscroll-behavior: contain;\n  scroll-padding: 1rem;\n}\n.kg-thumb-grid[data-size=\"small\"] { --tile-min: 4rem; }\n.kg-thumb-grid[data-size=\"large\"] { --tile-min: clamp(15rem, 24vw, 26rem); }\n.kg-thumb-grid .kg-thumb-page {\n  display: flex;\n  flex-direction: column;\n  align-items: stretch;\n  gap: .22rem;\n  min-width: 0;\n  padding: .25rem;\n  border: 1px solid transparent;\n  border-radius: .35rem;\n  background: transparent;\n  color: var(--ink);\n  font: inherit;\n  font-size: .85rem;\n  font-variant-numeric: tabular-nums;\n  text-align: center;\n  white-space: normal;\n  cursor: pointer;\n}\n.kg-thumb-grid .kg-thumb-page:hover { background: var(--hover); }\n.kg-thumb-grid .kg-thumb-page[aria-current=\"page\"] {\n  border-color: var(--accent);\n  color: var(--accent);\n  font-weight: 700;\n}\n.kg-thumb-frame {\n  display: grid;\n  place-items: center;\n  width: 100%;\n  flex: none;\n  aspect-ratio: 3 / 4;\n  overflow: hidden;\n  background: var(--slot, var(--well));\n  color: var(--muted, var(--ink));\n  font-size: .8rem;\n}\n.kg-thumb-frame img {\n  display: block;\n  width: 100%;\n  height: 100%;\n  min-height: 0;\n  object-fit: contain;\n}\n@media (max-width: 38rem) {\n  dialog.kg-thumb-picker { width: calc(100vw - .5rem); height: calc(100dvh - 1rem); }\n  .kg-thumb-head { gap: .4rem .6rem; padding: .6rem; }\n  .kg-thumb-grid { --tile-min: 4.8rem; gap: .5rem; padding: .65rem; }\n  .kg-thumb-grid[data-size=\"small\"] { --tile-min: 3.3rem; }\n  .kg-thumb-grid[data-size=\"large\"] { --tile-min: 12rem; }\n}\n.kg-reader-controls {\n  --edge-width: 2.5rem;\n  --edge-surface: var(--paper);\n  display: contents;\n}\n.kg-reader-controls[hidden] { display: none; }\n.kg-edge, .kg-edge-panel {\n  display: flex;\n  align-items: center;\n}\n.kg-edge {\n  position: fixed;\n  top: 50%;\n  transform: translateY(-50%);\n  z-index: 8;\n  pointer-events: none;\n}\n.kg-edge-left { left: env(safe-area-inset-left, 0px); }\n.kg-edge-right { right: env(safe-area-inset-right, 0px); flex-direction: row-reverse; }\n.kg-reader-controls .kg-edge-toggle {\n  position: relative;\n  padding: .7rem .35rem;\n  width: var(--edge-width);\n  min-height: 3.8rem;\n  display: grid;\n  place-items: center;\n  border: 1px solid var(--line);\n  background: color-mix(in srgb, var(--edge-surface) 91%, transparent);\n  color: var(--ink);\n  font: inherit;\n  font-size: .8rem;\n  font-weight: 600;\n  letter-spacing: .1em;\n  line-height: 1;\n  writing-mode: vertical-rl;\n  text-orientation: upright;\n  pointer-events: auto;\n  cursor: pointer;\n}\n.kg-edge-left .kg-edge-toggle { border-left: 0; border-radius: 0 .45rem .45rem 0; }\n.kg-edge-right .kg-edge-toggle { border-right: 0; border-radius: .45rem 0 0 .45rem; }\n.kg-edge-toggle:lang(en) { text-orientation: mixed; }\n.kg-reader-controls .kg-edge-toggle:is(:hover, [aria-expanded=\"true\"]) {\n  background: var(--hover);\n  color: var(--accent);\n}\n.kg-edge .kg-edge-panel {\n  position: absolute;\n  width: 15rem;\n  max-width: calc(100vw - 2 * var(--edge-width) - 1.25rem);\n  max-height: calc(100dvh - 2rem);\n  flex-direction: column;\n  align-items: stretch;\n  gap: .65rem;\n  margin: 0;\n  padding: 1rem;\n  overflow: auto;\n  overscroll-behavior: contain;\n  border: 1px solid var(--line);\n  border-radius: .6rem;\n  background: var(--edge-surface);\n  color: var(--ink);\n  box-shadow: 0 .3rem 1.2rem rgb(0 0 0 / 18%);\n  font-size: .9rem;\n  line-height: 1.45;\n  pointer-events: auto;\n}\n.kg-edge-panel[hidden] { display: none; }\n.kg-edge-left .kg-edge-panel { left: calc(100% + .35rem); }\n.kg-edge-right .kg-edge-panel { right: calc(100% + .35rem); }\n.kg-edge-panel h2 {\n  margin: 0 0 .2rem;\n  color: var(--ink);\n  font: inherit;\n  font-size: 1.05rem;\n  font-weight: 700;\n}\n.kg-edge-panel > label {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: space-between;\n  gap: .6rem;\n  font-size: .875rem;\n}\n.kg-edge-panel > label > select { max-width: 100%; margin-inline-start: auto; }\n.kg-edge-panel > label:has(input) { justify-content: start; }\n.kg-edge-extras {\n  display: grid;\n  gap: .6rem;\n  min-width: 0;\n  padding-top: .75rem;\n  border-top: 1px solid var(--line);\n}\n.kg-edge-extras:not(:has(> :not([hidden]))) { display: none; }\n.kg-page-turns {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: .25rem;\n}\n.kg-page-count { font-variant-numeric: tabular-nums; text-align: center; }\n.kg-edge-panel .kg-page-turns button { padding-inline: .45rem; }\n.kg-edge-panel button, .kg-edge-panel select { min-height: 2.15rem; }\n.kg-edge-right .kg-edge-panel > button { min-height: 44px; }\n</style></head>\n<body>\n  <header class=\"masthead\">\n    <div class=\"topline\">\n      <a class=\"brand\" href=\"#shelf\" aria-label=\"KomaGlide 本站書庫首頁\" data-i18n-label=\"siteLibraryHome\">\n        <img src=\"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0NjQiIGhlaWdodD0iMzcyIiB2aWV3Qm94PSIwIDAgMjMyIDE4NiIgcm9sZT0iaW1nIiBhcmlhLWxhYmVsbGVkYnk9InRpdGxlIiBmaWxsPSIjMzA1YzQ2Ij4KICA8dGl0bGUgaWQ9InRpdGxlIj5Lb21hR2xpZGU8L3RpdGxlPgogIDxzdHlsZT5AbWVkaWEgKHByZWZlcnMtY29sb3Itc2NoZW1lOiBkYXJrKSB7IHN2ZyB7IGZpbGw6ICNiM2RiYmM7IH0gfTwvc3R5bGU+CiAgPGcgaWQ9InBhbmVscyIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoNTIgNykiPgogICAgPHBhdGggZD0iTTE1IDEySDM5LjVRNDMgMTIgNDIuNiAxNS41TDI5LjMgMTEyLjVRMjguOCAxMTYgMjUuMyAxMTZIMTVROCAxMTYgOCAxMDlWMTlROCAxMiAxNSAxMloiLz4KICAgIDxwYXRoIGQ9Ik00NS43IDY4LjdMNDguOCA0NlE0OS4xIDQzLjggNTAuMyA0MS45TDY3LjkgMTVRNjkuOSAxMiA3My42IDEySDExNi42UTEyMi4xIDEyIDExOC44IDE2LjRMOTcuNCA0NC44UTk1LjggNDcgOTMuMiA0OC4xWiIvPgogICAgPHBhdGggZD0iTTQ0LjMgNzguN0w3Ny45IDY0LjJRODAuOSA2Mi45IDgzIDY1LjZMMTE1LjkgMTEwLjVRMTE5LjkgMTE2IDExMy4yIDExNkg2NC43UTYwLjkgMTE2IDU4LjggMTEyLjlMNDIgODcuOVE0MC44IDg2LjEgNDEuMSA4My45TDQxLjMgODIuNFE0MS43IDc5LjggNDQuMyA3OC43WiIvPgogIDwvZz4KICA8ZyBpZD0id29yZG1hcmsiIHRyYW5zZm9ybT0idHJhbnNsYXRlKDE4LjIgMTM5KSBzY2FsZSguMDQxKSI+CiAgICA8cGF0aCBkPSJNMCA3MTRWMTRIMTQwVjI4NS4zNkwzODkuNTIgMTRINTYxLjgyTDI3NC4wNCAzMjEuNTlMNTY5LjY4IDcxNEgzOTcuNDdMMTU2LjEyIDM5Ny4xM0wxNDAgNDE0LjVWNzE0WgogICAgICBNNzkwLjA3IDcyNlE3MTguMTkgNzI2IDY2MC4yNiA2OTIuNzFRNjAyLjMzIDY1OS40MyA1NjguNTQgNjAwLjc3UTUzNC43NSA1NDIuMTIgNTM0Ljc1IDQ2Ni4wOFE1MzQuNzUgMzg5LjU3IDU2OC43MiAzMzAuNzVRNjAyLjY4IDI3MS45MyA2NjAuNzIgMjM4Ljk3UTcxOC43NiAyMDYgNzkwLjYzIDIwNlE4NjIuNzYgMjA2IDkyMC43IDIzOC45N1E5NzguNjMgMjcxLjkzIDEwMTIuNDEgMzMwLjcxUTEwNDYuMiAzODkuNDggMTA0Ni4yIDQ2Ni4wNlExMDQ2LjIgNTQyLjQzIDEwMTIuMjQgNjAwLjkzUTk3OC4yNyA2NTkuNDMgOTIwLjI0IDY5Mi43MVE4NjIuMjEgNzI2IDc5MC4wNyA3MjZaCiAgICAgIE03ODkuOTMgNjA2Ljk1UTgyMS41MyA2MDYuOTUgODQ2Ljk1IDU5MS4yOVE4NzIuMzYgNTc1LjYzIDg4Ny45NiA1NDQuMlE5MDMuNTYgNTEyLjc3IDkwMy41NiA0NjYuMDVROTAzLjU2IDQxOC45NCA4ODguMTQgMzg3LjUyUTg3Mi43MiAzNTYuMTEgODQ3LjI3IDM0MC41OFE4MjEuODIgMzI1LjA1IDc5MS4xMyAzMjUuMDVRNzYwLjQyIDMyNS4wNSA3MzQuNTEgMzQwLjU4UTcwOC41OSAzNTYuMTEgNjkyLjk5IDM4Ny41NVE2NzcuNCA0MTguOTkgNjc3LjQgNDY2LjFRNjc3LjQgNTEyLjc0IDY5Mi45OSA1NDQuMThRNzA4LjU5IDU3NS42MyA3MzQuMTUgNTkxLjI5UTc1OS43MSA2MDYuOTUgNzg5LjkzIDYwNi45NVoKICAgICAgTTEwOTQuOCA3MTRWMjE4SDEyMTcuMjZMMTIyOS4xIDI5Ny4wMkgxMjMyLjFRMTI1NC45MiAyNTIuMjUgMTI5NS40IDIyOS4xMlExMzM1Ljg4IDIwNiAxMzkwLjEyIDIwNlExNDI3LjI5IDIwNiAxNDU4LjMgMjE1LjhRMTQ4OS4zMiAyMjUuNiAxNTEzLjQyIDI0Ni40M1ExNTM3LjUxIDI2Ny4yNiAxNTUzLjM3IDMwMC44NUgxNTU2LjM3UTE1ODQuMjUgMjU2LjI4IDE2MjYuODUgMjMxLjE0UTE2NjkuNDUgMjA2IDE3MzEuMDkgMjA2UTE3OTAuNzkgMjA2IDE4MzMuMjkgMjMyLjcyUTE4NzUuNzkgMjU5LjQ0IDE4OTguNTkgMzEwLjg3UTE5MjEuMzggMzYyLjMgMTkyMS4zOCA0MzYuODdWNzE0SDE3ODIuMzhWNDQ5Ljc0UTE3ODIuMzggMzg5LjQ3IDE3NTkuMTQgMzU2LjU4UTE3MzUuOSAzMjMuNyAxNjg1LjUgMzIzLjdRMTY1Mi45IDMyMy43IDE2MjguODMgMzM4LjU0UTE2MDQuNzcgMzUzLjM4IDE1OTEuNDMgMzgxLjg4UTE1NzguMDkgNDEwLjM5IDE1NzguMDkgNDUxLjg3VjcxNEgxNDM4Ljc0VjQ0OS43NFExNDM4Ljc0IDM4OS40NyAxNDE1LjQ5IDM1Ni41OFExMzkyLjI1IDMyMy43IDEzNDEuMjMgMzIzLjdRMTMxMS4wNiAzMjMuNyAxMjg2Ljk2IDMzOS44N1ExMjYyLjg2IDM1Ni4wNSAxMjQ4LjgzIDM4NS44OVExMjM0LjggNDE1Ljc0IDEyMzQuOCA0NTguMjlWNzE0WgogICAgICBNMjE0Mi4zNSA3MjZRMjA4Mi4yOCA3MjYgMjA0My40IDcwNS45N1EyMDA0LjUyIDY4NS45MyAxOTg2LjEgNjUxLjlRMTk2Ny42OCA2MTcuODYgMTk2Ny42OCA1NzYuODZRMTk2Ny42OCA1MzEuNjYgMTk5MC45OCA0OTdRMjAxNC4yNyA0NjIuMzUgMjA2Mi4xNSA0NDIuNTRRMjExMC4wMyA0MjIuNzIgMjE4My42MiA0MjIuNzJIMjMwNy4zOFEyMzA3LjM4IDM4Ni44NiAyMjk3LjUyIDM2My43MVEyMjg3LjY1IDM0MC41NyAyMjY2Ljc4IDMyOS4yMlEyMjQ1LjkgMzE3Ljg4IDIyMTMuMjggMzE3Ljg4UTIxNzUuODYgMzE3Ljg4IDIxNDguODggMzM0LjQ3UTIxMjEuODkgMzUxLjA1IDIxMTUuODIgMzg1Ljg3SDE5ODAuMjZRMTk4NS42NCAzMzEuMTkgMjAxNi4yMyAyOTAuOTlRMjA0Ni44MSAyNTAuNzkgMjA5Ny45MSAyMjguNFEyMTQ5IDIwNiAyMjEzLjkyIDIwNlEyMjg1LjQ0IDIwNiAyMzM4LjAxIDIyOS41N1EyMzkwLjU4IDI1My4xNCAyNDE4Ljk4IDI5OC4zMlEyNDQ3LjM4IDM0My40OSAyNDQ3LjM4IDQwOVY3MTRIMjMzMS4yNEwyMzE1Ljk0IDYzNy42NkgyMzEyLjk0UTIyOTguODUgNjU5LjUgMjI4MC45MiA2NzUuOTlRMjI2Mi45OSA2OTIuNDkgMjI0MS43NyA3MDMuNVEyMjIwLjU1IDcxNC41IDIxOTUuNSA3MjAuMjVRMjE3MC40NCA3MjYgMjE0Mi4zNSA3MjZaCiAgICAgIE0yMTg2Ljc1IDYxOC4zMVEyMjEzLjAyIDYxOC4zMSAyMjMyLjk2IDYwOS42UTIyNTIuOTEgNjAwLjkgMjI2Ny4xMSA1ODUuNTZRMjI4MS4zMiA1NzAuMjIgMjI4OS44NSA1NTAuMDFRMjI5OC4zNyA1MjkuODEgMjMwMS41OSA1MDcuMTJWNTA3LjAzSDIxOTkuNjlRMjE3MC42NSA1MDcuMDMgMjE1MS45MSA1MTQuMzVRMjEzMy4xOCA1MjEuNjcgMjEyNC4zNiA1MzQuNTlRMjExNS41NCA1NDcuNTEgMjExNS41NCA1NjQuNDlRMjExNS41NCA1ODIuMTMgMjEyNC41MiA1OTQuMjJRMjEzMy40OSA2MDYuMzIgMjE0OS42MiA2MTIuMzJRMjE2NS43NiA2MTguMzEgMjE4Ni43NSA2MTguMzFaCiAgICAgIE0yODEyLjczIDcyNlEyNzE5LjUgNzI2IDI2NDcuODkgNjgxLjQ3UTI1NzYuMjcgNjM2LjkzIDI1MzYuMTUgNTU2LjU3UTI0OTYuMDQgNDc2LjIyIDI0OTYuMDQgMzY4Ljg2UTI0OTYuMDQgMjYxLjIyIDI1MzguNDkgMTc4LjU3UTI1ODAuOTQgOTUuOTMgMjY2MC4wNyA0OC45N1EyNzM5LjIgMiAyODQ4Ljk1IDJRMjk3My4zNSAyIDMwNTUuMjMgNjEuNFEzMTM3LjEyIDEyMC43OSAzMTYxLjA3IDIyNi4zSDMwMDQuODdRMjk4OS41NyAxODEuMzIgMjk1MC4xMiAxNTYuMjNRMjkxMC42NyAxMzEuMTQgMjg0OC4yNyAxMzEuMTRRMjc4MC45MiAxMzEuMTQgMjczNC4wMSAxNjAuMTdRMjY4Ny4xMSAxODkuMiAyNjYyLjg5IDI0Mi41N1EyNjM4LjY4IDI5NS45NSAyNjM4LjY4IDM2OS41MVEyNjM4LjY4IDQ0My43IDI2NjIuOTIgNDk1Ljk3UTI2ODcuMTYgNTQ4LjI0IDI3MzIuNjkgNTc1LjE2UTI3NzguMjEgNjAyLjA4IDI4NDAuNTUgNjAyLjA4UTI5MzAuNjcgNjAyLjA4IDI5NzcuMDUgNTUzLjc4UTMwMjMuNDMgNTA1LjQ4IDMwMzIuNzIgNDMwLjQ2SDI4NjMuNTRWMzI1Ljg0SDMxNzMuNDNWNzE0SDMwNDUuMDlMMzAzMy45MSA2MDUuNTJIMzAzMC45MVEzMDA4LjU5IDY0NC4wOSAyOTc2Ljc3IDY3MS4yN1EyOTQ0Ljk0IDY5OC40NSAyOTAzLjg3IDcxMi4yM1EyODYyLjc5IDcyNiAyODEyLjczIDcyNloKICAgICAgTTMyNDEuNTUgNzE0VjlIMzM4MS41NVY3MTRaCiAgICAgIE0zNDYxLjM5IDcxNFYyMThIMzYwMS4zOVY3MTRaCiAgICAgIE0zNTMxLjcxIDE1Ni42NFEzNDkzLjg0IDE1Ni42NCAzNDY5LjggMTM0LjI3UTM0NDUuNzcgMTExLjkgMzQ0NS43NyA3OC40MlEzNDQ1Ljc3IDQ0LjY4IDM0NjkuNzUgMjIuMzRRMzQ5My43MiAwIDM1MzEuNzEgMFEzNTY5Ljg3IDAgMzU5My45NSAyMi4zNFEzNjE4LjAzIDQ0LjY4IDM2MTguMDMgNzguNTVRMzYxOC4wMyAxMTEuNzkgMzU5My45NSAxMzQuMjFRMzU2OS44NyAxNTYuNjQgMzUzMS43MSAxNTYuNjRaCiAgICAgIE0zODk3LjU4IDcyNlEzODI4LjA2IDcyNiAzNzc1LjA1IDY5Mi4zNVEzNzIyLjA0IDY1OC43IDM2OTIuNCA1OTkuODZRMzY2Mi43NSA1NDEuMDIgMzY2Mi43NSA0NjUuNzVRMzY2Mi43NSAzOTAuNjEgMzY5Mi40IDMzMS44M1EzNzIyLjA0IDI3My4wNSAzNzc1LjgxIDIzOS41M1EzODI5LjU5IDIwNiAzOTAwLjY5IDIwNlEzOTU2LjkxIDIwNiAzOTk5LjAyIDIyNy4xNlE0MDQxLjEzIDI0OC4zMiA0MDY1Ljg2IDI4MC45NFY5SDQyMDUuODZWNzE0SDQwODYuNTdMNDA3Ny4xMiA2MzIuMDdINDA3NC4xMlE0MDU2LjQ3IDY2MC41NiA0MDMwLjk2IDY4MS41NVE0MDA1LjQ2IDcwMi41NCAzOTcyLjUyIDcxNC4yN1EzOTM5LjU5IDcyNiAzODk3LjU4IDcyNloKICAgICAgTTM5MzYuNjQgNjA5LjM5UTM5NzYuMzkgNjA5LjM5IDQwMDYuMiA1OTAuODhRNDAzNi4wMSA1NzIuMzcgNDA1Mi42MyA1NDAuMTFRNDA2OS4yNSA1MDcuODYgNDA2OS4yNSA0NjUuMjlRNDA2OS4yNSA0MjMuMDMgNDA1Mi42MyAzOTAuNzdRNDAzNi4wMSAzNTguNTEgNDAwNi4xMSAzNDAuMDdRMzk3Ni4yIDMyMS42NCAzOTM2LjMyIDMyMS42NFEzODk3Ljc4IDMyMS42NCAzODY3LjY2IDM0MC4xNlEzODM3LjU0IDM1OC42NyAzODIxLjA5IDM5MC45OVEzODA0LjY1IDQyMy4zMiAzODA0LjY1IDQ2NS4xOFEzODA0LjY1IDUwNy42OCAzODIxLjA4IDUzOS45N1EzODM3LjUxIDU3Mi4yNyAzODY3LjYgNTkwLjgzUTM4OTcuNjggNjA5LjM5IDM5MzYuNjQgNjA5LjM5WgogICAgICBNNDUxOC40OSA3MjZRNDQ0MS43IDcyNiA0MzgyLjgzIDY5My44MlE0MzIzLjk3IDY2MS42NCA0MjkwLjg2IDYwNC4xMVE0MjU3Ljc1IDU0Ni41NyA0MjU3Ljc1IDQ3MS4xNVE0MjU3Ljc1IDM5My40NCA0MjkwLjM2IDMzMy44M1E0MzIyLjk3IDI3NC4yMiA0MzgxLjY5IDI0MC4xMVE0NDQwLjQxIDIwNiA0NTE4LjU2IDIwNlE0NTkyLjg0IDIwNiA0NjQ5LjY3IDIzOC4xOFE0NzA2LjUgMjcwLjM2IDQ3MzguNjggMzI1Ljc1UTQ3NzAuODcgMzgxLjE1IDQ3NzAuODcgNDUyLjE2UTQ3NzAuODcgNDYyLjE2IDQ3NzAuNTUgNDc0LjYzUTQ3NzAuMjIgNDg3LjA5IDQ3NjguNTggNTAwLjQ1SDQzNTcuNDRWNDE2LjE0SDQ2MjguNjVRNDYyNS42NSAzNzEuMjQgNDU5NS4wNiAzNDQuMjRRNDU2NC40NyAzMTcuMjQgNDUxOS4xMyAzMTcuMjRRNDQ4NS4xNCAzMTcuMjQgNDQ1Ni44MyAzMzIuMzdRNDQyOC41MiAzNDcuNTEgNDQxMi4xNCAzNzguM1E0Mzk1Ljc1IDQwOS4wOCA0Mzk1Ljc1IDQ1Ni41MlY0ODUuOFE0Mzk1Ljc1IDUyMy45IDQ0MTEuMDMgNTUyLjM1UTQ0MjYuMyA1ODAuOCA0NDU0LjEgNTk2LjQ3UTQ0ODEuOTEgNjEyLjE0IDQ1MTcuMiA2MTIuMTRRNDU1Mi40NyA2MTIuMTQgNDU3Ni41MiA1OTYuNTFRNDYwMC41OCA1ODAuODggNDYxMy4zNiA1NTUuN0g0NzU2LjIyUTQ3NDEuOTQgNjAzLjYzIDQ3MDguNCA2NDIuMjFRNDY3NC44NiA2ODAuNzggNDYyNi40OSA3MDMuMzlRNDU3OC4xMyA3MjYgNDUxOC40OSA3MjZaIi8+CiAgPC9nPgo8L3N2Zz4K\" width=\"464\" height=\"372\" alt=\"KomaGlide\">\n      </a>\n      <div class=\"masthead-tools\">\n        <span id=\"offline-state\" role=\"status\" data-i18n=\"preparingLibrary\"></span>\n        <label class=\"theme-picker\" for=\"library-theme\"><span data-i18n=\"appearance\">外觀</span>\n          <select id=\"library-theme\">\n            <option value=\"system\" data-i18n=\"systemTheme\">跟隨系統</option>\n            <option value=\"light\" data-i18n=\"lightTheme\">淺色</option>\n            <option value=\"dark\" data-i18n=\"darkTheme\">深色</option>\n          </select>\n        </label>\n        <label class=\"theme-picker\" for=\"library-language\">\n          <span data-i18n=\"language\">語言</span>\n          <select id=\"library-language\"></select>\n        </label>\n      </div>\n    </div>\n  </header>\n  <main>\n    <p id=\"notice\" role=\"status\" hidden></p>\n    <section id=\"shelf\">\n      <div class=\"title-row\">\n        <h1 data-i18n=\"siteLibrary\">本站書庫</h1>\n        <a class=\"nav-action\" href=\"#storage\" data-i18n=\"storageSettings\">容量設定</a>\n      </div>\n      <div class=\"shelf-tools\">\n        <nav aria-label=\"書庫篩選\" data-i18n-label=\"libraryFilters\">\n          <a href=\"#shelf\" id=\"all-tab\" data-i18n=\"allWorks\">全部作品</a>\n          <a href=\"#favorites\" id=\"star-tab\" data-i18n=\"favorites\">收藏</a>\n          <a href=\"#export\" id=\"export-tab\" data-i18n=\"exportMode\">匯出模式</a>\n          <a href=\"#manage\" id=\"manage-tab\" data-i18n=\"manageLibrary\">管理</a>\n        </nav>\n        <span id=\"usage\"></span>\n      </div>\n      <div id=\"export-tools\" hidden>\n        <div class=\"export-actions\">\n          <button id=\"export-select-all\" type=\"button\" data-i18n=\"exportSelectAll\" disabled>全選</button>\n          <button id=\"export-prepare\" class=\"primary\" type=\"button\" data-i18n=\"exportPrepare\" disabled>準備 ZIP</button>\n          <a id=\"export-download\" class=\"nav-action primary\" data-i18n=\"exportDownload\" hidden>下載 ZIP</a>\n        </div>\n        <p id=\"export-selection\" class=\"count\" role=\"status\"></p>\n        <p class=\"count\" data-i18n=\"exportSavedOnly\">ZIP 包含已儲存的漫畫頁。</p>\n        <p id=\"export-status\" role=\"status\" hidden></p>\n      </div>\n      <div id=\"manage-tools\" hidden>\n        <div class=\"manage-selection\">\n          <button id=\"manage-select-all\" type=\"button\" data-i18n=\"exportSelectAll\" disabled>全選</button>\n          <span id=\"manage-selection\" class=\"count\" role=\"status\"></span>\n        </div>\n        <button id=\"manage-remove\" class=\"remove-action\" type=\"button\" data-i18n=\"removeSelected\" disabled>移除所選</button>\n      </div>\n      <div id=\"books\"></div>\n    </section>\n    <dialog id=\"manage-dialog\" aria-labelledby=\"manage-heading\">\n      <form id=\"manage-form\">\n        <h2 id=\"manage-heading\"></h2>\n        <div id=\"manage-title-field\">\n          <label for=\"manage-title\" data-i18n=\"itemTitle\">名稱</label>\n          <input id=\"manage-title\" type=\"text\" required>\n        </div>\n        <div id=\"manage-removal\" hidden>\n          <p data-i18n=\"removeHint\">選取章節的離線內容與收藏將從本機移除。這項操作無法復原。</p>\n          <ul id=\"manage-items\"></ul>\n        </div>\n        <p id=\"manage-error\" role=\"alert\" hidden></p>\n        <div class=\"dialog-actions\">\n          <button id=\"manage-cancel\" type=\"button\" data-i18n=\"cancelAction\">取消</button>\n          <button id=\"manage-confirm\" type=\"submit\"></button>\n        </div>\n      </form>\n    </dialog>\n    <section id=\"storage\" hidden>\n      <a class=\"back\" href=\"#shelf\" data-i18n=\"backToLibrary\">返回書庫</a>\n      <h1 data-i18n=\"storageSettings\">容量設定</h1>\n      <p id=\"storage-summary\"></p>\n      <form id=\"limit-form\">\n        <label for=\"limit\" data-i18n=\"storageLimit\">書庫容量上限（MiB）</label>\n        <div class=\"field\"><input type=\"number\" id=\"limit\" required min=\"1\" step=\"1\"><button class=\"primary\" type=\"submit\" data-i18n=\"saveLimit\">儲存上限</button></div>\n      </form>\n      <p class=\"hint\" data-i18n=\"limitHint\">收藏和一般快取共用容量。調低上限時，書庫會優先移除最久沒讀且未收藏的章節。</p>\n      <section class=\"storage-retention\" aria-labelledby=\"retention-title\">\n        <h2 id=\"retention-title\" data-i18n=\"storageProtection\">瀏覽器儲存保護</h2>\n        <p class=\"hint\" id=\"retention\" role=\"status\"></p>\n        <p class=\"hint\" data-i18n=\"storageProtectionHint\">空間不足時，瀏覽器可能清除未受保護的網站資料。</p>\n        <button id=\"request-retention\" type=\"button\" data-i18n=\"requestPersistence\">申請持久儲存</button>\n        <p class=\"hint\" id=\"retention-result\" role=\"status\"></p>\n      </section>\n    </section>\n    <section id=\"reader\" hidden>\n      <a id=\"reader-return\" class=\"back\" href=\"#shelf\" data-i18n=\"backToLibrary\">返回書庫</a>\n      <div id=\"chapter-head\"></div>\n      <div id=\"reader-tools\"></div>\n      <div id=\"pages\"></div>\n      <nav id=\"reader-end\" aria-label=\"話數導覽\" data-i18n-label=\"chapterNavigation\"></nav>\n    </section>\n    <noscript>請啟用 JavaScript 以開啟本機書庫。</noscript>\n  </main>\n</body>\n</html>\n", 'text/html');
    if (document.documentElement?.hasAttribute('data-komaglide-shelf')) return;
    if (!document.doctype) {
      document.insertBefore(document.implementation.createDocumentType('html', '', ''), document.firstChild);
    }
    const root = document.importNode(shell.documentElement, true);
    root.setAttribute('data-komaglide-shelf', '');
    if (document.documentElement) document.documentElement.replaceWith(root);
    else document.appendChild(root);
    // Notify the browser's tab UI after the imported head is connected.
    document.head.append(document.head.querySelector('link[rel="icon"]'));
    const novels = document.createElement('button');
    novels.id = 'novel-tab';
    novels.type = 'button';
    novels.className = 'nav-action';
    novels.textContent = t('novelShelf');
    novels.onclick = openNovelShelf;
    document.querySelector('.title-row').append(novels);
    mountShelf(SHELF_HASH, {
      ...getShelfEvents(),
      saveLanguage: value => write(languageKey, value),
      openNovel: openShelfNovel,
      readNovelPreferences,
      legacyView: await read(VIEW).catch(() => null),
    });
    document.getElementById('offline-state').textContent = location.host;
  }

  const notContent = 'nav,aside,footer,header,[role="navigation"],[role="banner"],[aria-hidden="true"],[hidden],.advertisement,.ads,.promo,.navigation';
  function isComicImage(img) {
    if (img.closest(notContent)) return false;
    const marker = [img.className, img.id, img.alt, img.getAttribute('role')].join(' ');
    if (/(?:^|[\s_-])(logo|banner|advertisement|advert|ads?|promo|avatar|thumbnail|icon|presentation)(?:$|[\s_-])/i.test(marker)) return false;
    const w = Number(img.getAttribute('width')), h = Number(img.getAttribute('height'));
    return !(w > 0 && h > 0 && w <= 64 && h <= 64);
  }

  const siteAdapters = [];
  function nextComic8Chapter(root, address, chapterToken) {
  if (root !== document || !root.querySelector('#nextvol')) return null;
  const site = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  const next = String(site.ni ?? '');
  if (!/^\d+(?:\.\d+|[a-z])?$/i.test(next) || next === chapterToken ||
      !(Number(site.ch) < Number(site.chs)) || typeof site.reurl !== 'function') return null;
  let url;
  try {
    url = webUrl(site.reurl('ch', next), address);
  } catch {
    return null;
  }
  if (url?.origin !== address.origin || url.pathname !== address.pathname || url.searchParams.get('ch') !== next) return null;
  const chapterUrl = new URL(address.pathname, address.origin);
  chapterUrl.searchParams.set('ch', next);
  return {url:url.href, chapterUrl:chapterUrl.href};
}

siteAdapters.push(function detect8comic(root, address) {
  const route = /^\/online\/new-(\d+)\.html$/.exec(address.pathname);
  if (address.origin !== 'https://articles.onemoreplace.tw' || !route) return null;

  const workId = route[1];
  const workLink = [...root.querySelectorAll('.view-titles a[href]')].find(link => {
    const url = webUrl(link.getAttribute('href'), address);
    return url?.origin === 'https://www.8comic.com' && url.pathname === '/html/' + workId + '.html';
  });
  if (!workLink) return null;
  const labels = [...workLink.querySelectorAll('small')].map(el => el.textContent.trim());
  const chapterLabel = labels.map(label => /^第\s*(\d+(?:\.\d+)?)\s*([集話])$/.exec(label)).find(Boolean);
  if (!chapterLabel) return null;
  const workTitle = [...workLink.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
  const chapterNumber = chapterLabel[1];
  // Split chapters can share a displayed number (ch=2a and ch=2b both say 第2集).
  const chapterToken = address.searchParams.get('ch') || chapterNumber;
  const chapterUrl = new URL(address.pathname, address.origin);
  chapterUrl.searchParams.set('ch', chapterToken);
  const chapterTitle = '第' + chapterNumber + chapterLabel[2] +
    (chapterNumber === chapterToken ? '' : '（' + chapterToken + '）');
  const declared = labels.map(label => /^\(\s*(\d+)\s*P\s*\)$/i.exec(label)).find(Boolean);
  const total = declared ? Number(declared[1]) : undefined;

  const pages = new Map();
  for (const slot of root.querySelectorAll('.pinch-zoom .comics-pic')) {
    const img = slot.querySelector(':scope > img');
    const label = slot.querySelector(':scope > b')?.textContent.trim();
    if (!img || !isComicImage(img) || !/^\d+$/.test(label || '')) continue;
    const index = Number(label);
    if (index < 1 || (total && index > total) || pages.has(index)) continue;
    // Unloaded slots reserve their page number. The capture loop waits for
    // the site's native loader to set src and finish decoding the image.
    const selected = img.currentSrc || img.getAttribute('src');
    const source = selected && comic8ImageUrl(selected, chapterUrl);
    if (selected && !source) continue;
    pages.set(index, { img, index, imageUrl: source?.href });
  }
  if (!pages.size) return null;
  // Scrolling the original numbered slot activates the site's own lazy loader.
  // Parsed continuation documents do not have a live viewport.
  function revealPage(index) {
    const slot = pages.get(index)?.img.parentElement;
    if (!slot?.isConnected) return false;
    slot.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    return true;
  }
  return {
    workId, workTitle, chapterId: workId + ':' + chapterToken, chapterTitle, chapterUrl: chapterUrl.href,
    total, entries: [...pages.values()].sort((a, b) => a.index - b.index),
    revealPage: root === document ? revealPage : undefined,
    nextChapterNavigation: nextComic8Chapter(root, address, chapterToken),
    nextPage: null, nextChapter: null,
  };
});

// The gallery publishes signed /s/ links in thumbnail batches. Only its reader
// pages publish full images. Keep those links across scans of the live document.
const ehOrigins = new Set(['https://e-hentai.org', 'https://exhentai.org']);
const ehDirectories = new WeakMap();
const ehGalleryRoute = /^\/g\/(\d+)\/([a-f0-9]+)\/?$/;
const ehReaderRoute = /^\/s\/[a-f0-9]+\/(\d+)-(\d+)$/;

function ehImageUrl(value, base) {
  const url = webUrl(value, base);
  return url?.protocol === 'https:' && url.hostname.endsWith('.hath.network') &&
    url.pathname.startsWith('/h/') ? url : null;
}

function ehReadGallery(root, address, galleryId, directory) {
  const title = root.querySelector('#gn')?.textContent.trim();
  const range = /Showing\s+([\d,]+)\s*-\s*([\d,]+)\s+of\s+([\d,]+)\s+images?/i.exec(
    root.querySelector('.gpc')?.textContent || '');
  if (!title || !range || ehGalleryRoute.exec(address.pathname)?.[1] !== galleryId) return null;
  const [first, last, total] = range.slice(1).map(n => Number(n.replaceAll(',', '')));
  const batch = Number(address.searchParams.get('p') || 0);
  if (!Number.isSafeInteger(total) || first < 1 || last < first || last > total ||
      !Number.isSafeInteger(batch) || batch < 0) return null;
  const perBatch = batch === 0 ? last : (first - 1) / batch;
  if (!Number.isSafeInteger(perBatch) || perBatch < 1 || first !== batch * perBatch + 1) return null;

  for (const link of root.querySelectorAll('#gdt a[href]')) {
    const url = webUrl(link.getAttribute('href'), address);
    const route = url?.origin === address.origin && ehReaderRoute.exec(url.pathname);
    if (route && route[1] === galleryId && +route[2] >= first && +route[2] <= last) {
      directory.links.set(+route[2], url.href);
    }
  }
  directory.perBatch = perBatch;
  const subtitle = root.querySelector('#gj')?.textContent.trim();
  directory.subtitle = subtitle && subtitle !== title ? subtitle : '';
  return {title, total, index:first};
}

function ehReadImage(root, address, galleryId) {
  const route = ehReaderRoute.exec(address.pathname);
  const index = Number(route?.[2]);
  const counter = /^(\d+)\s*\/\s*(\d+)$/.exec(root.querySelector('#i2 .sn div')?.textContent.trim() || '');
  const total = Number(counter?.[2]);
  if (route?.[1] !== galleryId || !counter || +counter[1] !== index || index < 1 || index > total) return null;
  const img = root.querySelector('#i3 img#img');
  const url = ehImageUrl(img?.getAttribute('src'), address);
  const title = root.querySelector('#i1 h1')?.textContent.trim();
  return title ? {title, total, index, entry:url ? {index, img, imageUrl:url.href} : null} : null;
}

siteAdapters.push(function detectEHentai(root, address) {
  if (!ehOrigins.has(address.origin)) return null;
  const gallery = ehGalleryRoute.exec(address.pathname);
  const reader = ehReaderRoute.exec(address.pathname);
  if (!gallery && !reader) return null;
  const galleryUrl = gallery ? new URL(address) : webUrl(root.querySelector('.sb a[href*="/g/"]')?.getAttribute('href'), address);
  const id = galleryUrl && ehGalleryRoute.exec(galleryUrl.pathname)?.[1];
  if (!id || galleryUrl.origin !== address.origin || (reader && reader[1] !== id)) return null;
  galleryUrl.search = galleryUrl.hash = '';
  let directory = ehDirectories.get(root);
  if (directory?.gallery !== galleryUrl.href) {
    directory = {gallery:galleryUrl.href, links:new Map(), batches:new WeakMap(), perBatch:0};
    ehDirectories.set(root, directory);
  }
  const data = gallery ? ehReadGallery(root, address, id, directory) : ehReadImage(root, address, id);
  if (!data) return null;
  async function readBatch(batch, signal) {
    const url = new URL(galleryUrl);
    if (batch) url.searchParams.set('p', batch);
    const parsed = await fetchDocument(url.href, signal);
    if (parsed.address.origin !== address.origin || parsed.address.pathname !== galleryUrl.pathname ||
        !ehReadGallery(parsed.root, parsed.address, id, directory)) throw new Error(t('galleryFailed'));
  }
  function loadBatch(batch, signal) {
    let pending = directory.batches.get(signal);
    if (!pending) {
      pending = new Map();
      directory.batches.set(signal, pending);
    }
    if (!pending.has(batch)) pending.set(batch, readBatch(batch, signal).finally(() => pending.delete(batch)));
    return pending.get(batch);
  }
  async function resolvePage(index, signal) {
    if (!directory.links.has(index)) {
      // Direct image URLs have no directory information until the first lookup.
      if (!directory.perBatch) await loadBatch(0, signal);
      if (!directory.links.has(index)) await loadBatch(Math.floor((index - 1) / directory.perBatch), signal);
    }
    const url = directory.links.get(index);
    if (!url) return null;
    const parsed = await fetchDocument(url, signal);
    if (parsed.address.origin !== address.origin) return null;
    const page = ehReadImage(parsed.root, parsed.address, id);
    return page?.index === index ? page.entry : null;
  }
  return {workId:id, workTitle:data.title, chapterId:id, chapterTitle:data.title, chapterUrl:galleryUrl.href,
    chapterSubtitle:directory.subtitle,
    async loadChapterSubtitle(signal) {
      if (directory.subtitle === undefined) await loadBatch(0, signal);
      return directory.subtitle;
    },
    entries:data.entry ? [data.entry] : [], total:data.total, startIndex:data.index, pageSelected:Boolean(reader),
    resolvePage, parallelPages:true,
    pageLabelSelector:'#i2 .sn div', nextPage:null, nextChapter:null};
});

const hitomiOrigin = 'https://hitomi.la';
const hitomiAssets = 'https://ltn.gold-usergeneratedcontent.net';
const hitomiReaderRoute = /^\/reader\/([1-9]\d*)\.html$/;
const hitomiGalleryRoute = /^\/(?:galleries\/|(?:[^/]+\/)+[^/]+-)([1-9]\d*)\.html$/;
const hitomiHash = /^[a-f0-9]{64}$/;
let hitomiGallery;
let hitomiRouting;

function hitomiAsset(path) {
  return runSiteRequest(async () => {
    const response = await fetch(hitomiAssets + path, {
      credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15_000)
    });
    if (!response.ok) throw new Error('Hitomi HTTP ' + response.status);
    return response.text();
  });
}

function prepareHitomi(root, address, schedule) {
  if (address.origin !== hitomiOrigin) return;
  const reader = hitomiReaderRoute.exec(address.pathname);
  const route = reader || hitomiGalleryRoute.exec(address.pathname);
  if (!route) return;
  const id = route[1];
  const metadataPath = '/galleries/' + id + '.js';
  if (!reader && address.pathname !== '/galleries/' + id + '.html') {
    // Category names can change. Confirm that this document describes the same gallery.
    const matchingAsset = [...root.querySelectorAll('script[src*="/galleries/"]')].some(script =>
      webUrl(script.getAttribute('src'), address)?.href === hitomiAssets + metadataPath);
    const matchingReader = [...root.querySelectorAll('.gallery a[href*="/reader/"]')].some(anchor => {
      const url = webUrl(anchor.getAttribute('href'), address);
      return url?.origin === address.origin && hitomiReaderRoute.exec(url.pathname)?.[1] === id;
    });
    if (!matchingAsset && !matchingReader) return;
  }
  void hitomiAsset(metadataPath).then(source => {
    // The published asset wraps a JSON object in a script assignment.
    const payload = /^\s*var\s+galleryinfo\s*=\s*(\{[\s\S]*\})\s*;?\s*$/.exec(source);
    if (!payload) return;
    const data = JSON.parse(payload[1]);
    if (String(data.id) !== id || data.blocked || !Array.isArray(data.files) || !data.files.length ||
        !data.files.every(file => typeof file?.hash === 'string' && hitomiHash.test(file.hash))) return;
    const title = (data.language === 'japanese' && data.japanese_title) || data.title;
    if (typeof title !== 'string' || !title.trim()) return;
    const gallery = webUrl(data.galleryurl, hitomiOrigin);
    const chapterUrl = gallery?.origin === hitomiOrigin && hitomiGalleryRoute.exec(gallery.pathname)?.[1] === id
      ? hitomiOrigin + gallery.pathname : hitomiOrigin + '/galleries/' + id + '.html';
    hitomiGallery = {id, title: title.trim(), chapterUrl, hashes: data.files.map(file => file.hash)};
    schedule();
  }).catch(error => console.warn('[KomaGlide]', error.message));
}

function hitomiReadRouting() {
  if (hitomiRouting?.expires > Date.now()) return hitomiRouting.task;
  const task = hitomiAsset('/gg.js').then(source => {
    // Read the CDN routing table as data. The site rotates the path prefix.
    const bucket = /\bb:\s*['"](\d+)\/['"]/.exec(source)?.[1];
    const table = /\bvar\s+o\s*=\s*([01]);\s*switch\s*\(g\)\s*\{([\s\S]*?)\}\s*return\s+o\s*;/.exec(source);
    const group = /^\s*((?:case\s+\d+:\s*)+)o\s*=\s*([01]);\s*break\s*;\s*$/.exec(table?.[2] || '');
    if (!bucket || !table || !group) throw new Error(t('imageReadFailed'));
    const overrides = new Set([...group[1].matchAll(/case\s+(\d+):/g)].map(match => Number(match[1])));
    return {bucket, overrides, standard: Number(table[1]) + 1, alternate: Number(group[2]) + 1};
  }).catch(error => {
    if (hitomiRouting?.task === task) hitomiRouting = undefined;
    throw error;
  });
  hitomiRouting = {task, expires: Date.now() + 60_000};
  return task;
}

siteAdapters.push(function detectHitomi(root, address) {
  if (address.origin !== hitomiOrigin || !hitomiGallery) return null;
  const reader = hitomiReaderRoute.exec(address.pathname);
  const route = reader || hitomiGalleryRoute.exec(address.pathname);
  const {id, title, chapterUrl, hashes} = hitomiGallery;
  if (route?.[1] !== id) return null;
  const total = hashes.length;
  const requested = reader ? Number(/^#(\d+)(?:-\d*)?$/.exec(address.hash)?.[1]) : 1;
  const startIndex = requested >= 1 && requested <= total ? requested : 1;
  const entries = [];
  if (reader) {
    const visibleIndices = [startIndex, startIndex + 1];
    for (const img of root.querySelectorAll('#comicImages img.lillie, #mobileImages img.lillie')) {
      const url = webUrl(img.currentSrc || img.getAttribute('src'), address);
      if (url?.protocol !== 'https:' || !/^[aw][12]\.gold-usergeneratedcontent\.net$/.test(url.host)) continue;
      const hash = /\/([a-f0-9]{64})\.(?:avif|webp)$/.exec(url.pathname)?.[1];
      const index = visibleIndices.find(n => hash && hashes[n - 1] === hash && !entries.some(entry => entry.index === n));
      if (index) entries.push({img, index, imageUrl: url.href});
    }
  }

  async function resolvePage(index, signal) {
    if (!Number.isSafeInteger(index) || index < 1 || index > total) return null;
    signal.throwIfAborted();
    const {bucket, overrides, standard, alternate} = await hitomiReadRouting();
    signal.throwIfAborted();
    const hash = hashes[index - 1];
    const shard = parseInt(hash.slice(-1) + hash.slice(-3, -1), 16);
    const host = overrides.has(shard) ? alternate : standard;
    return {img: root.createElement('img'), index,
      imageUrl: 'https://w' + host + '.gold-usergeneratedcontent.net/' + bucket + '/' + shard + '/' + hash + '.webp'};
  }

  return {workId: id, workTitle: title, chapterId: id, chapterTitle: title, chapterUrl, entries, total, startIndex,
    pageSelected: requested >= 1 && requested <= total && Boolean(reader),
    resolvePage, parallelPages: true, nextPage: null, nextChapter: null};
});

// The native pager reuses its main image. Scroll mode also appends captioned images.
const manhuaguiImages = new WeakMap();
const manhuaguiOrigins = new Set(['https://tw.manhuagui.com', 'https://m.manhuagui.com']);
const manhuaguiRoute = /^\/comic\/(\d+)\/(\d+)\.html$/;
const mobileManhuaguiConfig = new WeakMap();

function readMobileManhuaguiConfig(root, site) {
  if (mobileManhuaguiConfig.has(root)) return mobileManhuaguiConfig.get(root);
  // The mobile reader keeps its settings inside SMH.reader. Read the inline
  // argument as data. The site's dictionary decoder does not execute the packer.
  const alphabet = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const script of root.querySelectorAll('script:not([src])')) {
    const source = script.textContent;
    if (source.length > 128_000 || !source.includes('function(p,a,c,k,e,d)')) continue;
    const packet = /\}\('([^']*)',(\d{1,2}),(\d{1,4}),'([^']*)'\[/.exec(source);
    if (!packet) continue;
    const [, packed, base, count, dictionary] = packet;
    const radix = Number(base);
    if (radix < 2 || radix > alphabet.length) continue;
    try {
      const unpacked = dictionary.includes('|') ? dictionary : site.LZString?.decompressFromBase64(dictionary);
      const words = unpacked?.split('|');
      if (words?.length !== Number(count)) continue;
      const data = packed.replace(/\b[0-9a-zA-Z]+\b/g, token => {
        let index = 0;
        for (const char of token) {
          const digit = alphabet.indexOf(char);
          if (digit >= radix) return token;
          index = index * radix + digit;
          if (index >= words.length) return token;
        }
        return words[index] || token;
      });
      const json = /^SMH\.reader\((\{[\s\S]*\})\)\.preInit\(\);?$/.exec(data)?.[1];
      if (!json) continue;
      const {bookId, chapterId, nextId} = JSON.parse(json);
      const config = {bookId, chapterId, nextId};
      mobileManhuaguiConfig.set(root, config);
      return config;
    } catch {
      // An unrecognized packet should not affect normal reading.
    }
  }
  return null;
}

function nextManhuaguiChapter(root, address, workId, chapterId, mobile) {
  const site = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  const config = mobile ? readMobileManhuaguiConfig(root, site) : site.cInfo;
  const book = mobile ? config?.bookId : config?.bid;
  const chapter = mobile ? config?.chapterId : config?.cid;
  const next = Number(config?.nextId);
  if (String(book) !== workId || String(chapter) !== chapterId ||
      !Number.isSafeInteger(next) || next <= 0 || String(next) === chapterId) return null;
  const chapterUrl = new URL('/comic/' + workId + '/' + next + '.html', address).href;
  return {url:chapterUrl, chapterUrl};
}

function manhuaguiImageUrl(value, base) {
  const url = webUrl(value, base);
  return url && /^https:\/\/[a-z0-9-]+\.hamreus\.com$/i.test(url.origin) &&
    /\.(?:webp|jpe?g|png|gif|avif)$/i.test(url.pathname) ? url : null;
}

function manhuaguiLoadedEntry(img, index, address) {
  if (!img?.complete || img.naturalWidth <= 2 || img.naturalHeight <= 2) return null;
  const url = manhuaguiImageUrl(img.currentSrc, address);
  if (!url || url.href !== webUrl(img.getAttribute('src'), address)?.href) return null;
  return {index, img, imageUrl:url.href};
}

function manhuaguiCurrentEntry(box, img, index, address) {
  const entry = manhuaguiLoadedEntry(img, index, address);
  if (!entry) return null;
  const previous = manhuaguiImages.get(box);
  if (previous?.imageUrl === entry.imageUrl && previous.index !== index) return null;
  manhuaguiImages.set(box, entry);
  return entry;
}

function waitForManhuaguiPage(box, counter, index, signal, currentPage, selectPage) {
  const before = currentPage();
  if (before?.index === index) return before;
  return new Promise(resolve => {
    function finish(result) {
      clearTimeout(timer);
      observer.disconnect();
      box.removeEventListener('load', check, true);
      signal.removeEventListener('abort', cancel);
      resolve(result);
    }
    function check() {
      const entry = currentPage();
      if (entry?.index === index) finish(entry);
    }
    const cancel = () => finish(null);
    const observer = new MutationObserver(check);
    const timer = setTimeout(cancel, 15_000);
    observer.observe(box, {subtree:true, childList:true, attributes:true, attributeFilter:['src','srcset']});
    observer.observe(counter, {subtree:true, childList:true, characterData:true});
    box.addEventListener('load', check, true);
    signal.addEventListener('abort', cancel, {once:true});
    selectPage();
    check();
  });
}

const manhuaguiPageChoices = new WeakMap();
const manhuaguiObservedSelectors = new WeakSet();

function manhuaguiPageChoice(pager, page, explicit) {
  const previous = manhuaguiPageChoices.get(pager);
  if (previous?.generated === page || previous?.page === page && previous.explicit) return previous;
  const choice = {page, explicit};
  manhuaguiPageChoices.set(pager, choice);
  return choice;
}

function detectMobileManhuagui(root, address, workId, chapterId) {
  const heading = root.querySelector('#mangaTitle');
  const work = heading?.querySelector('a[href]');
  const workUrl = webUrl(work?.getAttribute('href'), address);
  const workTitle = work?.textContent.trim();
  const chapterTitle = heading?.textContent.trim().slice(workTitle?.length).trim();
  const counter = root.querySelector('.manga-page #pageNo');
  const box = root.querySelector('#manga');
  const total = Number(/^\s*\d+\s*\/\s*(\d+)\s*P\s*$/i.exec(counter?.parentElement.textContent || '')?.[1]);
  if (workUrl?.origin !== address.origin || workUrl.pathname !== '/comic/' + workId + '/' || !workTitle || !chapterTitle ||
      !box || !Number.isSafeInteger(total) || total < 1) return null;

  const hashPage = () => Number(new URLSearchParams(location.hash.slice(1)).get('p') || 1);
  const hashIndex = hashPage();
  const validIndex = Number.isSafeInteger(hashIndex) && hashIndex >= 1 && hashIndex <= total;
  const choice = manhuaguiPageChoice(box, validIndex ? hashIndex : 1,
    validIndex && new URLSearchParams(address.hash.slice(1)).has('p'));
  function currentPage() {
    const index = Number(counter.textContent.trim());
    if (index !== hashPage() || !Number.isSafeInteger(index) || index < 1 || index > total) return null;
    return manhuaguiCurrentEntry(box, box.querySelector(':scope > img'), index, address);
  }
  function resolvePage(index, signal) {
    if (signal.aborted || !box.isConnected || !Number.isSafeInteger(index) ||
        index < 1 || index > total || location.pathname !== address.pathname) return null;
    return waitForManhuaguiPage(box, counter, index, signal, currentPage, () => {
      if (hashPage() === index) return;
      const native = manhuaguiPageChoices.get(box);
      if (native) native.generated = index;
      const oldURL = location.href;
      const url = new URL(oldURL);
      url.hash = 'p=' + index;
      // Let the site's own pager load that image without adding a history
      // entry for each page buffered by the reader.
      history.replaceState(history.state, '', url.href);
      window.dispatchEvent(new HashChangeEvent('hashchange', {oldURL, newURL:url.href}));
    });
  }

  const entry = currentPage();
  return {workId, workTitle, chapterId, chapterTitle, chapterUrl:address.origin + address.pathname,
    total, entries:entry ? [entry] : [], startIndex:choice.page, pageSelected:choice.explicit,
    pageLabelSelector:'#pageNo', resolvePage, nextPage:null, nextChapter:null,
    nextChapterNavigation:nextManhuaguiChapter(root, address, workId, chapterId, true)};
}

siteAdapters.push(function detectManhuagui(root, address) {
  const route = manhuaguiRoute.exec(address.pathname);
  if (!manhuaguiOrigins.has(address.origin) || !route || root !== document) return null;
  const [, workId, chapterId] = route;
  if (address.hostname === 'm.manhuagui.com') return detectMobileManhuagui(root, address, workId, chapterId);
  const work = root.querySelector('.title h1 a[href]');
  const workUrl = webUrl(work?.getAttribute('href'), address);
  const workTitle = work?.textContent.trim();
  const chapterTitle = root.querySelector('.title h2')?.textContent.trim();
  if (workUrl?.origin !== address.origin || workUrl.pathname !== '/comic/' + workId + '/' || !workTitle || !chapterTitle) return null;

  const select = root.querySelector('select#pageSelect');
  const counter = root.querySelector('.title #page');
  const box = root.querySelector('#mangaBox');
  const total = select?.options.length;
  if (!box || !counter || !total || ![...select.options].every((option, i) => option.value === String(i + 1))) return null;
  if (!manhuaguiObservedSelectors.has(select)) {
    select.addEventListener('change', event => {
      if (event.isTrusted) manhuaguiPageChoices.set(select, {page: Number(select.value), explicit: true});
    });
    manhuaguiObservedSelectors.add(select);
  }
  const selected = Number(select.value) || 1;
  const hash = Number(new URLSearchParams(address.hash.slice(1)).get('p'));
  const hasSelectedHash = Number.isSafeInteger(hash) && hash >= 1 && hash <= total;
  const choice = manhuaguiPageChoice(select, hasSelectedHash ? hash : selected, hasSelectedHash || selected > 1);

  function currentPage() {
    const index = Number(counter.textContent.trim());
    if (!Number.isInteger(index) || index < 1 || index > total || select.value !== String(index)) return null;
    return manhuaguiCurrentEntry(box, box.querySelector('img#mangaFile'), index, address);
  }

  function resolvePage(index, signal) {
    if (signal.aborted || !select.isConnected || !select.options[index - 1] || location.pathname !== address.pathname) return null;
    return waitForManhuaguiPage(box, counter, index, signal, currentPage, () => {
      const native = manhuaguiPageChoices.get(select);
      if (native) native.generated = index;
      select.value = String(index);
      select.dispatchEvent(new Event('change', {bubbles: true}));
    });
  }

  const native = currentPage();
  const entries = new Map();
  if (native) entries.set(native.index, native);
  // The site puts each scroll page number BELOW its image. Filenames may skip
  // numbers after a double-page spread, and the native select can remain at 1.
  const pageLabelSelector = '#mangaMoreBox > p.img_info';
  for (const label of root.querySelectorAll(pageLabelSelector)) {
    const img = label.previousElementSibling;
    if (!img?.matches('img[data-tag="mangaFile"]')) continue;
    const number = /^\s*\(\s*(\d+)\s*\/\s*(\d+)\s*\)\s*$/.exec(label.textContent);
    if (!number || Number(number[2]) !== total) continue;
    const index = Number(number[1]);
    if (index < 1 || index > total || entries.has(index)) continue;
    const entry = manhuaguiLoadedEntry(img, index, address);
    if (entry) entries.set(index, entry);
  }
  return {workId, workTitle, chapterId, chapterTitle, chapterUrl: address.origin + address.pathname,
    total, entries: [...entries.values()], startIndex: choice.page, pageSelected: choice.explicit,
    pageLabelSelector, resolvePage, nextPage: null, nextChapter: null,
    nextChapterNavigation:nextManhuaguiChapter(root, address, workId, chapterId, false)};
});

const manhuapiChapterRoute = /^\/chapter\/([1-9]\d*)\.html$/;

function manhuapiSite(address) {
  return /^(?:www\.)?amanhuapi\.net$/.test(address.host);
}

function manhuapiImageUrl(value, address) {
  const url = webUrl(value, address);
  return url?.origin === 'https://manhuapi.dwdghg.com' &&
    /^\/tupian\/images\/comic\/\d+\/\d+\/[^/]+\.(?:avif|webp|jpe?g|png|gif)$/i.test(url.pathname) ? url : null;
}

siteAdapters.push(function detectManhuapi(root, address) {
  const chapterId = manhuapiChapterRoute.exec(address.pathname)?.[1];
  if (!chapterId || !manhuapiSite(address)) return null;
  const book = root.querySelector('a#bookname[href]');
  const bookUrl = webUrl(book?.getAttribute('href'), address);
  const workId = bookUrl?.origin === address.origin && /^\/manhua\/([1-9]\d*)\.html$/.exec(bookUrl.pathname)?.[1];
  const workTitle = book?.textContent.trim();
  const title = root.querySelector('.mh_cont.title h1')?.textContent.trim()
    .replace(/\s*[（(]\s*\d+(?:\s*\/\s*\d+)?\s*[）)]$/, '').trim();
  if (!workId || !workTitle || !title) return null;
  const chapterTitle = title.startsWith(workTitle + ' ') ? title.slice(workTitle.length).trim() : title;
  const select = root.querySelector('.page select[name="titleselect"]');
  const total = select?.options.length;
  if (!total) return null;

  const page = new URLSearchParams(address.hash.slice(1) || address.search).get('p');
  const requested = Number(page || 1);
  const startIndex = Number.isSafeInteger(requested) && requested > 0 ? Math.min(requested, total) : 1;
  const nativeImage = root.querySelector('.mh_list > p img');
  const currentUrl = manhuapiImageUrl(nativeImage?.currentSrc || nativeImage?.getAttribute('src'), address);
  const placeholder = document.createElement('img');
  const entries = [];
  for (const option of select.options) {
    const index = entries.length + 1;
    const pageUrl = webUrl(option.getAttribute('value'), address);
    const image = manhuapiImageUrl(option.getAttribute('jhc-data'), address);
    if (pageUrl?.origin !== address.origin || pageUrl.pathname !== address.pathname ||
        pageUrl.searchParams.get('p') !== String(index) || !image) return null;
    const img = index === startIndex && currentUrl?.href === image.href ? nativeImage : placeholder;
    entries.push({img, index, imageUrl: image.href});
  }

  const next = [...select.parentElement.querySelectorAll('a[href]')].find(a => /^下一[章話话]$/.test(a.textContent.trim()));
  const nextUrl = webUrl(next?.getAttribute('href'), address);
  const nextId = nextUrl?.origin === address.origin && manhuapiChapterRoute.exec(nextUrl.pathname)?.[1];
  return {workId, workTitle, chapterId, chapterTitle, chapterUrl: address.origin + address.pathname, entries, total, startIndex,
    pageSelected: page !== null && Number.isSafeInteger(requested) && requested >= 1 && requested <= total,
    parallelPages: true, nextPage: null, nextChapter: nextId && nextId !== chapterId ? nextUrl.href : null};
});

const nhOrigin = 'https://nhentai.net';
const nhRoute = /^\/g\/([1-9]\d*)(?:\/([1-9]\d*))?\/?$/;
const nhPageLabel = '.reader-pagination .page-number';
const nhRequestSpacing = 1200;
const nhDefaultCooldown = 30_000;
const nhRequestTimeKey = PREFIX + 'nhentai-next-request';
let nhNextRequestAt = 0;
let nhDocumentQueue = Promise.resolve();

async function nhWaitForRequest(signal) {
  signal.throwIfAborted();
  while (nhNextRequestAt > Date.now()) {
    await waitForDelay(Math.min(nhNextRequestAt - Date.now(), 2_147_483_647), signal);
    signal.throwIfAborted();
  }
}
async function nhSetRequestTime(time) {
  nhNextRequestAt = time;
  await write(nhRequestTimeKey, time).catch(() => {});
}

function nhFetchDocument(url, signal) {
  // Reader HTML is paced across tabs. Images use the site's parallel limit.
  const task = nhDocumentQueue.then(() => withSiteLock('komaglide-nhentai-document', signal, async () => {
    const saved = await read(nhRequestTimeKey).catch(() => null);
    if (Number.isFinite(saved)) nhNextRequestAt = Math.max(nhNextRequestAt, saved);
    for (let attempt = 0; ; attempt++) {
      await nhWaitForRequest(signal);
      try {
        return await runSiteRequest(async () => {
          await nhSetRequestTime(Date.now() + nhRequestSpacing);
          return readDocument(url, signal);
        }, signal);
      } catch (error) {
        if (error.status !== 429) throw error;
        const now = Date.now();
        const retryAt = /^\d+$/.test(error.retryAfter)
          ? now + Number(error.retryAfter) * 1000 : Date.parse(error.retryAfter);
        await nhSetRequestTime(Math.max(nhNextRequestAt, Number.isFinite(retryAt) ? retryAt : now + nhDefaultCooldown));
        if (attempt > 0) throw error;
      }
    }
  }));
  nhDocumentQueue = task.catch(() => {});
  return task;
}

function nhImageUrl(value, address, index) {
  const url = webUrl(value, address);
  if (!url || !/^https:\/\/i\d*\.nhentai\.net$/.test(url.origin)) return null;
  const image = /^\/galleries\/[1-9]\d*\/([1-9]\d*)\.(?:jpe?g|png|webp|gif|avif)$/i.exec(url.pathname);
  return image?.[1] === String(index) ? url : null;
}

function nhReadPage(root, address) {
  const route = nhRoute.exec(address.pathname);
  const index = Number(route?.[2]);
  const label = root.querySelector(nhPageLabel);
  const total = Number(label?.querySelector('.num-pages')?.textContent);
  const title = /^(.*?)\s+-\s+Page\s+(\d+)\s+»\s+nhentai$/is.exec(
    root.querySelector('title')?.textContent.trim() || '');
  if (!title?.[1].trim() || +title[2] !== index ||
      Number(label?.querySelector('.current')?.textContent) !== index ||
      !Number.isSafeInteger(total) || index < 1 || index > total) return null;
  const img = root.querySelector('#image-container img');
  const url = nhImageUrl(img?.getAttribute('src'), address, index);
  return {title:title[1].trim(), total, index, entry:url ? {index, img, imageUrl:url.href} : null};
}

siteAdapters.push(function detectNhentai(root, address) {
  if (address.origin !== nhOrigin) return null;
  const route = nhRoute.exec(address.pathname);
  if (!route) return null;
  const [, id, page] = route;
  const chapterUrl = nhOrigin + '/g/' + id + '/';
  let data;
  if (page) {
    data = nhReadPage(root, address);
  } else {
    const heading = root.querySelector('#info h1.title');
    const pages = [...root.querySelectorAll('#info #tags .tag-container')]
      .map(node => /^Pages:\s*(\d+)$/i.exec(node.textContent.trim()))
      .find(Boolean);
    const total = Number(pages?.[1]);
    if (!heading || !Number.isSafeInteger(total) || total < 1) return null;
    const title = root.querySelector('title')?.textContent.replace(/\s+»\s+nhentai\s*$/i, '').trim() ||
      heading.textContent.trim();
    if (title) data = {title, total, index:1};
  }
  if (!data) return null;

  async function resolvePage(index, signal) {
    if (!Number.isSafeInteger(index) || index < 1 || index > data.total) return null;
    const url = new URL(index + '/', chapterUrl);
    const {root, address} = await nhFetchDocument(url.href, signal);
    const target = nhRoute.exec(address.pathname);
    if (address.origin !== nhOrigin || target?.[1] !== id || target[2] !== String(index)) return null;
    const resolved = nhReadPage(root, address);
    return resolved?.total === data.total ? resolved.entry : null;
  }

  return {workId:id, workTitle:data.title, chapterId:id, chapterTitle:data.title, chapterUrl,
    entries:data.entry ? [data.entry] : [], total:data.total, startIndex:data.index, pageSelected:Boolean(page),
    resolvePage, parallelPages:true, defaultParallelPreload:3, pageLabelSelector:nhPageLabel,
    nextPage:null, nextChapter:null};
});

siteAdapters.push(function detectPepper(root, address) {
  const episode = address.pathname.match(/^\/([^/]+)\/webcomic\/(ep\d+_[^/]+?)(?:__(?:hd|sbs))?\.html$/i);
  if (!episode) return null;
  const images = [...root.querySelectorAll('.webcomic-page img, #comicpage img')];
  const entries = [];
  for (const img of images) {
    if (!isComicImage(img) || /^(header|footer|credits)$/i.test(img.alt.trim())) continue;
    const number = (img.getAttribute('src') || img.dataset.src || '').match(/_E\d+P(\d+)(?:[^\d/]*)\.(?:jpe?g|webp|png)(?:[?#]|$)/i)
      || img.alt.match(/\bpage\s+(\d+)\s*$/i);
    const index = Number(number?.[1]);
    if (index > 0 && !entries.some(e => e.index === index)) entries.push({index, img});
  }
  if (!entries.length) return null;
  const chapterId = '/' + episode[1] + '/webcomic/' + episode[2] + '.html';
  const chapterTitle = (root.querySelector('h1')?.textContent || (root.querySelector('title')?.textContent || '')).replace(/\s+[-–|]\s+Pepper\s*&\s*Carrot.*$/i, '').trim();
  return {chapterId, chapterTitle, chapterUrl: address.origin + chapterId,
    workId: 'pepper-and-carrot', workTitle: 'Pepper&Carrot', entries,
    total: Math.max(...entries.map(e => e.index))};
});

siteAdapters.push(function detectGeneric(root, address) {
  const area = root.querySelector('[data-comic-pages], #comic, .comic-pages, #comic-pages, [itemtype$="/ComicStory"] [itemprop="image"]');
  if (!area) return null;
  const images = (area.matches('img') ? [area] : [...area.querySelectorAll('img')]).filter(isComicImage);
  if (!images.length) return null;
  const title = root.querySelector('[data-comic-title], #ctitle, h1')?.textContent.trim() ||
    root.querySelector('meta[property="og:title"]')?.content || (root.querySelector('title')?.textContent || '').trim();
  if (!title) return null;
  const series = root.querySelector('[data-comic-work], [itemtype$="/ComicSeries"] [itemprop="name"]');
  const workTitle = (series?.getAttribute('data-comic-work') || series?.getAttribute('content') || series?.textContent || '').trim();
  const declared = webUrl(root.querySelector('link[rel="canonical"]')?.getAttribute('href'), address) ||
    webUrl(root.querySelector('meta[property="og:url"]')?.content, address);
  const url = declared?.origin === address.origin ? declared : new URL(address);
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
  }
  return {chapterId: url.pathname + url.search, chapterUrl: url.href, chapterTitle: title,
    workId: workTitle, workTitle, total: images.length, entries: images.map((img, i) => ({
      img, index: i + 1, lazyImageUrl: img.dataset.src || img.dataset.lazySrc
    }))};
});

  function mountNovelReader(document, window, source) {
  'use strict';
  const {chapters, workTitle, loadChapter, initialChapter, close, signal} = source;
  let partialCatalog = Boolean(source.partialCatalog);
  const key = source.storageKey;
  const $ = id => document.getElementById(id);
  const reader = $('reader');
  const contents = $('contents');
  const mobileToc = $('mobile-toc');
  const chapterSearch = $('chapter-search');
  const locateChapter = $('locate-chapter');
  const sidebar = $('chapter-sidebar');
  const sidebarToggle = $('sidebar-toggle');
  $('work-source').textContent = source.siteName;
  $('work-title').textContent = workTitle;
  $('header-work').textContent = workTitle;
  let chapterCount = (partialCatalog ? '已存 ' : '全 ') + chapters.length + ' 章';
  $('chapter-count').textContent = chapterCount;
  $('contents-title').textContent = workTitle + ' · 目錄';
  if (close) {
    $('reader-close').hidden = false;
    if (source.closeLabel) $('reader-close').textContent = source.closeLabel;
    $('reader-close').onclick = close;
  }
  function readLocal(name) {
    try { return JSON.parse(window.localStorage.getItem(name)); }
    catch { return null; }
  }
  const saved = readLocal(key);
  const state = {chapter: saved?.chapter, anchor: saved?.anchor};
  // Older versions kept preferences in the work bookmark. Only migrate valid
  // choices, leaving automatic defaults (such as tablet type size) responsive.
  const preferencesKey = 'komaglide.novel.preferences.v1';
  const shared = source.preferences ?? readLocal(preferencesKey);
  const storedPreferences = shared ?? saved ?? {};
  const preferences = {};
  function saveLocalPreferences() {
    try { window.localStorage.setItem(preferencesKey, JSON.stringify(preferences)); }
    catch { /* The userscript manager can still save across sites. */ }
  }
  function savePreferences() {
    saveLocalPreferences();
    source.savePreferences?.(preferences);
  }
  const chapterProgressKey = id => key + '.progress.' + encodeURIComponent(id);
  function savedPosition(id) {
    if (state.chapter === id && state.anchor) return state.anchor;
    return readLocal(chapterProgressKey(id));
  }
  // Preserve the previous single-chapter bookmark when opening another chapter after an update.
  if (typeof state.chapter === 'string' && state.anchor) {
    try {
      const oldKey = chapterProgressKey(state.chapter);
      if (window.localStorage.getItem(oldKey) === null) window.localStorage.setItem(oldKey, JSON.stringify(state.anchor));
    } catch { /* Storage can be unavailable. */ }
  }
  const initial = chapters.findIndex(chapter => chapter.id === state.chapter);
  const entry = chapters.findIndex(chapter => chapter.id === initialChapter);
  let current = -1;
  let loading = false;
  const prose = $('prose');
  const paged = () => reader.dataset.mode === 'paged';
  const vertical = () => reader.dataset.writing === 'vertical';
  const nativeScroll = () => source.nativeScroll && !vertical() && !paged();
  const scroller = () => nativeScroll() ? document.scrollingElement : vertical() ? prose : reader;
  const readingEdge = () => nativeScroll() ? document.querySelector('header').getBoundingClientRect().bottom :
    blockStart(scroller().getBoundingClientRect());
  let pages = [], pageIndex = 0, pageSpan = 1;
  // Keep a logical text offset even if changing the layout moves it into the middle of a page.
  let readingAnchor = {paragraph: 0, offset: 0};
  function paragraphNode(text) {
    const p = document.createElement('p');
    p.textContent = text;
    return p;
  }
  function atStart(paragraph, offset = 0) { return {paragraph, offset}; }
  function pageStart(index) {
    const {paragraph, offset} = pages[index][0];
    return atStart(paragraph, offset);
  }
  function pageFor(anchor) {
    return Math.max(0, pages.findLastIndex(page => {
      const start = page[0];
      return start.paragraph < anchor.paragraph ||
        (start.paragraph === anchor.paragraph && start.offset <= anchor.offset);
    }));
  }
  // Measure in the actual text area so browser font metrics and writing mode determine each break.
  function leaf(index) {
    const page = document.createElement('section');
    page.className = 'reading-leaf';
    const body = document.createElement('div');
    body.className = 'leaf-body';
    const number = document.createElement('div');
    number.className = 'leaf-number';
    number.textContent = String(index + 1);
    page.setAttribute('aria-label', '第 ' + (index + 1) + ' 頁');
    page.append(body, number);
    return page;
  }
  function paginate() {
    pages = [];
    prose.replaceChildren();
    const preference = $('page-layout').value;
    const fontSize = parseFloat(window.getComputedStyle(prose).fontSize);
    const gap = Math.max(32, Math.min(64, window.innerWidth * 0.04));
    pageSpan = !vertical() && preference !== 'single' &&
      prose.clientWidth >= fontSize * (preference === 'double' ? 32 : 40) + gap ? 2 : 1;
    prose.classList.toggle('spread', pageSpan === 2);
    let measure = prose;
    if (pageSpan === 2) {
      const first = leaf(0);
      prose.append(first, leaf(1));
      measure = first.querySelector('.leaf-body');
    }
    let page = [];
    const fits = () => measure.scrollWidth <= measure.clientWidth && measure.scrollHeight <= measure.clientHeight;
    const finish = () => { pages.push(page); page = []; measure.replaceChildren(); };
    chapters[current].paragraphs.forEach((text, paragraph) => {
      const chars = Array.from(text);
      let index = 0, offset = 0;
      while (index < chars.length) {
        const p = paragraphNode(text.slice(offset));
        measure.append(p);
        let count = chars.length - index;
        if (!fits()) {
          let lo = 0, hi = count;
          while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2);
            p.textContent = chars.slice(index, index + mid).join('');
            if (fits()) lo = mid;
            else hi = mid - 1;
          }
          if (lo === 0 && page.length) { finish(); continue; }
          count = Math.max(1, lo);
        }
        const part = chars.slice(index, index + count).join('');
        p.textContent = part;
        page.push({paragraph, offset, text: part});
        offset += part.length;
        index += count;
        if (index < chars.length) finish();
      }
    });
    if (page.length) pages.push(page);
  }
  function showPage(index) {
    pageIndex = Math.floor(index / pageSpan) * pageSpan;
    if (pageSpan === 1) prose.replaceChildren(...pages[pageIndex].map(part => paragraphNode(part.text)));
    else {
      const leaves = [pageIndex, pageIndex + 1].map(i => {
        const page = leaf(i);
        if (pages[i]) page.querySelector('.leaf-body').append(...pages[i].map(part => paragraphNode(part.text)));
        else page.setAttribute('aria-hidden', 'true');
        return page;
      });
      prose.replaceChildren(...leaves);
    }
    prose.scrollTop = prose.scrollLeft = 0;
    updateProgress();
  }
  function blockStart(rect) { return vertical() ? -rect.right : rect.top; }
  function charRect(p, offset) {
    const text = p.firstChild;
    const range = document.createRange();
    range.setStart(text, offset);
    range.setEnd(text, Math.min(offset + 1, text.length));
    return range.getBoundingClientRect();
  }
  function position() {
    if (paged()) return readingAnchor;
    const edge = readingEdge();
    const nodes = [...prose.children];
    const index = nodes.findIndex(p => {
      const rect = p.getBoundingClientRect();
      return (vertical() ? -rect.left : rect.bottom) > edge;
    });
    if (index < 0) return atStart(nodes.length - 1, nodes.at(-1).textContent.length - 1);
    const p = nodes[index];
    let lo = 0, hi = p.textContent.length - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      const rect = charRect(p, mid);
      if ((vertical() ? -rect.left : rect.bottom) <= edge) lo = mid + 1;
      else hi = mid;
    }
    return atStart(index, lo);
  }
  function layout(anchor, lastPage = false) {
    const paragraphs = chapters[current].paragraphs;
    const index = Math.min(paragraphs.length - 1, Math.max(0, anchor?.paragraph || 0));
    // Earlier prototypes saved a fraction through the paragraph.
    const offset = anchor?.offset ?? Math.round((anchor?.fraction || 0) * paragraphs[index].length);
    readingAnchor = atStart(index, Math.max(0, Math.min(paragraphs[index].length - 1, offset)));
    reader.scrollTop = 0;
    if (nativeScroll()) window.scrollTo(0, 0);
    if (paged()) {
      paginate();
      const target = lastPage ? pages.length - 1 : pageFor(readingAnchor);
      if (lastPage) readingAnchor = pageStart(target);
      showPage(target);
    } else {
      pageSpan = 1;
      prose.classList.remove('spread');
      prose.replaceChildren(...paragraphs.map(paragraphNode));
      prose.scrollLeft = prose.scrollTop = 0;
      if (index || readingAnchor.offset) {
        const edge = readingEdge();
        const distance = blockStart(charRect(prose.children[index], readingAnchor.offset)) - edge;
        if (vertical()) prose.scrollLeft -= distance;
        else scroller().scrollTop += distance;
      }
      updateProgress();
    }
  }
  function hasNeighbor(direction) {
    const next = chapters[current + direction];
    return next && (!partialCatalog || next.order === chapters[current].order + direction);
  }
  function updateProgress() {
    const area = scroller();
    const distance = vertical() ? area.scrollWidth - area.clientWidth : area.scrollHeight - area.clientHeight;
    const read = vertical() ? Math.abs(area.scrollLeft) : area.scrollTop;
    const endPage = Math.min(pageIndex + pageSpan, pages.length);
    const ratio = paged() ? endPage / pages.length : distance > 0 ? read / distance : 1;
    const percent = Math.max(0, Math.min(100, Math.round(ratio * 100)));
    $('bar').value = percent;
    $('progress-label').textContent = paged() ? '本章頁碼' : '本章進度';
    $('percent').textContent = paged() ? (pageIndex + 1) +
      (endPage > pageIndex + 1 ? '–' + endPage : '') + ' / ' + pages.length : percent + '%';
    const first = !paged() || pageIndex === 0;
    const last = !paged() || endPage === pages.length;
    const previousLabel = pageSpan === 2 ? '前兩頁' : '上一頁';
    const nextLabel = pageSpan === 2 ? '後兩頁' : '下一頁';
    $('previous').textContent = first ? '上一章' : previousLabel;
    $('next').textContent = last ? '下一章' : nextLabel;
    if (partialCatalog) {
      $('previous').setAttribute('aria-label', first ? '上一章（已存）' : previousLabel);
      $('next').setAttribute('aria-label', last ? '下一章（已存）' : nextLabel);
    } else {
      $('next').removeAttribute('aria-label');
      $('previous').removeAttribute('aria-label');
    }
    $('previous').disabled = first && !hasNeighbor(-1);
    $('next').disabled = last && !hasNeighbor(1);
    $('steps').classList.toggle('reverse', paged() && vertical());
  }
  function remember() {
    if (current < 0) return;
    state.chapter = chapters[current].id;
    const {paragraph, offset} = position();
    state.anchor = readingAnchor = {paragraph, offset};
    try { window.localStorage.setItem(chapterProgressKey(state.chapter), JSON.stringify(state.anchor)); }
    catch { /* The work bookmark also records the current position. */ }
    try { window.localStorage.setItem(key, JSON.stringify(state)); } catch { /* Keep reading in this session. */ }
  }
  async function selectChapter(index, lastPage = false, anchor = null) {
    if (loading || index < 0 || index >= chapters.length) return;
    if (current >= 0 && current !== index) remember();
    if (contents.open) contents.close();
    if (current !== index || !prose.children.length) {
      const chapter = chapters[index];
      const status = $('chapter-status');
      if (!chapter.paragraphs) {
        loading = true;
        $('previous').disabled = $('next').disabled = true;
        status.textContent = '載入章節中…';
        status.hidden = false;
        try {
          chapter.paragraphs = await loadChapter(chapter, signal);
        } catch {
          if (!signal?.aborted) {
            status.textContent = window.navigator.onLine ? '無法載入「' + chapter.title + '」。' : '離線時無法下載「' + chapter.title + '」。';
            const retry = document.createElement('button');
            retry.textContent = '重試';
            retry.onclick = () => selectChapter(chapters.indexOf(chapter), lastPage, anchor);
            status.append(retry);
          }
          return;
        } finally {
          loading = false;
          if (!signal?.aborted && current >= 0) updateProgress();
        }
        if (signal?.aborted) return;
      }
      status.hidden = true;
      current = chapters.indexOf(chapter);
      render(anchor, lastPage);
      remember();
    }
    $('chapter-title').focus({preventScroll:true});
  }
  function render(anchor, lastPage = false) {
    const chapter = chapters[current];
    $('number').textContent = '第 ' + (chapter.order ?? current + 1) + ' 章';
    $('chapter-title').textContent = chapter.title;
    $('chapter-title').title = chapter.title;
    document.title = chapter.title + ' · ' + workTitle + ' · KomaGlide';
    const length = chapter.paragraphs.join('').replace(/[\p{P}\s]/gu, '').length;
    $('meta').textContent = workTitle + '　／　' + length + ' 字';
    // Storage failures remain visible even when compact reading hides metadata.
    $('chapter-status').hidden = !chapter.cacheFailed;
    $('chapter-status').textContent = chapter.cacheFailed ? source.cacheFailure : '';
    locateChapter.disabled = false;
    updateChapterNavigation();
    layout(anchor, lastPage);
  }
  function updateChapterNavigation() {
    for (const nav of [desktopToc, mobileToc]) {
      if (catalogs.get(nav) !== catalogVersion) continue;
      nav.querySelector('[aria-current="page"]')?.removeAttribute('aria-current');
      nav.children[current]?.setAttribute('aria-current', 'page');
    }
    const end = $('chapter-end');
    if (current === chapters.length - 1) end.textContent = partialCatalog ? '這是最後一個已存章節' : '全書完';
    else {
      const next = document.createElement('button');
      next.textContent = (partialCatalog ? '下一個已存章節' : '下一章') + '　' + chapters[current + 1].title + '　→';
      next.disabled = !hasNeighbor(1);
      next.onclick = () => selectChapter(current + 1);
      end.replaceChildren(next);
    }
  }
  const desktopToc = $('toc');
  const catalogs = new Map();
  let catalogVersion = 0;
  let chapterRows, chapterTitles;
  function drawCatalog(nav) {
    if (catalogs.get(nav) === catalogVersion) return;
    const rows = document.createDocumentFragment();
    chapters.forEach((chapter, index) => {
      const button = document.createElement('button');
      button.className = 'chapter-link';
      const num = document.createElement('span');
      num.className = 'chapter-num';
      num.textContent = String(chapter.order ?? index + 1).padStart(2, '0');
      const name = document.createElement('span');
      name.className = 'chapter-name';
      name.textContent = chapter.title;
      button.append(num, name);
      button.onclick = () => selectChapter(index, false, savedPosition(chapter.id));
      if (index === current) button.setAttribute('aria-current', 'page');
      rows.append(button);
    });
    nav.replaceChildren(rows);
    catalogs.set(nav, catalogVersion);
    if (nav === mobileToc) {
      chapterRows = [...mobileToc.children];
      chapterTitles = chapters.map(chapter => chapter.title.normalize('NFKC').toLowerCase());
    }
  }
  function drawVisibleCatalogs() {
    if (sidebar.getClientRects().length) drawCatalog(desktopToc);
    if (contents.open) {
      drawCatalog(mobileToc);
      filterChapters();
    }
  }
  function filterChapters() {
    const query = chapterSearch.value.normalize('NFKC').trim().toLowerCase();
    const ordinal = /^\d+$/.test(query) ? Number(query) : null;
    let matches = 0;
    chapterRows.forEach((row, index) => {
      const match = ordinal === null ? chapterTitles[index].includes(query) : (chapters[index].order ?? index + 1) === ordinal;
      row.hidden = !match;
      if (match) matches++;
    });
    $('chapter-results').textContent = matches === 0 ? '找不到符合的章節' :
      query ? '找到 ' + matches + ' 章' : chapterCount;
    mobileToc.scrollTop = 0;
  }
  function showCurrentChapter() {
    chapterSearch.value = '';
    filterChapters();
    const row = chapterRows[current];
    if (row) mobileToc.scrollTop = row.offsetTop - mobileToc.offsetTop -
      (mobileToc.clientHeight - row.offsetHeight) / 2;
  }
  locateChapter.disabled = true;
  locateChapter.onclick = showCurrentChapter;
  chapterSearch.addEventListener('input', filterChapters);
  chapterSearch.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    const matches = chapterRows.filter(row => !row.hidden);
    if (matches.length === 1) matches[0].click();
    else chapterSearch.blur();
  });
  $('contents-open').onclick = () => {
    contents.showModal();
    drawCatalog(mobileToc);
    showCurrentChapter();
  };
  $('contents-close').onclick = () => contents.close();
  if (typeof storedPreferences.sidebarCollapsed === 'boolean') {
    preferences.sidebarCollapsed = storedPreferences.sidebarCollapsed;
  }
  function applySidebar() {
    const collapsed = preferences.sidebarCollapsed === true;
    sidebar.hidden = collapsed;
    $('reader-layout').toggleAttribute('data-sidebar-collapsed', collapsed);
    sidebarToggle.setAttribute('aria-expanded', String(!collapsed));
    sidebarToggle.textContent = collapsed ? '展開章節欄' : '收合章節欄';
    drawVisibleCatalogs();
  }
  sidebarToggle.onclick = () => {
    const anchor = current >= 0 ? position() : null;
    preferences.sidebarCollapsed = !sidebar.hidden;
    savePreferences();
    applySidebar();
    if (current >= 0) {
      layout(anchor);
      remember();
    }
    if (!sidebar.hidden) {
      sidebar.querySelector('[aria-current="page"]')?.scrollIntoView({block:'nearest'});
    }
  };
  applySidebar();
  const settings = $('settings');
  $('settings-open').onclick = () => settings.showModal();
  settings.querySelector('.dialog-head button').onclick = () => settings.close();
  function step(direction) {
    if (loading || current < 0) return;
    const target = pageIndex + direction * pageSpan;
    if (paged() && target >= 0 && target < pages.length) {
      readingAnchor = pageStart(target);
      showPage(target);
      remember();
    } else if (hasNeighbor(direction)) {
      selectChapter(current + direction, paged() && direction < 0);
    }
  }
  $('previous').onclick = () => step(-1);
  $('next').onclick = () => step(1);
  document.documentElement.addEventListener('keydown', event => {
    if (event.key === 'Escape' && close && !document.querySelector('dialog[open]')) {
      event.preventDefault();
      close();
      return;
    }
    if (!paged() || document.querySelector('dialog[open]') || event.altKey || event.metaKey || event.ctrlKey) return;
    const directions = {ArrowLeft: vertical() ? 1 : -1, ArrowRight: vertical() ? -1 : 1, PageDown: 1, PageUp: -1};
    if (Object.hasOwn(directions, event.key)) { event.preventDefault(); step(directions[event.key]); }
  });
  // A conventional mouse wheel can also move along right-to-left columns.
  prose.addEventListener('wheel', event => {
    if (paged() || !vertical() || event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    const unit = event.deltaMode === 1 ? parseFloat(window.getComputedStyle(prose).lineHeight) :
      event.deltaMode === 2 ? prose.clientWidth : 1;
    prose.scrollLeft -= event.deltaY * unit;
    event.preventDefault();
  }, {passive:false});
  // Handle taps and swipes together. A swipe must never also fire a tap.
  let gesture = null;
  function clearGesture() { gesture = null; }
  function readingZoomed() { return (window.visualViewport?.scale ?? 1) > 1.01; }
  function hasSelection() { return Boolean(window.getSelection()?.toString()); }
  function canTurnByTouch() { return !loading && current >= 0 && !readingZoomed() && !hasSelection(); }
  function beginGesture(event, point = event) {
    gesture = {id: point.pointerId ?? point.identifier, x: point.clientX, y: point.clientY, time: event.timeStamp,
      chapter: chapters[current].id, paged: paged(), vertical: vertical(), moved: false,
      inProse: prose.contains(event.target)};
  }
  function sameView(start) {
    return start && start.chapter === chapters[current]?.id && start.paged === paged() && start.vertical === vertical();
  }
  document.documentElement.addEventListener('touchstart', event => {
    if (event.touches.length > 1) clearGesture();
  }, {capture:true, passive:true});
  // Match the comic reader's pointer-up handling across the whole reading surface.
  // Only a short press inside the prose is also eligible for tap-to-turn.
  reader.addEventListener('pointerdown', event => {
    if (!paged() || event.pointerType !== 'touch') return;
    clearGesture();
    if (!event.isPrimary || event.button !== 0 || !canTurnByTouch() ||
        event.target.closest('button,a,input,select,textarea,[contenteditable="true"]')) return;
    beginGesture(event);
  });
  reader.addEventListener('pointermove', event => {
    if (gesture?.paged && gesture.id === event.pointerId &&
        Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 12) gesture.moved = true;
  });
  reader.addEventListener('pointercancel', event => {
    if (gesture?.paged && gesture.id === event.pointerId) clearGesture();
  });
  reader.addEventListener('pointerup', event => {
    const start = gesture;
    if (!start?.paged || start.id !== event.pointerId) return;
    clearGesture();
    if (event.defaultPrevented || !sameView(start) || !canTurnByTouch()) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    const forward = vertical() ? -1 : 1;
    if (Math.abs(dx) >= 32 && Math.abs(dx) >= Math.abs(dy) * 1.25) {
      step(-Math.sign(dx) * forward);
      return;
    }
    if (!start.inProse || start.moved || Math.hypot(dx, dy) > 12 || event.timeStamp - start.time > 350) return;
    const bounds = prose.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    if (x >= 0 && x < 1 / 3) step(-forward);
    if (x <= 1 && x > 2 / 3) step(forward);
  });
  reader.addEventListener('contextmenu', clearGesture);

  function atChapterEnd() {
    const area = scroller();
    const remaining = vertical() ? area.scrollWidth - area.clientWidth - Math.abs(area.scrollLeft) :
      area.scrollHeight - area.clientHeight - area.scrollTop;
    if (remaining <= 3 || vertical()) return remaining <= 3;
    // The chapter link and bottom padding can extend past the last line of text.
    const bottom = nativeScroll() ? document.querySelector('footer').getBoundingClientRect().top :
      reader.getBoundingClientRect().bottom;
    return prose.getBoundingClientRect().bottom <= bottom + 3;
  }
  reader.addEventListener('touchstart', event => {
    if (paged()) return;
    clearGesture();
    if (event.touches.length !== 1 || !canTurnByTouch() || current + 1 >= chapters.length || !atChapterEnd()) return;
    if (event.target.closest('button,a,input,select') && !event.target.closest('#chapter-end')) return;
    beginGesture(event, event.touches[0]);
  }, {passive:true});
  function strongEndSwipe(dx, dy, elapsed) {
    const distance = vertical() ? dx : -dy;
    const across = vertical() ? dy : dx;
    return distance >= 64 && distance > Math.abs(across) * 1.5 && distance >= elapsed * 0.3;
  }
  reader.addEventListener('touchmove', event => {
    if (!gesture || gesture.paged) return;
    const touch = event.touches[0];
    if (!touch || event.touches.length !== 1 || touch.identifier !== gesture.id) return clearGesture();
    const dx = touch.clientX - gesture.x, dy = touch.clientY - gesture.y;
    if (!sameView(gesture) || !canTurnByTouch()) return;
    const forward = vertical() ? dx : -dy;
    if (forward > Math.abs(vertical() ? dy : dx) * 1.5 && event.cancelable) event.preventDefault();
    if (strongEndSwipe(dx, dy, event.timeStamp - gesture.time) && hasNeighbor(1)) {
      clearGesture();
      step(1);
    }
  }, {passive:false});
  reader.addEventListener('touchcancel', clearGesture, {passive:true});
  reader.addEventListener('touchend', event => {
    const start = gesture;
    if (!start || start.paged) return;
    clearGesture();
    if (event.touches.length || !sameView(start) || !canTurnByTouch()) return;
    const touch = event.changedTouches[0];
    if (touch.identifier !== start.id) return;
    const dx = touch.clientX - start.x, dy = touch.clientY - start.y;
    if (strongEndSwipe(dx, dy, event.timeStamp - start.time)) step(1);
  }, {passive:true});
  function applySettings() {
    const root = document.documentElement;
    root.style.setProperty('--size', $('size').value + 'px');
    root.style.setProperty('--leading', $('leading').value);
    reader.dataset.mode = $('mode').value;
    reader.dataset.writing = $('writing').value;
    reader.dataset.pageLayout = $('page-layout').value;
    $('page-layout-setting').hidden = !paged() || vertical();
    document.documentElement.classList.toggle('native-scroll', Boolean(nativeScroll()));
    $('gesture-hint').hidden = false;
    $('gesture-hint').textContent = !paged()
      ? (vertical() ? '讀到章末後，再用力向右滑一次可進入下一章。' : '滑到章末後，再用力向上滑一次可進入下一章。')
      : vertical() ? '點正文左側或向右滑可翻到下一頁；點右側或向左滑可往回翻。' :
      '點正文右側或向左滑可翻到下一頁；點左側或向右滑可往回翻。';
    $('size-output').value = $('size').value + ' px';
  }
  for (const radio of document.querySelectorAll('input[name="theme"]')) {
    if (radio.value === storedPreferences.theme) {
      preferences.theme = radio.value;
      radio.checked = true;
    }
    if (radio.checked) document.documentElement.dataset.theme = radio.value;
    radio.onchange = () => {
      document.documentElement.dataset.theme = preferences.theme = radio.value;
      savePreferences();
    };
  }
  for (const field of ['size', 'leading', 'mode', 'writing', 'page-layout']) {
    const input = $(field);
    const value = storedPreferences[field];
    const valid = field === 'size' ? Number.isInteger(value) && value >= input.min && value <= input.max
      : [...input.options].some(option => option.value === value);
    if (valid) input.value = preferences[field] = value;
    else if (field === 'size' && window.matchMedia('(min-width: 600px) and (any-pointer: coarse)').matches) input.value = '22';
    input.oninput = () => {
      const anchor = current < 0 ? null : position();
      preferences[field] = field === 'size' ? Number(input.value) : input.value;
      savePreferences();
      applySettings();
      if (current >= 0) { layout(anchor); remember(); }
    };
  }
  if (source.preferences) saveLocalPreferences();
  else if (!shared && Object.keys(preferences).length) savePreferences();
  applySettings();
  const startIndex = entry >= 0 ? entry : Math.max(0, initial);
  void selectChapter(startIndex, false, savedPosition(chapters[startIndex].id));
  if (source.refreshCatalog) {
    const cachedIds = new Set(chapters.map(chapter => chapter.id));
    let generation = 0;
    function refresh() {
      const version = ++generation;
      source.refreshCatalog(signal, entries => {
        if (signal.aborted || version !== generation) return;
        const active = chapters[current];
        const previous = new Map(chapters.map(item => [item.id, item]));
        const ids = new Set(entries.map(item => item.id));
        const updated = entries.slice();
        for (const item of chapters) {
          if (!ids.has(item.id) && (cachedIds.has(item.id) || item.paragraphs || loading)) updated.push(item);
        }
        const changed = chapters.length !== updated.length || updated.some((item, index) => {
          const previous = chapters[index];
          return item.id !== previous.id || item.title !== previous.title || item.order !== previous.order || item.url !== previous.url;
        });
        if (changed) {
          chapters.length = 0;
          for (const item of updated) chapters.push(Object.assign(previous.get(item.id) || {}, item));
          current = chapters.indexOf(active);
          catalogVersion++;
        }
        partialCatalog = false;
        chapterCount = '全 ' + chapters.length + ' 章';
        $('chapter-count').textContent = chapterCount;
        if (changed) drawVisibleCatalogs();
        else if (contents.open && !chapterSearch.value.trim()) $('chapter-results').textContent = chapterCount;
        if (current >= 0) {
          $('number').textContent = '第 ' + (chapters[current].order ?? current + 1) + ' 章';
          updateChapterNavigation();
          if (!loading) updateProgress();
        }
      }).catch(() => { /* Keep the available catalog when the site is unreachable. */ });
    }
    refresh();
    window.addEventListener('online', refresh, {signal});
  }
  let saveTimer;
  let layoutWidth = reader.clientWidth, layoutHeight = reader.clientHeight;
  for (const area of (source.nativeScroll ? [reader, prose, document] : [reader, prose])) {
    area.addEventListener('scroll', () => {
      if (current < 0 || paged() || (area === document ? !nativeScroll() : area !== scroller())) return;
      // Rotation can emit a scroll before ResizeObserver. Keep the anchor
      // from the previous measure until the new layout has restored it.
      if (reader.clientWidth !== layoutWidth || (!nativeScroll() && reader.clientHeight !== layoutHeight)) return;
      readingAnchor = position();
      updateProgress();
      if (!saveTimer) saveTimer = setTimeout(() => {
        saveTimer = undefined;
        remember();
      }, 150);
    }, {passive:true, signal});
  }
  const resizeObserver = new window.ResizeObserver(() => {
    if (sidebar.getClientRects().length) drawCatalog(desktopToc);
    const resized = reader.clientWidth !== layoutWidth ||
      (!nativeScroll() && reader.clientHeight !== layoutHeight);
    layoutWidth = reader.clientWidth;
    layoutHeight = reader.clientHeight;
    if (current < 0 || loading) return;
    if (resized) layout(readingAnchor);
    else updateProgress();
  });
  resizeObserver.observe(reader);
  document.fonts.ready.then(() => { if (!signal?.aborted && current >= 0 && paged()) layout(readingAnchor); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') remember();
  }, {signal});
  window.addEventListener('pagehide', remember, {signal});
  signal?.addEventListener('abort', () => {
    remember();
    resizeObserver.disconnect();
    clearTimeout(saveTimer);
  }, {once:true});
}

const novelAdapters = [];
let disposeSourceNovel;
const novelResumeKey = PREFIX + 'novel-resume';
const novelResumeAttribute = 'data-komaglide-novel';
const novelPreferencesKey = PREFIX + 'novel.preferences.v1';
let preferenceWrites = Promise.resolve();

async function readNovelPreferences() {
  await preferenceWrites;
  return read(novelPreferencesKey).catch(() => null);
}

function saveNovelPreferences(preferences) {
  // A slider drag can produce several writes before the manager finishes the first.
  const snapshot = {...preferences};
  preferenceWrites = preferenceWrites.then(() => write(novelPreferencesKey, snapshot)).catch(() => {});
}

async function restoreNovelReader() {
  let saved;
  try {
    saved = JSON.parse(document.documentElement?.getAttribute(novelResumeAttribute) ||
      sessionStorage.getItem(novelResumeKey));
  } catch { return false; }
  const adapter = novelSiteFor(location.hostname);
  if (!saved || saved.url !== location.href || saved.siteName !== adapter?.siteName ||
      typeof saved.workId !== 'string' || !Array.isArray(saved.chapters) || !saved.chapters.length ||
      !saved.chapters.every(chapter => chapter && typeof chapter.id === 'string' &&
        typeof chapter.title === 'string')) return false;
  const related = saved.chapters.map(chapter => ({
    key: [saved.siteName, saved.workId, chapter.id], chapterTitle: chapter.title,
    workTitle: saved.workTitle, order: chapter.order, chapterTitleEdited: chapter.titleEdited,
  }));
  // The shelf cancels the host document at document-start; there may not yet
  // be a body to hold a recovered dialog.
  if (!document.body) {
    const root = document.createElement('html');
    root.append(document.createElement('head'), document.createElement('body'));
    if (document.documentElement) document.documentElement.replaceWith(root);
    else document.appendChild(root);
  }
  // The original document and its handlers may have been discarded. Closing
  // a recovered reader reloads its original route (source page or shelf).
  const returnUrl = webUrl(saved.returnUrl);
  disposeSourceNovel = openShelfNovel(related[0], related, () => {
    if (returnUrl?.origin === location.origin && returnUrl.hash.startsWith(SHELF_HASH)) {
      history.replaceState(history.state, '', returnUrl.href);
      document.documentElement?.removeAttribute('data-komaglide-shelf');
      void displayShelf();
    } else if (returnUrl && adapter.matchesHost(returnUrl.hostname) && returnUrl.href !== location.href) {
      location.assign(returnUrl.href);
    } else location.reload();
  }, {
    resume: true, closeLabel: saved.closeLabel || '返回原站', returnUrl: returnUrl?.href,
    preferences: await readNovelPreferences(),
  });
  registerMenu('KomaGlide 小說閱讀器', () => window.focus());
  return true;
}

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
    const fromPage = currentPage && (adapter.singlePageBook || currentPage.chapterId === chapter.id);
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
    chapters, workId, workTitle, siteName: adapter.siteName, initialChapter: pending?.chapters ? undefined : chapterId,
    returnUrl: pending?.sourceUrl || address.href,
    storageKey: novelStorageKey(adapter, workId), cacheFailure: t('novelCacheFailed'),
    preferences: await readNovelPreferences(),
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
  source.savePreferences = saveNovelPreferences;
  const shell = new DOMParser().parseFromString("<!doctype html>\n<html lang=\"zh-Hant\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\n<title>潮汐郵局 · KomaGlide 小說閱讀器</title>\n<style>\n:root {\n  --serif: \"Songti TC\", \"Noto Serif TC\", \"PMingLiU\", serif;\n  --size: 20px; --leading: 1.95;\n  font-family: \"DM Sans\", \"PingFang TC\", \"Microsoft JhengHei\", sans-serif;\n}\n:root, [data-theme=\"paper\"] {\n  color-scheme: light;\n  --paper: #fbfaf5; --side: #f0f0e7; --ink: #252f2a; --muted: #58665c;\n  --line: #d3d7ca; --accent: #345d49; --wash: #dfe8d9; --stamp: #9a4837;\n}\n[data-theme=\"sepia\"] {\n  color-scheme: light; --paper: #f3e5cb; --side: #eaddc2; --ink: #483522; --muted: #70573e;\n  --line: #cdbca0; --accent: #77512f; --wash: #e8d6b9; --stamp: #86452f;\n}\n[data-theme=\"sage\"] {\n  color-scheme: light; --paper: #e4eddd; --side: #d9e4d2; --ink: #263a2b; --muted: #4e624f;\n  --line: #b6c8b3; --accent: #345c42; --wash: #cfdfc8; --stamp: #725038;\n}\n[data-theme=\"night\"] {\n  color-scheme: dark; --paper: #1c2421; --side: #202b25; --ink: #e6e8dd; --muted: #b0bcaf;\n  --line: #415046; --accent: #b2cdb6; --wash: #324639; --stamp: #ebaa91;\n}\n[data-theme=\"navy\"] {\n  color-scheme: dark; --paper: #172236; --side: #1c293e; --ink: #dce3f1; --muted: #adbbcf;\n  --line: #3b4e6a; --accent: #acc8ec; --wash: #2d4059; --stamp: #e9b599;\n}\n[data-theme=\"black\"] {\n  color-scheme: dark; --paper: #000000; --side: #101010; --ink: #dbdbdb; --muted: #a8a8a8;\n  --line: #424242; --accent: #d3d3d3; --wash: #292929; --stamp: #c9b7a3;\n}\n* { box-sizing: border-box; }\nbody { margin: 0; height: 100vh; height: 100dvh; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; background: var(--paper); color: var(--ink); }\nbutton, select, input { font: inherit; color: inherit; }\nbutton { cursor: pointer; border: 0; background: transparent; }\nbutton:disabled { opacity: .35; cursor: default; }\nbutton:hover:enabled { background: var(--wash); }\n:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }\nheader, footer { padding-inline: max(clamp(12px, 2.5vw, 40px), env(safe-area-inset-left)) max(clamp(12px, 2.5vw, 40px), env(safe-area-inset-right)); }\nheader { display: flex; align-items: center; gap: 14px; min-height: calc(56px + env(safe-area-inset-top)); padding-top: env(safe-area-inset-top); border-bottom: 1px solid var(--line); }\n.header-work { min-width: 0; flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--muted); font: 600 15px var(--serif); }\nheader .brand { padding-right: 14px; border-right: 1px solid var(--line); }\n#reader-close { color: var(--muted); white-space: nowrap; }\n#sidebar-toggle { color: var(--accent); background: var(--wash); }\n.brand { font: 750 21px/1 \"DM Sans\", system-ui, sans-serif; letter-spacing: -1px; }\n.brandmark { display: inline-grid; grid-template-columns: repeat(2, 7px); gap: 3px; transform: skewY(-12deg); margin-right: 9px; vertical-align: -1px; }\n.brandmark::before,.brandmark::after { content: \"\"; height: 16px; border-radius: 1px; background: var(--accent); }\n.brandmark::after { height: 13px; }\n.tool { min-height: 44px; padding: 6px 12px; border-radius: 6px; font-size: 14px; }\n.tool b { font: 600 18px Georgia, serif; margin-right: 6px; }\n#contents-open { display: none; }\n.layout { min-height: 0; display: grid; grid-template-columns: clamp(232px, 24vw, 316px) minmax(0, 1fr); }\n.layout[data-sidebar-collapsed] { grid-template-columns: minmax(0, 1fr); }\n.layout[data-sidebar-collapsed] ~ footer #contents-open { display: block; }\naside { padding: clamp(22px, 3vw, 42px); overflow: auto; background: var(--side); border-right: 1px solid var(--line); }\n.cover { position: relative; isolation: isolate; overflow: hidden; background: #365847; color: #faf4db; padding: 19px 21px; width: 100%; max-width: 242px; min-height: 144px; border-left: 6px double #a9b09a; }\n.cover::after { content: \"\"; position: absolute; z-index: -1; width: 230%; height: 235%; left: -23%; top: 40%; background: repeating-radial-gradient(ellipse, transparent 0 6px, #b4c4a261 7px 8px, transparent 9px 14px); transform: rotate(-16deg); }\n.cover small { font: 10px ui-monospace, monospace; letter-spacing: 2px; }\n.cover strong { display: block; font: 600 29px/1.6 var(--serif); letter-spacing: .12em; }\n.contents-title { display: flex; align-items: baseline; justify-content: space-between; margin: 34px 0 12px; }\n.contents-title h2 { margin: 0; font-size: 15px; }\n.contents-title small,.chapter-num { color: var(--muted); font: 12px ui-monospace, monospace; }\n.chapter-link { display: flex; align-items: baseline; width: 100%; text-align: left; gap: 14px; padding: 14px 10px; border-radius: 4px; font-size: 15px; }\n.chapter-link[hidden] { display: none; }\n.chapter-num { flex: none; font-variant-numeric: tabular-nums; }\n.chapter-name { min-width: 0; overflow-wrap: anywhere; }\n.chapter-link[aria-current] { color: var(--accent); background: var(--wash); font-weight: 700; box-shadow: inset 2px 0 var(--accent); }\nmain { overflow: auto; scrollbar-gutter: stable; }\narticle { margin: auto; max-width: 43rem; padding: clamp(16px, 2vh, 24px) clamp(22px, 3.5vw, 50px) 64px; box-sizing: content-box; }\n.chapter-heading { display: flex; align-items: baseline; gap: 12px; min-width: 0; }\n.chapter-label { flex: none; color: var(--muted); font-size: 12px; }\nh1 { min-width: 0; font: 600 clamp(20px, 2vw, 26px)/1.4 var(--serif); margin: 0; overflow-wrap: anywhere; }\n.meta { font-size: 12px; color: var(--muted); margin: 6px 0 12px; }\n.prose { border-top: 1px solid var(--line); padding-top: 12px; font: var(--size)/var(--leading) var(--serif); letter-spacing: .035em; overflow-wrap: anywhere; }\n.prose p { margin: 1em 0 0; }\n#chapter-end { margin: 38px 0 0; border-top: 1px solid var(--line); padding-top: 18px; text-align: right; }\n#chapter-end button,.step { padding: 8px 12px; border-radius: 6px; min-height: 44px; }\nfooter {\n  display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 8px;\n  padding-block: 4px max(4px, env(safe-area-inset-bottom)); border-top: 1px solid var(--line);\n  background: var(--paper); font-size: 14px;\n}\n#contents-open { grid-column: 1; justify-self: start; }\n#steps { grid-column: 2; display: flex; gap: 10px; align-items: center; }\n#steps.reverse { flex-direction: row-reverse; }\n#settings-open { grid-column: 3; justify-self: end; }\n.step { color: var(--accent); background: var(--wash); white-space: nowrap; font-weight: 600; }\n.step:hover:enabled { box-shadow: inset 0 0 0 1px var(--accent); }\n.progress { min-width: 100px; text-align: center; color: var(--muted); font-variant-numeric: tabular-nums; }\n#progress-label { margin-right: 5px; font-size: 12px; }\nprogress { display: block; width: 100%; height: 3px; margin-top: 3px; accent-color: var(--accent); }\ndialog { background: var(--paper); color: var(--ink); border: 1px solid var(--line); border-radius: 10px; width: min(360px, calc(100% - 28px)); padding: 22px; box-shadow: 0 16px 60px #14251b25; }\ndialog::backdrop { background: #18241d45; }\n.dialog-head { display: flex; align-items: center; justify-content: space-between; }\n.dialog-head h2 { margin: 0; font-size: 20px; }\n.dialog-head button { font-size: 22px; width: 44px; height: 44px; }\n#contents[open] {\n  position: fixed; inset: 0; margin: 0; width: 100%; height: 100%; max-width: none; max-height: none;\n  height: 100dvh; border: 0; border-radius: 0; padding: 0;\n  display: flex; flex-direction: column; overflow: hidden;\n}\n.contents-controls {\n  flex: none; border-bottom: 1px solid var(--line);\n  padding: max(8px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) 6px max(16px, env(safe-area-inset-left));\n}\n.contents-controls .dialog-head { gap: 8px; margin-bottom: 8px; }\n.contents-controls h2 {\n  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2;\n  overflow: hidden; overflow-wrap: anywhere; font-size: 17px; line-height: 1.35;\n}\n.contents-controls .dialog-head button { flex: none; }\n.chapter-search {\n  min-height: 44px; padding: 7px 10px; border: 1px solid var(--muted); border-radius: 5px;\n  background: var(--paper); font-size: 16px;\n}\n.contents-actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; }\n.contents-actions p { color: var(--muted); font-size: 13px; margin: 0; }\n#locate-chapter { min-height: 44px; padding: 8px; border-radius: 5px; font-size: 14px; }\n#mobile-toc {\n  flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain;\n  padding: 6px max(16px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));\n}\n#mobile-toc .chapter-link { min-height: 48px; line-height: 1.45; }\n#mobile-toc .chapter-link:focus-visible { outline-offset: -2px; }\n.setting { margin-top: 18px; display: grid; gap: 8px; font-size: 14px; }\n.palettes { margin: 18px 0 0; padding: 0; border: 0; }\n.palettes legend { padding: 0; font-size: 14px; }\n.palette-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }\n.palette-group { margin: 10px 0 5px; color: var(--muted); font-size: 12px; }\n.palette-row label {\n  display: flex; align-items: center; justify-content: center; gap: 5px; min-height: 44px;\n  background: var(--paper); color: var(--ink); border: 1px solid var(--muted); border-radius: 5px;\n  cursor: pointer; font: 600 14px var(--serif);\n}\n.palette-row input { width: 14px; height: 14px; margin: 0; accent-color: var(--accent); }\n.palette-row label:has(:checked) { box-shadow: inset 0 0 0 1px var(--ink); }\n#settings { max-height: calc(100dvh - 28px); overflow-y: auto; }\n.gesture-hint { margin: 0; color: var(--muted); font-size: 13px; line-height: 1.5; }\n.setting label { display: flex; justify-content: space-between; }\nselect { width: 100%; padding: 8px; background: var(--paper); border: 1px solid var(--line); border-radius: 4px; }\ninput { width: 100%; accent-color: var(--accent); }\n/* Portrait iPads and Split View give the full reading measure to the book.\n   The sidebar preference still applies when there is room in landscape. */\n@media (max-width: 1000px), (orientation: portrait) and (any-pointer: coarse) {\n  .layout { grid-template-columns: minmax(0, 1fr); }\n  aside, #sidebar-toggle { display: none; }\n  #contents-open { display: block; }\n}\n@media (min-width: 600px) {\n  #contents[open] {\n    width: min(420px, 80vw); border-right: 1px solid var(--line);\n  }\n  #settings { width: min(420px, calc(100% - 48px)); padding: 24px; }\n}\n@media (any-pointer: coarse) {\n  .chapter-link, .step { min-height: 48px; }\n  select, input[type=\"range\"] { min-height: 44px; }\n  select { font-size: 16px; }\n}\n@media (max-width: 760px), (max-height: 540px) and (pointer: coarse) {\n  .layout { grid-template-columns: 1fr; }\n  aside,#sidebar-toggle { display: none; }\n  header { min-height: calc(46px + env(safe-area-inset-top)); gap: 8px; padding-inline: max(12px, env(safe-area-inset-left)) max(12px, env(safe-area-inset-right)); }\n  header .brand { font-size: 16px; padding-right: 9px; }\n  #reader-close { font-size: 13px; padding-inline: 4px; }\n  #contents-open { display: block; }\n  #contents-open,#settings-open { padding-inline: 6px; min-width: 44px; }\n  #settings-open b { display: none; }\n  article { padding: 16px 22px 40px; }\n  main { scrollbar-gutter: auto; }\n  footer { gap: 2px; padding-inline: max(4px, env(safe-area-inset-left)) max(4px, env(safe-area-inset-right)); }\n  #steps { gap: 4px; }\n  .step { padding-inline: 8px; }\n  .progress { min-width: 42px; font-size: 12px; }\n  #progress-label { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden; }\n}\n@media(max-width: 350px) {\n  .step { padding-inline: 5px; }\n  #settings-open, #contents-open { font-size: 13px; }\n}\n\n/* In a paged or vertical layout the text area has two definite dimensions. */\n#reader { min-width: 0; min-height: 0; }\n#reader:is([data-mode=\"paged\"], [data-writing=\"vertical\"]) {\n  scrollbar-gutter: auto; overflow: hidden;\n}\n#reader:is([data-mode=\"paged\"], [data-writing=\"vertical\"]) article {\n  box-sizing: border-box; height: 100%; max-width: 53rem;\n  display: grid; grid-template-rows: auto minmax(0, 1fr);\n  padding: 12px clamp(18px, 4vw, 52px);\n}\n#reader:is([data-mode=\"paged\"], [data-writing=\"vertical\"]) article:has(#chapter-status:not([hidden])) { grid-template-rows: auto auto minmax(0, 1fr); }\n#chapter-status { margin: 0 0 8px; color: var(--muted); font-size: 14px; }\n#reader:is([data-mode=\"paged\"], [data-writing=\"vertical\"]) .chapter-heading {\n  padding-bottom: 8px; margin-bottom: 12px; border-bottom: 1px solid var(--line);\n}\n#reader:is([data-mode=\"paged\"], [data-writing=\"vertical\"]) h1 {\n  font-size: 18px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;\n}\n#reader:is([data-mode=\"paged\"], [data-writing=\"vertical\"]) .meta { display: none; }\n#reader:is([data-mode=\"paged\"], [data-writing=\"vertical\"]) .prose {\n  min-width: 0; min-height: 0; overflow: auto; padding: 0; border: 0; overflow-anchor: none;\n}\n#reader:is([data-mode=\"paged\"], [data-writing=\"vertical\"]) #chapter-end { display: none; }\n#reader[data-writing=\"vertical\"] .prose { writing-mode: vertical-rl; text-orientation: mixed; }\n#reader .prose p { margin: 0; }\n#reader .prose p + p { margin-block-start: 1em; }\n#reader[data-mode=\"scroll\"][data-writing=\"horizontal\"] .prose { padding-top: 16px; }\n#reader[data-mode=\"scroll\"], #reader[data-mode=\"scroll\"][data-writing=\"vertical\"] .prose { overscroll-behavior: contain; }\n#reader[data-mode=\"paged\"], #reader[data-mode=\"paged\"] .prose { touch-action: pan-y pinch-zoom; }\n#reader[data-mode=\"paged\"] .prose { overflow: hidden; }\n#reader .prose.spread { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: clamp(32px, 4vw, 64px); position: relative; }\n.prose.spread::before { content: \"\"; position: absolute; inset: 0 auto 0 50%; border-left: 1px solid var(--line); pointer-events: none; }\n.reading-leaf { min-width: 0; min-height: 0; display: grid; grid-template-rows: minmax(0, 1fr) auto; }\n.leaf-body { min-width: 0; min-height: 0; overflow: hidden; }\n.leaf-number { padding-top: 12px; text-align: center; color: var(--muted); font: 13px/1.5 system-ui, sans-serif; letter-spacing: 0; font-variant-numeric: tabular-nums; }\n.reading-leaf[aria-hidden=\"true\"] { visibility: hidden; }\n#page-layout-setting[hidden] { display: none; }\n@media (max-height: 480px) {\n  #reader:is([data-mode=\"paged\"], [data-writing=\"vertical\"]) article {\n    grid-template-rows: auto minmax(0, 1fr); padding-block: 6px;\n  }\n  #reader:is([data-mode=\"paged\"], [data-writing=\"vertical\"]) :is(.meta, .chapter-label) { display: none; }\n}\nhtml.native-scroll body { height: auto; min-height: 100dvh; display: block; }\n.native-scroll header { position: sticky; top: 0; z-index: 1; background: var(--paper); }\n.native-scroll #reader { overflow: visible; padding-bottom: calc(64px + env(safe-area-inset-bottom)); }\n.native-scroll footer { position: fixed; inset: auto 0 0; z-index: 1; }\n.native-scroll aside { align-self: start; position: sticky; top: calc(56px + env(safe-area-inset-top)); max-height: calc(100dvh - 120px - env(safe-area-inset-top) - env(safe-area-inset-bottom)); }\n/* Use the space reclaimed from the chapter rail without stretching long lines. */\n@media (min-width: 1001px) {\n  .layout[data-sidebar-collapsed] #reader article {\n    max-width: clamp(43rem, calc(var(--size) * 40), 60rem);\n  }\n  .layout[data-sidebar-collapsed] #reader:is([data-mode=\"paged\"], [data-writing=\"vertical\"]) article {\n    max-width: 78rem;\n  }\n}\n#reader[data-mode=\"paged\"][data-writing=\"horizontal\"][data-page-layout=\"double\"] article { max-width: 78rem; }\n.layout[data-sidebar-collapsed] #reader[data-mode=\"paged\"][data-writing=\"horizontal\"][data-page-layout=\"single\"] article { max-width: clamp(43rem, calc(var(--size) * 40), 60rem); }\n</style>\n</head>\n<body>\n<header>\n  <button type=\"button\" id=\"sidebar-toggle\" class=\"tool\" aria-controls=\"chapter-sidebar\" aria-expanded=\"true\">收合章節欄</button>\n  <span class=\"brand\"><i class=\"brandmark\" aria-hidden=\"true\"></i>KomaGlide</span>\n  <span class=\"header-work\" id=\"header-work\"></span>\n  <button id=\"reader-close\" class=\"tool\" hidden>返回原站</button>\n</header>\n<div class=\"layout\" id=\"reader-layout\">\n  <aside id=\"chapter-sidebar\" aria-label=\"作品與目錄\">\n    <div class=\"cover\"><small id=\"work-source\"></small><strong id=\"work-title\">潮汐郵局</strong></div>\n    <div class=\"contents-title\"><h2>章節目錄</h2><small id=\"chapter-count\"></small></div>\n    <nav id=\"toc\" aria-label=\"章節目錄\"></nav>\n  </aside>\n  <main id=\"reader\" tabindex=\"0\" aria-labelledby=\"chapter-title\">\n    <article>\n      <div class=\"chapter-heading\"><span class=\"chapter-label\" id=\"number\"></span><h1 id=\"chapter-title\" tabindex=\"-1\"></h1></div>\n      <p class=\"meta\" id=\"meta\"></p><p id=\"chapter-status\" role=\"status\" hidden></p><div class=\"prose\" id=\"prose\"></div>\n      <div id=\"chapter-end\"></div>\n    </article>\n  </main>\n</div>\n<footer>\n  <button id=\"contents-open\" class=\"tool\" aria-haspopup=\"dialog\">目錄</button>\n  <nav id=\"steps\" aria-label=\"閱讀導覽\">\n    <button class=\"step\" id=\"previous\">上一章</button>\n    <div class=\"progress\"><span id=\"progress-label\">本章進度</span><span id=\"percent\">0%</span><progress id=\"bar\" max=\"100\" value=\"0\" aria-label=\"本章進度\"></progress></div>\n    <button class=\"step\" id=\"next\">下一章</button>\n  </nav>\n  <button id=\"settings-open\" class=\"tool\" aria-haspopup=\"dialog\"><b aria-hidden=\"true\">Aa</b>閱讀設定</button>\n</footer>\n<dialog id=\"contents\" aria-labelledby=\"contents-title\">\n  <div class=\"contents-controls\">\n    <div class=\"dialog-head\"><h2 id=\"contents-title\">章節目錄</h2><button id=\"contents-close\" aria-label=\"關閉目錄\" autofocus>×</button></div>\n    <input class=\"chapter-search\" id=\"chapter-search\" type=\"search\" aria-label=\"搜尋章名或章節序號\"\n      placeholder=\"搜尋章名或章節序號\" enterkeyhint=\"search\" autocomplete=\"off\">\n    <div class=\"contents-actions\">\n      <p id=\"chapter-results\" role=\"status\" aria-atomic=\"true\"></p>\n      <button id=\"locate-chapter\">目前章節</button>\n    </div>\n  </div>\n  <nav id=\"mobile-toc\" aria-label=\"章節清單\"></nav>\n</dialog>\n<dialog id=\"settings\" aria-labelledby=\"settings-title\">\n  <div class=\"dialog-head\"><h2 id=\"settings-title\">閱讀設定</h2><button aria-label=\"關閉設定\">×</button></div>\n  <div class=\"setting\"><label for=\"mode\">閱讀模式</label><select id=\"mode\" aria-describedby=\"gesture-hint\"><option value=\"scroll\">連續捲動</option><option value=\"paged\">逐頁翻閱</option></select><p class=\"gesture-hint\" id=\"gesture-hint\" hidden></p></div>\n  <div class=\"setting\"><label for=\"writing\">文字排列</label><select id=\"writing\"><option value=\"horizontal\">橫排（左起）</option><option value=\"vertical\">直排（右起）</option></select></div>\n  <div class=\"setting\" id=\"page-layout-setting\" hidden><label for=\"page-layout\">頁面配置</label><select id=\"page-layout\" aria-describedby=\"page-layout-hint\"><option value=\"auto\">自動</option><option value=\"single\">單頁</option><option value=\"double\">雙頁</option></select><p class=\"gesture-hint\" id=\"page-layout-hint\">雙頁由左讀到右，每次翻兩頁。空間不足時會顯示單頁。</p></div>\n  <div class=\"setting\"><label for=\"size\">字級<output id=\"size-output\" for=\"size\"></output></label><input type=\"range\" id=\"size\" min=\"16\" max=\"30\" step=\"1\" value=\"20\"></div>\n  <div class=\"setting\"><label for=\"leading\">行距</label><select id=\"leading\"><option value=\"1.65\">緊湊</option><option value=\"1.95\" selected>標準</option><option value=\"2.25\">寬鬆</option></select></div>\n  <fieldset class=\"palettes\"><legend>閱讀配色</legend>\n    <p class=\"palette-group\" id=\"light-label\">淺色</p>\n    <div class=\"palette-row\" role=\"group\" aria-labelledby=\"light-label\">\n      <label data-theme=\"paper\"><input type=\"radio\" name=\"theme\" value=\"paper\" checked>紙白</label>\n      <label data-theme=\"sepia\"><input type=\"radio\" name=\"theme\" value=\"sepia\">暖茶</label>\n      <label data-theme=\"sage\"><input type=\"radio\" name=\"theme\" value=\"sage\">鼠尾草</label>\n    </div>\n    <p class=\"palette-group\" id=\"dark-label\">深色</p>\n    <div class=\"palette-row\" role=\"group\" aria-labelledby=\"dark-label\">\n      <label data-theme=\"night\"><input type=\"radio\" name=\"theme\" value=\"night\">墨綠</label>\n      <label data-theme=\"navy\"><input type=\"radio\" name=\"theme\" value=\"navy\">午夜藍</label>\n      <label data-theme=\"black\"><input type=\"radio\" name=\"theme\" value=\"black\">純黑</label>\n    </div>\n  </fieldset>\n</dialog>\n\n\n</body>\n</html>\n", 'text/html');
  let readerRoot;
  function saveResume() {
    const saved = JSON.stringify({url: location.href, workId: source.workId,
      workTitle: source.workTitle, siteName: source.siteName, closeLabel: source.closeLabel,
      returnUrl: source.returnUrl,
      chapters: source.chapters.map(({id, title, order, titleEdited}) => ({id, title, order, titleEdited}))});
    readerRoot?.setAttribute(novelResumeAttribute, saved);
    try { sessionStorage.setItem(novelResumeKey, saved); } catch { /* DOM recovery still works. */ }
  }
  function clearResume() {
    readerRoot?.removeAttribute(novelResumeAttribute);
    try { sessionStorage.removeItem(novelResumeKey); } catch { /* Storage can be unavailable. */ }
  }
  document.addEventListener('visibilitychange', saveResume, {signal: request.signal});
  window.addEventListener('pagehide', saveResume, {signal: request.signal});
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) {
    const original = document.documentElement;
    const scroll = [window.scrollX, window.scrollY];
    const root = document.importNode(shell.documentElement, true);
    readerRoot = root;
    root.setAttribute('data-komaglide-started', '');
    saveResume();
    if (original) original.replaceWith(root);
    else document.appendChild(root);
    function dispose() {
      if (request.signal.aborted) return;
      request.abort();
      clearResume();
      if (original) root.replaceWith(original);
      else root.remove();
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
  readerRoot = overlay;
  saveResume();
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
    clearResume();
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

function openShelfNovel(chapter, related, close, {preferences, resume = false, closeLabel = t('backToLibrary'),
  returnUrl = new URL(SHELF_HASH + 'shelf', location.href).href} = {}) {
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
      titleEdited: Boolean(item.chapterTitleEdited),
      url: adapter.chapterUrl(workId, item.key[2], address).href})),
    workTitle: chapter.workTitle,
    workId,
    siteName: site,
    initialChapter: resume ? undefined : initialChapter,
    storageKey: novelStorageKey(adapter, workId),
    preferences,
    closeLabel,
    returnUrl,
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
  root.querySelectorAll('[data-komaglide-novel-launch]').forEach(button => button.remove());
  const launch = document.createElement('button');
  launch.setAttribute('data-komaglide-novel-launch', '');
  launch.type = 'button';
  launch.textContent = 'KomaGlide 小說閱讀器';
  launch.style.cssText = 'margin:8px 0 14px;padding:8px 14px;border:1px solid #305c46;border-radius:5px;color:#fff;background:#305c46;font:600 14px system-ui;cursor:pointer';
  if (book.launchContainer) {
    launch.style.cssText += ';display:block;min-height:44px;max-width:100%;margin:8px 0 0';
    book.launchContainer.append(launch);
  } else book.title.after(launch);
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
  registerMenu('KomaGlide 小說閱讀器', () => {
    if (active) window.focus();
    else void launch.onclick();
  });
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


  function detectChapter(root = document, address = new URL(location.href)) {
    for (const adapter of siteAdapters) {
      const found = adapter(root, address);
      if (!found) continue;
      const base = webUrl(root.querySelector('base[href]')?.getAttribute('href'), address);
      const baseURL = base?.origin === address.origin ? base.href : address.href;
      function nextLink(override, selector) {
        const candidates = override === undefined
          ? [...root.querySelectorAll(selector)].map(a => a.getAttribute('href') || a.dataset.nextPage || a.dataset.nextChapter)
          : [override];
        for (const candidate of candidates) {
          const next = webUrl(candidate, baseURL);
          if (!next || next.origin !== address.origin || next.href.split('#')[0] === address.href.split('#')[0]) continue;
          next.hash = '';
          return next.href;
        }
        return null;
      }
      return {...found, baseURL,
        nextPage: nextLink(found.nextPage, '[data-next-page], a[rel~="next-page"]'),
        nextChapter: nextLink(found.nextChapter, '[data-next-chapter], a[rel~="next"]:not([data-next-page]), link[rel~="next"]:not([data-next-page])')};
    }
    return null;
  }

  function pageFor(chapter, entry, live = false) {
    const {img, index} = entry;
    const selected = img.currentSrc || img.getAttribute('src');
    const lazy = webUrl(entry.lazyImageUrl, chapter.baseURL);
    const selectedUrl = webUrl(selected, chapter.baseURL);
    let sourceIsSelected = lazy && lazy.href === selectedUrl?.href;
    if (lazy && !sourceIsSelected && selectedUrl && lazy.href === webUrl(img.getAttribute('src'), chapter.baseURL)?.href) {
      const sources = [img, ...(img.closest('picture')?.querySelectorAll('source') || [])];
      sourceIsSelected = sources.some(node => node.getAttribute('srcset')?.split(',').some(candidate =>
        webUrl(candidate.trim().split(/\s+/)[0], chapter.baseURL)?.href === selectedUrl.href));
    }
    if (live && lazy && !sourceIsSelected) return null;
    const src = live ? selected : entry.imageUrl || (sourceIsSelected ? selected : lazy?.href) || img.dataset.src || img.dataset.lazySrc ||
      selected || img.getAttribute('srcset')?.split(',')[0]?.trim().split(/\s+/)[0];
    const url = webUrl(src, chapter.baseURL);
    // A lazy reader may not have published src yet; the offline copy is keyed
    // by chapter and page number and can still be read without a URL.
    if (live && !url) return null;
    if (live && entry.imageUrl && webUrl(entry.imageUrl, chapter.baseURL)?.href !== url.href) return null;
    return {...chapterInfo(chapter), index, imageUrl:url?.href || '', confirmedSource: Boolean(lazy)};
  }
  function chapterInfo({chapterId, chapterTitle, chapterSubtitle, chapterUrl, workId, workTitle, total}) {
    return {site: location.origin, chapterId, chapterTitle, chapterSubtitle, chapterUrl, workId, workTitle,
      workKnown: Boolean(workId), total};
  }
  function checkedMime(value) {
    const mime = (value || '').split(';')[0].trim().toLowerCase();
    if (!MIME.test(mime)) throw new Error(t('unsupportedImage'));
    return mime;
  }

  function comic8ImageUrl(value, address, fallbackChapter) {
    if (address.origin !== 'https://articles.onemoreplace.tw') return null;
    const work = address.pathname.match(/^\/online\/new-(\d+)\.html$/);
    if (!work) return null;
    const url = webUrl(value, address);
    if (!url || !/^https:\/\/img\d+\.8comic\.com$/.test(url.origin)) return null;
    const image = url.pathname.match(/^\/\d+\/(\d+)\/(\d+(?:\.\d+|[a-z])?)\/\d+_[\w-]+\.jpg$/i);
    const chapter = new URL(address.href).searchParams.get('ch') ?? fallbackChapter;
    return image?.[1] === work[1] && image[2] === chapter ? url : null;
  }

  function fetchPublicImage(url, readerOrigin) {
    return new Promise((resolve, reject) => {
      const fail = () => reject(new Error(t('imageReadFailed')));
      const xhr = GM_xmlhttpRequest({url: url.href, method: 'GET', responseType: 'blob',
        anonymous: true, timeout: 30_000, redirect: 'error',
        ...(readerOrigin ? {headers: {Referer: readerOrigin + '/'}} : {}),
        onprogress(event) { if (event.loaded > IMAGE_LIMIT) { xhr.abort(); fail(); } },
        onload(response) {
          try {
            const blob = response.response;
            if (response.status !== 200) return reject(new Error(t('imageHttpStatus', {status: response.status})));
            if (readerOrigin && /^cache-control:[^\r\n]*\bno-store\b/im.test(response.responseHeaders || '')) {
              return reject(new Error(t('onlineOnly')));
            }
            if (!blob || !blob.size || blob.size > IMAGE_LIMIT) return fail();
            const mime = checkedMime(blob.type);
            resolve(blob.type === mime ? blob : blob.slice(0, blob.size, mime));
          } catch (err) { reject(err); }
        }, ontimeout: fail, onabort: fail, onerror: fail});
    });
  }

  async function fetchImage(page) {
    const url = new URL(page.imageUrl);
    if (ehOrigins.has(location.origin) && ehImageUrl(url, location)) {
      return fetchPublicImage(url, location.origin);
    }
    if (location.origin === nhOrigin && nhRoute.exec(location.pathname)?.[1] === page.chapterId &&
        nhImageUrl(url, location, page.index)) return fetchPublicImage(url, nhOrigin);
    if (manhuaguiOrigins.has(location.origin) &&
        location.pathname === '/comic/' + page.workId + '/' + page.chapterId + '.html' &&
        manhuaguiImageUrl(url, location)) return fetchPublicImage(url, location.origin);
    if (manhuapiSite(location) && manhuapiChapterRoute.test(location.pathname)) {
      const chapter = new URL(page.chapterUrl);
      if (chapter.origin === location.origin && manhuapiChapterRoute.exec(chapter.pathname)?.[1] === page.chapterId &&
          manhuapiImageUrl(url, location)) return fetchPublicImage(url, location.origin);
    }
    if (['https://img7.8comic.com', 'https://img9.8comic.com'].includes(url.origin)) {
      const canonical = new URL(page.chapterUrl);
      const fallback = canonical.origin === location.origin && canonical.pathname === location.pathname
        ? canonical.searchParams.get('ch') : null;
      if (comic8ImageUrl(url, location, fallback)) return fetchPublicImage(url);
    }
    let response;
    try {
      response = await fetch(url.href, {cache: 'force-cache', credentials: 'same-origin', signal: AbortSignal.timeout(30_000)});
    } catch (error) {
      if (/^(?:www\.)?xkcd\.com$/i.test(location.hostname) && url.origin === 'https://imgs.xkcd.com' && url.pathname.startsWith('/comics/')) {
        return fetchPublicImage(url);
      }
      throw error;
    }
    if (!response.ok) throw new Error(t('imageHttpFailed', {status: response.status}));
    const mime = checkedMime(response.headers.get('content-type'));
    const stream = response.body.getReader();
    const parts = [];
    let size = 0;
    try {
      while (true) {
        const {done, value} = await stream.read();
        if (done) break;
        size += value.length;
        if (size > IMAGE_LIMIT) { await stream.cancel(); throw new Error(t('imageTooLarge')); }
        parts.push(value);
      }
    } finally { stream.releaseLock(); }
    if (!size) throw new Error(t('blankImage'));
    return new Blob(parts, {type: mime});
  }

  const inFlightWrites = new Map();
  const chapterSubtitles = new Map();
  function capture(page) {
    const key = JSON.stringify([page.site, page.workId, page.chapterId, page.index]);
    if (!inFlightWrites.has(key)) {
      const task = (async () => {
        const blob = await runSiteRequest(() => fetchImage(page));
        try {
          const chapterSubtitle = chapterSubtitles.get(page.chapterUrl) ?? page.chapterSubtitle;
          const evicted = await putPage({...page, chapterSubtitle}, blob);
          notifyPageSaved(page, evicted);
          void rememberSite();
          return {blob};
        } catch (storageError) {
          return {blob, storageError};
        }
      })().finally(() => inFlightWrites.delete(key));
      inFlightWrites.set(key, task);
    }
    return inFlightWrites.get(key);
  }

  async function saveLoaded(page) {
    if ((await lookupPage(page, false)).exists) {
      void rememberSite();
      return;
    }
    const {storageError} = await capture(page);
    if (storageError) throw storageError;
  }

  function element(tag, text, className) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function button(text, action) {
    const el = element('button', text);
    el.type = 'button';
    el.addEventListener('click', action);
    return el;
  }

  // This module is also bundled into the userscript's isolated reader dialog.
const readerPreferencesKey = 'komaglide.reader.preferences.v1';

function readReaderPreferences(fallback = {}) {
  let stored;
  try { stored = JSON.parse(localStorage.getItem(readerPreferencesKey)); } catch { /* Storage may be unavailable. */ }
  const saved = { ...fallback, ...stored };
  return {
    mode: ['single', 'double'].includes(saved.mode) ? saved.mode : 'scroll',
    theme: ['light', 'dark'].includes(saved.theme) ? saved.theme : 'system',
    direction: saved.direction === 'ltr' ? 'ltr' : 'rtl',
    tapToTurn: saved.tapToTurn !== false,
    thumbnailSize: ['small', 'large'].includes(saved.thumbnailSize) ? saved.thumbnailSize : 'medium',
  };
}

function writeReaderPreferences(preferences) {
  try { localStorage.setItem(readerPreferencesKey, JSON.stringify(preferences)); } catch { /* Keep the choice for this reader. */ }
}

function comicProgressKey(key) { return 'komaglide.reader.page.' + JSON.stringify(key); }

function readComicPosition(key) {
  try {
    const page = Number(localStorage.getItem(comicProgressKey(key)));
    return Number.isSafeInteger(page) && page > 0 ? page : null;
  } catch { return null; }
}

function writeComicPosition(key, page) {
  try { localStorage.setItem(comicProgressKey(key), String(page)); } catch { /* Keep reading if storage is unavailable. */ }
}

function watchReaderTheme(paint, signal) {
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
  let choice = 'system';
  function apply() {
    paint(choice === 'system' ? (systemDark.matches ? 'dark' : 'light') : choice);
  }
  systemDark.addEventListener('change', apply, { signal });
  return theme => { choice = theme; apply(); };
}

async function makeReaderThumbnail(blob, size = 'medium') {
  if (!blob) return null;
  const bitmap = await createImageBitmap(blob);
  try {
    const large = size === 'large';
    const scale = Math.min(1, (large ? 512 : 192) / bitmap.width, (large ? 682 : 256) / bitmap.height);
    if (scale === 1 && blob.size <= 64 * 1024) return blob;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', large ? .84 : .78));
  } finally { bitmap.close(); }
}

function readerButton(label, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', action);
  return button;
}

// Reads already sent to the library may finish after a picker closes or reopens.
let activeThumbnailReads = 0;
const thumbnailPumps = new Set();

// Only the visible rows of one group need decoded thumbnails and Blob URLs.
function openThumbnailPicker(container, { total, current, direction, thumbnailSize, onThumbnailSize, getThumbnail, onPick, onClose }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'kg-thumb-picker';
  dialog.setAttribute('aria-label', t('thumbnails'));
  const header = document.createElement('div');
  header.className = 'kg-thumb-head';
  const heading = document.createElement('strong');
  heading.textContent = t('thumbnails');
  const range = document.createElement('span');
  range.className = 'kg-thumb-range';
  const sizeLabel = document.createElement('label');
  sizeLabel.className = 'kg-thumb-size';
  const sizeMenu = document.createElement('select');
  sizeMenu.setAttribute('aria-label', t('thumbnailSize'));
  for (const value of ['small', 'medium', 'large']) {
    sizeMenu.add(new Option(t(value), value));
  }
  sizeMenu.value = thumbnailSize;
  sizeLabel.append(t('thumbnailSize'), sizeMenu);
  const close = readerButton(t('close'), dispose);
  close.setAttribute('aria-label', t('closeThumbnails'));
  header.append(heading, range, sizeLabel, close);
  const grid = document.createElement('div');
  grid.className = 'kg-thumb-grid';
  grid.dir = direction;
  grid.dataset.size = thumbnailSize;
  const footer = document.createElement('div');
  footer.className = 'kg-thumb-footer';
  const batch = 60;
  let start = current - ((current - 1) % batch);
  const back = readerButton(t('previousBatch'), () => show(start - batch, start - 1));
  const more = readerButton(t('nextBatch'), () => show(start + batch, start + batch));
  footer.append(back, more);
  footer.hidden = total <= batch;
  dialog.append(header, grid, footer);
  container.append(dialog);

  const waiting = new Set();
  const entries = new Map();
  let closed = false;
  let lastFocusedTile;
  grid.addEventListener('focusin', event => { lastFocusedTile = event.target.closest('button[data-page]'); });
  function resize(size) {
    if (grid.dataset.size === size) return;
    const viewport = grid.getBoundingClientRect();
    const inView = tile => {
      const box = tile.getBoundingClientRect();
      return box.bottom > viewport.top && box.top < viewport.bottom;
    };
    // Keep the page being browsed in view even after the grid changes its column count.
    const anchor = lastFocusedTile && grid.contains(lastFocusedTile) && inView(lastFocusedTile)
      ? lastFocusedTile : Array.from(grid.children).find(inView);
    const offset = anchor ? anchor.getBoundingClientRect().top - viewport.top : 0;
    sizeMenu.value = size;
    grid.dataset.size = size;
    if (anchor) {
      const box = anchor.getBoundingClientRect();
      const top = Math.max(0, Math.min(offset, grid.clientHeight - box.height));
      grid.scrollTop += box.top - grid.getBoundingClientRect().top - top;
    }
    if (size === 'large') {
      for (const [tile, entry] of entries) {
        if (entry.visible && entry.url && !entry.large && !entry.loading) waiting.add(tile);
      }
      pump();
    }
  }
  sizeMenu.addEventListener('change', () => onThumbnailSize(sizeMenu.value));
  function release(tile) {
    waiting.delete(tile);
    const entry = entries.get(tile);
    if (!entry) return;
    entry.visible = false;
    if (entry.url) URL.revokeObjectURL(entry.url);
    entry.url = null;
    if (!entry.loading) entries.delete(tile);
    tile.firstElementChild.replaceChildren();
  }
  async function load(tile, entry, large) {
    const frame = tile.firstElementChild;
    let url;
    try {
      const blob = await getThumbnail(Number(tile.dataset.page), large ? 'large' : 'medium');
      if (!entry.visible) return;
      if (!blob) {
        if (!entry.url) frame.textContent = t('noPreview');
        return;
      }
      const img = document.createElement('img');
      img.alt = '';
      img.draggable = false;
      url = URL.createObjectURL(blob);
      img.src = url;
      await img.decode();
      if (!entry.visible) return;
      frame.replaceChildren(img);
      if (entry.url) URL.revokeObjectURL(entry.url);
      entry.url = url;
      entry.large = large;
      url = null;
    } catch {
      if (entry.visible && !entry.url) frame.textContent = t('noPreview');
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  }
  function pump() {
    while (!closed && activeThumbnailReads < 2 && waiting.size) {
      const tile = waiting.values().next().value;
      waiting.delete(tile);
      const entry = entries.get(tile);
      const large = grid.dataset.size === 'large';
      if (entry.loading || (entry.url && (entry.large || !large))) continue;
      entry.loading = true;
      activeThumbnailReads++;
      load(tile, entry, large).finally(() => {
        entry.loading = false;
        if (!entry.visible) entries.delete(tile);
        else if (!large && entry.url && grid.dataset.size === 'large') waiting.add(tile);
        activeThumbnailReads--;
        for (const next of thumbnailPumps) next();
      });
    }
  }
  thumbnailPumps.add(pump);
  const observer = new IntersectionObserver(changes => {
    for (const { target, isIntersecting } of changes) {
      if (!grid.contains(target)) continue;
      if (!isIntersecting) release(target);
      else {
        const entry = entries.get(target) || {};
        if (entry.visible) continue;
        entry.visible = true;
        entries.set(target, entry);
        if (!entry.loading) waiting.add(target);
      }
    }
    pump();
  }, { root: grid, rootMargin: '60px 0px' });
  function clearGrid() {
    observer.disconnect();
    observer.takeRecords();
    for (const tile of entries.keys()) release(tile);
    grid.replaceChildren();
  }
  function show(first, focusPage) {
    clearGrid();
    start = first;
    const last = Math.min(total, start + batch - 1);
    range.textContent = total <= batch
      ? t(total === 1 ? 'pageCountOne' : 'pageCount', {count: total})
      : t('pageRange', {start, end: last, total});
    back.disabled = start === 1;
    more.disabled = last === total;
    for (let page = start; page <= last; page++) {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'kg-thumb-page';
      tile.dataset.page = page;
      tile.setAttribute('aria-label', t('pageNumber', {page}));
      if (page === current) tile.setAttribute('aria-current', 'page');
      const frame = document.createElement('span');
      frame.className = 'kg-thumb-frame';
      const label = document.createElement('span');
      label.textContent = String(page);
      tile.append(frame, label);
      grid.append(tile);
      observer.observe(tile);
    }
    const focus = grid.children[focusPage - start];
    focus.focus({ preventScroll: true });
    focus.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  grid.addEventListener('click', event => {
    const tile = event.target.closest('button[data-page]');
    if (!tile) return;
    dispose();
    onPick(Number(tile.dataset.page));
  });
  grid.addEventListener('keydown', event => {
    const tile = event.target.closest('button[data-page]');
    if (!tile) return;
    const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const step = { ArrowRight: direction === 'rtl' ? -1 : 1, ArrowLeft: direction === 'rtl' ? 1 : -1,
      ArrowUp: -cols, ArrowDown: cols }[event.key];
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    const target = Math.min(total, Math.max(1, Number(tile.dataset.page) + step));
    if (target < start || target >= start + batch) show(target - ((target - 1) % batch), target);
    else grid.children[target - start].focus();
  });
  function dispose() {
    if (closed) return;
    closed = true;
    thumbnailPumps.delete(pump);
    if (dialog.open) dialog.close();
    clearGrid();
    dialog.remove();
    onClose();
  }
  dialog.addEventListener('close', dispose, { once: true });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    dispose();
  });
  dialog.showModal();
  show(start, current);
  return { close: dispose, resize };
}

function bindPageGestures(target, { enabled, tapEnabled, navigate, toggleControls }, listen) {
  const interactive = 'a, button, input, select, textarea, [contenteditable="true"]';
  let press;

  function isTap(event, down) {
    return down && !down.moved && !event.defaultPrevented && event.button === 0 &&
      event.timeStamp - down.time <= 650 &&
      Math.hypot(event.clientX - down.x, event.clientY - down.y) <= 12 &&
      !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey &&
      !event.target.closest(interactive);
  }
  function horizontalFraction(event) {
    const rect = target.getBoundingClientRect();
    return (event.clientX - rect.left) / rect.width;
  }
  function isCenter(x) { return x >= 1 / 3 && x <= 2 / 3; }

  target.addEventListener('pointerdown', event => {
    press = enabled() && event.isPrimary && event.button === 0 && !event.target.closest(interactive)
      ? { x: event.clientX, y: event.clientY, id: event.pointerId, time: event.timeStamp, pointerType: event.pointerType,
        moved: false } : null;
  }, listen);
  target.addEventListener('pointermove', event => {
    if (press?.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 12) {
      press.moved = true;
    }
  }, listen);
  target.addEventListener('pointerup', event => {
    if (press?.pointerType !== 'touch' || press.id !== event.pointerId) return;
    // Some touch interactions never generate a click. Consume the tap here.
    if (enabled() && isTap(event, press) && isCenter(horizontalFraction(event))) {
      press = null;
      toggleControls();
      return;
    }
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    if (Math.abs(dx) < 48 || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
    press = null; // A subsequent click must not also turn the page.
    if (enabled() && !event.defaultPrevented) navigate(dx > 0 ? 'left' : 'right');
  }, listen);
  for (const type of ['pointercancel', 'dragstart', 'contextmenu']) {
    target.addEventListener(type, () => { press = null; }, listen);
  }
  target.addEventListener('click', event => {
    const down = press;
    press = null;
    // WebKit can dispatch a mouse click with a different pointer ID after a touch.
    const touchClick = down?.pointerType === 'touch' && event.pointerType === 'mouse';
    if (!enabled() || !isTap(event, down) || event.detail === 0 ||
        (!touchClick && event.pointerId != null && event.pointerId !== down.id)) return;
    const x = horizontalFraction(event);
    if (isCenter(x)) toggleControls();
    else if (tapEnabled()) {
      if (x >= 0 && x < 1 / 3) navigate('left');
      else if (x > 2 / 3 && x <= 1) navigate('right');
    }
  }, listen);
}

function mountReaderControls(container, options) {
  const { keyTarget, themeTarget, onMode, onTheme, onTurn } = options;
  const toolbar = document.createElement('div');
  toolbar.className = 'kg-reader-controls';
  const lifetime = new AbortController();
  const listen = { signal: lifetime.signal };
  const setTheme = themeTarget && watchReaderTheme(theme => {
    themeTarget.dataset.readerTheme = theme;
  }, lifetime.signal);
  let state = { mode: 'scroll', theme: 'system', direction: 'rtl', tapToTurn: true, current: 1, total: 0 };
  let first = 1;
  let stride = 1;
  let picker;
  let openDrawer;
  const restoreExtras = [];

  function setDrawer(next, returnFocus = false) {
    const previous = openDrawer;
    if (previous) {
      previous.panel.hidden = true;
      previous.toggle.setAttribute('aria-expanded', 'false');
    }
    openDrawer = next;
    if (next) {
      next.panel.hidden = false;
      next.toggle.setAttribute('aria-expanded', 'true');
    } else if (returnFocus) previous?.toggle.focus({ preventScroll: true });
  }

  function drawer(side, title, shortTitle) {
    const wrapper = document.createElement('div');
    wrapper.className = 'kg-edge kg-edge-' + side;
    const panel = document.createElement('section');
    panel.id = 'kg-' + side + '-panel';
    panel.className = 'kg-edge-panel';
    panel.hidden = true;
    const heading = document.createElement('h2');
    heading.id = panel.id + '-title';
    heading.textContent = title;
    panel.setAttribute('aria-labelledby', heading.id);
    panel.append(heading);
    const toggle = readerButton(shortTitle, () => setDrawer(openDrawer === entry ? null : entry));
    toggle.className = 'kg-edge-toggle';
    toggle.title = title;
    toggle.setAttribute('aria-label', title);
    toggle.setAttribute('aria-controls', panel.id);
    toggle.setAttribute('aria-expanded', 'false');
    const entry = { panel, toggle };
    wrapper.append(toggle, panel);
    toolbar.append(wrapper);
    return entry;
  }

  // The chapter links, title, and exit action belong to the surrounding reader.
  // Put them back when navigating to another chapter or refreshing its cache.
  function attachExtras(panel, nodes) {
    if (!nodes?.length) return;
    const extras = document.createElement('div');
    extras.className = 'kg-edge-extras';
    for (const node of nodes) {
      const marker = document.createComment('reader control');
      node.before(marker);
      extras.append(node);
      restoreExtras.push(() => marker.replaceWith(node));
    }
    panel.append(extras);
  }

  const settings = drawer('left', t('readerSettings'), t('settings'));
  const navigation = drawer('right', t('pageNavigation'), t('navigation'));

  function menu(name, choices, change) {
    const label = document.createElement('label');
    const select = document.createElement('select');
    select.setAttribute('aria-label', name);
    for (const [value, text] of choices) select.add(new Option(text, value));
    select.addEventListener('change', () => change(select.value), listen);
    label.append(name, select);
    settings.panel.append(label);
    return select;
  }

  const mode = menu(t('readingMode'), [['scroll', t('verticalScroll')], ['single', t('singlePage')], ['double', t('doublePage')]], onMode);
  if (options.onBufferMode) {
    const buffer = menu(t('bufferMode'), [['chapter', t('bufferChapter')], ['ahead', t('bufferAhead')]], options.onBufferMode);
    buffer.value = options.bufferMode;
  }
  if (options.parallelPreload) {
    const {value, defaultValue, choices, onChange} = options.parallelPreload;
    const pageCount = count => t(count === 1 ? 'pageCountOne' : 'pageCount', {count});
    const preload = menu(t('parallelPreload'), [
      ['default', t('siteDefaultPreload', {pages:pageCount(defaultValue)})],
      ...choices.map(count => [count, pageCount(count)])
    ], onChange);
    preload.value = String(value);
  }
  const theme = menu(t('appearance'), [['system', t('systemTheme')], ['light', t('lightTheme')], ['dark', t('darkTheme')]], onTheme);
  const direction = menu(t('pageDirection'), [['rtl', t('rtl')], ['ltr', t('ltr')]], options.onDirection);
  const tapLabel = document.createElement('label');
  const tap = document.createElement('input');
  tap.type = 'checkbox';
  tap.addEventListener('change', () => options.onTapToTurn(tap.checked), listen);
  tapLabel.append(tap, t('tapToTurn'));
  const browse = readerButton(t('thumbnails'), () => {
    if (picker || state.total < 1) return;
    const current = Math.max(1, Math.min(options.getCurrentPage(), state.total));
    picker = openThumbnailPicker(toolbar, { ...state, current, getThumbnail: options.getThumbnail,
      onThumbnailSize: options.onThumbnailSize,
      onPick: page => { setDrawer(null, true); options.onPick(page); },
      onClose: () => { picker = null; } });
  });
  browse.setAttribute('aria-haspopup', 'dialog');
  settings.panel.append(tapLabel);
  attachExtras(settings.panel, options.settingsExtras);
  const restart = readerButton(t('readFromStart'), () => {
    setDrawer(null, true);
    options.onPick(1);
  });
  navigation.panel.append(browse, restart);
  const pager = document.createElement('span');
  pager.className = 'kg-page-turns';
  function turn(step) {
    const target = first + step * stride;
    if (state.mode !== 'scroll' && target >= 1 && target <= state.total) onTurn(target);
  }
  function sideStep(side) { return (side === 'left') === (state.direction === 'rtl') ? 1 : -1; }
  options.tapTarget.classList.add('kg-page-gestures');
  bindPageGestures(options.tapTarget, {
    enabled: () => !picker,
    tapEnabled: () => state.tapToTurn,
    toggleControls() {
      if (openDrawer) setDrawer(null, true);
      else toolbar.hidden = !toolbar.hidden;
    },
    navigate(side) {
      if (openDrawer) return;
      const step = sideStep(side);
      if (state.mode !== 'scroll') { turn(step); return; }
      const target = options.getCurrentPage() + step;
      if (target >= 1 && target <= state.total) options.onPick(target);
    },
  }, listen);
  const previous = readerButton(t('previousPage'), () => turn(-1));
  const next = readerButton(t('nextPage'), () => turn(1));
  const count = document.createElement('span');
  count.className = 'kg-page-count';
  count.setAttribute('aria-live', 'polite');
  pager.append(previous, count, next);
  navigation.panel.append(pager);
  attachExtras(navigation.panel, options.navigationExtras);
  if (options.progressIndicator) toolbar.append(options.progressIndicator);
  container.append(toolbar);

  keyTarget.addEventListener('click', event => {
    if (!openDrawer || picker || event.composedPath().includes(toolbar)) return;
    event.preventDefault();
    event.stopPropagation();
    setDrawer(null, true);
  }, { capture: true, signal: lifetime.signal });
  keyTarget.addEventListener('keydown', event => {
    if (event.key === 'Escape' && picker && !event.defaultPrevented) {
      event.preventDefault();
      event.stopPropagation();
      picker.close();
      return;
    }
    if (event.key === 'Escape' && openDrawer && !event.defaultPrevented) {
      event.preventDefault();
      event.stopPropagation();
      setDrawer(null, true);
      return;
    }
    if (picker || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        state.mode === 'scroll' || event.composedPath().some(node =>
          node instanceof Element && (node.matches('select, input, textarea') || node.isContentEditable))) return;
    const step = { ArrowLeft: sideStep('left'), ArrowRight: sideStep('right'), PageDown: 1, PageUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    turn(step);
  }, listen);

  function update(changes) {
    const old = state;
    state = { ...state, ...changes };
    if (state.chapterKey !== old.chapterKey || state.total !== old.total || state.direction !== old.direction) picker?.close();
    else if (state.thumbnailSize !== old.thumbnailSize) picker?.resize(state.thumbnailSize);
    stride = state.mode === 'double' ? 2 : 1;
    const page = Math.max(1, Math.min(state.current, state.total));
    first = page - ((page - 1) % stride);
    const last = Math.min(first + stride - 1, state.total);
    mode.value = state.mode;
    theme.value = state.theme;
    direction.value = state.direction;
    tap.checked = state.tapToTurn;
    const rtl = state.direction === 'rtl';
    tapLabel.title = rtl ? t('tapRtl') : t('tapLtr');
    previous.setAttribute('aria-keyshortcuts', rtl ? 'ArrowRight PageUp' : 'ArrowLeft PageUp');
    next.setAttribute('aria-keyshortcuts', rtl ? 'ArrowLeft PageDown' : 'ArrowRight PageDown');
    setTheme?.(state.theme);
    browse.disabled = state.total < 1;
    restart.disabled = state.total < 1;
    pager.hidden = state.mode === 'scroll';
    pager.dataset.direction = state.direction;
    previous.disabled = first <= 1;
    next.disabled = last >= state.total;
    const range = first < last ? first + '–' + last : first;
    count.textContent = state.total ? range + ' / ' + state.total : '0 / 0';
  }
  update({ mode: options.mode || 'scroll', theme: options.theme || 'system', direction: options.direction || 'rtl',
    tapToTurn: options.tapToTurn !== false, thumbnailSize: options.thumbnailSize || 'medium',
    current: options.current || 1, total: options.total || 0 });
  return { update, destroy() {
    picker?.close();
    lifetime.abort();
    options.tapTarget.classList.remove('kg-page-gestures');
    for (const restore of restoreExtras) restore();
    if (themeTarget) delete themeTarget.dataset.readerTheme;
    toolbar.remove();
  } };
}


  const readerCSS = `
    :host {color-scheme:light; font:15px/1.5 "DM Sans","PingFang TC","Microsoft JhengHei",sans-serif; color:#222520}
    *,*::before,*::after {box-sizing:border-box} [hidden] {display:none!important}
    :host,dialog:not(.kg-thumb-picker) {--paper:#f7f6f2;--ink:#222520;--surface:#e9ede2;--line:#9ca79b;--well:#eaece5;--hover:#dbe3d6;--alert:#733b2e;--accent:#39654c}
    dialog[data-reader-theme="dark"] {color-scheme:dark;--paper:#171b18;--ink:#e5e9e2;--surface:#242b24;--line:#636e63;--well:#202620;--hover:#354237;--alert:#eeb9a5;--accent:#a7c8ad}
    button,select {font:inherit;font-size:14px;color:var(--ink);background:var(--paper);border:1px solid var(--line);border-radius:5px;padding:5px 9px}
    button {cursor:pointer} button:hover:not(:disabled),select:hover {background:var(--hover)} button:disabled {cursor:default;opacity:.5}
    :focus-visible {outline:3px solid var(--accent);outline-offset:2px}
    :host(.kg-source-tools) {display:contents!important}
    .dock {
      all:initial;direction:ltr;box-sizing:border-box;font:14px/1.25 "DM Sans","PingFang TC","Microsoft JhengHei",sans-serif;
      --paper:#f7f6f2;--ink:#222520;--muted:#586158;--line:#9ca79b;--surface:#e9ede2;--hover:#dbe3d6;--accent:#39654c;--alert:#733b2e;
      color-scheme:light;z-index:2147483646;right:calc(env(safe-area-inset-right,0px) + 8px);
      max-width:calc(100vw - env(safe-area-inset-left,0px) - env(safe-area-inset-right,0px) - 16px);
      display:flex;align-items:stretch;background:var(--paper);color:var(--ink);
      border:1px solid var(--line);border-radius:8px;box-shadow:0 2px 7px rgb(0 0 0 / 14%);
    }
    .dock,.buffer-progress {
      --floating-bottom-gap:max(8px, var(--floating-toolbar-clearance, 0px), calc(env(safe-area-inset-bottom,0px) + 8px));
      position:fixed;bottom:var(--floating-bottom-gap);
    }
    @supports (height:100dvh) {
      .dock,.buffer-progress {
        top:calc(min(100dvh, var(--floating-visible-bottom, 100dvh)) - var(--floating-bottom-gap));
        bottom:auto;
      }
      .dock {transform:translateY(-100%)}
    }
    @supports (-webkit-touch-callout:none) {
      /* Leave room for iOS/iPadOS browser controls drawn over the page. */
      .dock,.buffer-progress {--floating-toolbar-clearance:48px}
    }
    @media(prefers-color-scheme:dark) {
      .dock {color-scheme:dark;--paper:#171b18;--ink:#e5e9e2;--muted:#b2baaf;--line:#636e63;--surface:#242b24;--hover:#354237;--accent:#a7c8ad;--alert:#eeb9a5}
    }
    .dock button {min-width:44px;min-height:44px;margin:0;padding:4px clamp(6px, 2.5vw, 12px);border:0;border-radius:0;font:inherit;color:var(--ink)}
    .dock button:focus-visible {outline-offset:-3px}
    .dock .dock-reader {border-radius:7px 0 0 7px;background:var(--surface);color:var(--accent);font-weight:700}
    .dock .dock-reader:hover {background:var(--hover)}
    .dock .dock-preload {border-left:1px solid var(--line)}
    .dock .dock-shelf {border-left:1px solid var(--line);border-radius:0 7px 7px 0;text-align:start;font-weight:600}
    @media (min-width:20rem) {
      .dock .dock-reader, .dock .dock-preload {flex-shrink:0;white-space:nowrap}
    }
    .dock-count {display:block;color:var(--muted);font-size:12px;font-weight:400;line-height:1.35;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
    .dock-error {
      position:absolute;right:0;bottom:calc(100% + 5px);width:max-content;max-width:min(300px,calc(100vw - env(safe-area-inset-left,0px) - env(safe-area-inset-right,0px) - 18px));
      max-height:min(8em,35dvh);overflow:auto;overscroll-behavior:contain;margin:0;padding:8px 10px;border:1px solid var(--line);border-radius:6px;
      background:var(--paper);color:var(--alert);font-size:13px;line-height:1.45;overflow-wrap:anywhere;
    }
    .dock-error:empty {display:none}
    .tail {display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap}
    dialog:not(.kg-thumb-picker) {width:100vw;max-width:none;height:100dvh;max-height:none;inset:0;margin:0;border:0;padding:0;background:var(--paper);color:var(--ink);font:inherit;overflow:auto;overscroll-behavior:contain}
    dialog:not(.kg-thumb-picker)::backdrop {background:var(--paper)}
    .source-chapter-title {font-size:15px;font-weight:650;overflow-wrap:anywhere}
    .source-chapter-subtitle {font-size:13px;overflow-wrap:anywhere}
    .buffer-progress {left:50%;transform:translateX(-50%);padding:2px 9px;border-radius:5px;background:var(--paper);color:var(--ink);border:1px solid var(--line);font-size:12px;white-space:nowrap;pointer-events:none}
    @supports (height:100dvh) {
      .buffer-progress {transform:translate(-50%,-100%)}
    }
    .chapter-actions {display:grid;gap:.5rem}
    .chapter-actions [role="status"]:empty {display:none}
    .chapter-boundary {height:1px;pointer-events:none}
    .tail {margin:16px auto;padding:12px;background:var(--surface);border-radius:5px}
    .pages,.tail {width:min(100%,960px);margin-inline:auto}
    h2 {font:600 1.35rem/1.35 "DM Sans","PingFang TC",sans-serif;margin:1.2rem 0;overflow-wrap:anywhere}
    figure {padding:0;margin:0 auto 10px;background:var(--well);width:100%}
    figure img {display:block;max-width:100%;height:auto;margin:auto} figure figcaption {padding:8px;color:var(--alert)}
    .pages figure[data-measured]:empty::before {content:"";display:block;width:min(100%,var(--image-width));aspect-ratio:var(--image-ratio);margin:auto}
    @media (pointer:coarse) {
      dialog:not(.paged) .pages figure img,dialog:not(.paged) .pages figure[data-measured]:empty::before {width:100%}
    }
    label {display:inline-flex;align-items:center;gap:4px;white-space:nowrap} input {accent-color:var(--accent)}
    dialog.paged[open] {overflow:hidden}
    .paged .chapter-boundary {display:none}
    .paged .pages {display:flex;align-items:stretch;direction:rtl;justify-content:center;height:100%;width:100%;gap:2px;overflow:hidden}
    .paged[data-reader-direction="ltr"] .pages {direction:ltr}
    .paged .pages h2 {display:none}
    .paged figure {direction:ltr;display:flex;flex-flow:column;align-items:center;justify-content:center;flex:0 1 auto;width:100%;min-height:0!important;min-width:0;margin:0;background:var(--paper)}
    .paged figure img {width:100%;height:100%;min-height:0;object-fit:contain}
    .paged[data-reader-mode="double"] figure:not(:only-of-type) {max-width:50%}
    .paged figure.spread-single {max-width:100%!important}
    .paged figure.spread-right img {object-position:left center}
    .paged figure.spread-left img {object-position:right center}
    @media(max-width:600px){button,select{font-size:13px}}
    .kg-page-gestures { touch-action: pan-y pinch-zoom; }

.kg-reader-controls input[type="checkbox"] {
  width: 1rem;
  height: 1rem;
  margin: 0;
  padding: 0;
  accent-color: var(--accent);
}
.kg-page-turns[data-direction="rtl"] { flex-direction: row-reverse; }

dialog.kg-thumb-picker {
  position: fixed;
  inset: 0;
  margin: auto;
  box-sizing: border-box;
  width: 94vw;
  height: 92dvh;
  max-width: 100%;
  max-height: 100dvh;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: .6rem;
  background: var(--paper);
  color: var(--ink);
  font: inherit;
  text-align: start;
}
dialog.kg-thumb-picker[open] { display: flex; flex-direction: column; }
.kg-thumb-picker::backdrop { background: rgb(9 14 10 / 68%); }
.kg-thumb-head, .kg-thumb-footer {
  display: flex;
  flex: none;
  align-items: center;
  gap: .75rem;
  padding: .75rem 1rem;
}
.kg-thumb-head { flex-wrap: wrap; border-bottom: 1px solid var(--line); }
.kg-thumb-head strong { font-size: 1.1rem; margin: 0; }
.kg-thumb-range {
  color: var(--muted, var(--ink));
  font-size: .85rem;
  font-variant-numeric: tabular-nums;
}
.kg-thumb-head .kg-thumb-size {
  display: inline-flex;
  align-items: center;
  gap: .4rem;
  margin-inline-start: auto;
  color: var(--muted, var(--ink));
  font-size: .85rem;
  white-space: nowrap;
}
.kg-thumb-size select { min-height: 2.1rem; }
.kg-thumb-footer { justify-content: space-between; border-top: 1px solid var(--line); }
.kg-thumb-grid {
  --tile-min: 6rem;
  display: grid;
  flex: 1 1 0;
  min-height: 0;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--tile-min)), 1fr));
  grid-auto-rows: max-content;
  align-content: start;
  gap: .75rem;
  padding: 1rem;
  overflow-y: auto;
  overscroll-behavior: contain;
  scroll-padding: 1rem;
}
.kg-thumb-grid[data-size="small"] { --tile-min: 4rem; }
.kg-thumb-grid[data-size="large"] { --tile-min: clamp(15rem, 24vw, 26rem); }
.kg-thumb-grid .kg-thumb-page {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: .22rem;
  min-width: 0;
  padding: .25rem;
  border: 1px solid transparent;
  border-radius: .35rem;
  background: transparent;
  color: var(--ink);
  font: inherit;
  font-size: .85rem;
  font-variant-numeric: tabular-nums;
  text-align: center;
  white-space: normal;
  cursor: pointer;
}
.kg-thumb-grid .kg-thumb-page:hover { background: var(--hover); }
.kg-thumb-grid .kg-thumb-page[aria-current="page"] {
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 700;
}
.kg-thumb-frame {
  display: grid;
  place-items: center;
  width: 100%;
  flex: none;
  aspect-ratio: 3 / 4;
  overflow: hidden;
  background: var(--slot, var(--well));
  color: var(--muted, var(--ink));
  font-size: .8rem;
}
.kg-thumb-frame img {
  display: block;
  width: 100%;
  height: 100%;
  min-height: 0;
  object-fit: contain;
}
@media (max-width: 38rem) {
  dialog.kg-thumb-picker { width: calc(100vw - .5rem); height: calc(100dvh - 1rem); }
  .kg-thumb-head { gap: .4rem .6rem; padding: .6rem; }
  .kg-thumb-grid { --tile-min: 4.8rem; gap: .5rem; padding: .65rem; }
  .kg-thumb-grid[data-size="small"] { --tile-min: 3.3rem; }
  .kg-thumb-grid[data-size="large"] { --tile-min: 12rem; }
}
.kg-reader-controls {
  --edge-width: 2.5rem;
  --edge-surface: var(--paper);
  display: contents;
}
.kg-reader-controls[hidden] { display: none; }
.kg-edge, .kg-edge-panel {
  display: flex;
  align-items: center;
}
.kg-edge {
  position: fixed;
  top: 50%;
  transform: translateY(-50%);
  z-index: 8;
  pointer-events: none;
}
.kg-edge-left { left: env(safe-area-inset-left, 0px); }
.kg-edge-right { right: env(safe-area-inset-right, 0px); flex-direction: row-reverse; }
.kg-reader-controls .kg-edge-toggle {
  position: relative;
  padding: .7rem .35rem;
  width: var(--edge-width);
  min-height: 3.8rem;
  display: grid;
  place-items: center;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--edge-surface) 91%, transparent);
  color: var(--ink);
  font: inherit;
  font-size: .8rem;
  font-weight: 600;
  letter-spacing: .1em;
  line-height: 1;
  writing-mode: vertical-rl;
  text-orientation: upright;
  pointer-events: auto;
  cursor: pointer;
}
.kg-edge-left .kg-edge-toggle { border-left: 0; border-radius: 0 .45rem .45rem 0; }
.kg-edge-right .kg-edge-toggle { border-right: 0; border-radius: .45rem 0 0 .45rem; }
.kg-edge-toggle:lang(en) { text-orientation: mixed; }
.kg-reader-controls .kg-edge-toggle:is(:hover, [aria-expanded="true"]) {
  background: var(--hover);
  color: var(--accent);
}
.kg-edge .kg-edge-panel {
  position: absolute;
  width: 15rem;
  max-width: calc(100vw - 2 * var(--edge-width) - 1.25rem);
  max-height: calc(100dvh - 2rem);
  flex-direction: column;
  align-items: stretch;
  gap: .65rem;
  margin: 0;
  padding: 1rem;
  overflow: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--line);
  border-radius: .6rem;
  background: var(--edge-surface);
  color: var(--ink);
  box-shadow: 0 .3rem 1.2rem rgb(0 0 0 / 18%);
  font-size: .9rem;
  line-height: 1.45;
  pointer-events: auto;
}
.kg-edge-panel[hidden] { display: none; }
.kg-edge-left .kg-edge-panel { left: calc(100% + .35rem); }
.kg-edge-right .kg-edge-panel { right: calc(100% + .35rem); }
.kg-edge-panel h2 {
  margin: 0 0 .2rem;
  color: var(--ink);
  font: inherit;
  font-size: 1.05rem;
  font-weight: 700;
}
.kg-edge-panel > label {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .6rem;
  font-size: .875rem;
}
.kg-edge-panel > label > select { max-width: 100%; margin-inline-start: auto; }
.kg-edge-panel > label:has(input) { justify-content: start; }
.kg-edge-extras {
  display: grid;
  gap: .6rem;
  min-width: 0;
  padding-top: .75rem;
  border-top: 1px solid var(--line);
}
.kg-edge-extras:not(:has(> :not([hidden]))) { display: none; }
.kg-page-turns {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: .25rem;
}
.kg-page-count { font-variant-numeric: tabular-nums; text-align: center; }
.kg-edge-panel .kg-page-turns button { padding-inline: .45rem; }
.kg-edge-panel button, .kg-edge-panel select { min-height: 2.15rem; }
.kg-edge-right .kg-edge-panel > button { min-height: 44px; }

  `;
  function readerRoot(host) {
    host.lang = locale;
    const root = host.attachShadow({mode: 'open'});
    root.append(element('style', readerCSS));
    return root;
  }

  function fetchDocument(address, signal) {
    return runSiteRequest(() => readDocument(address, signal), signal);
  }
  async function readDocument(address, signal) {
    const timeout = AbortSignal.timeout(20_000);
    const response = await fetch(address, {mode:'same-origin', credentials:'same-origin',
      signal:signal ? AbortSignal.any([signal, timeout]) : timeout});
    if (!response.ok) {
      throw Object.assign(new Error(t('nextPageNotHtml')), {
        status:response.status, retryAfter:response.headers.get('Retry-After')
      });
    }
    if (!/text\/html/i.test(response.headers.get('content-type') || '')) throw new Error(t('nextPageNotHtml'));
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let html = '', size = 0;
    try {
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 4 * 1024 * 1024) { await reader.cancel(); throw new Error(t('chapterHtmlTooLarge')); }
        html += decoder.decode(value, {stream:true});
      }
      html += decoder.decode();
    } finally { reader.releaseLock(); }
    // A template has an inert owner document. We only read attributes/text from it
    // and never attach, clone, execute, or copy a site's elements into the reader.
    const template = document.createElement('template');
    template.innerHTML = html;
    return {root:template.content, address:new URL(response.url)};
  }

  async function fetchChapter(address, signal) {
    const parsed = await fetchDocument(address, signal);
    const chapter = detectChapter(parsed.root, parsed.address);
    if (!chapter) throw new Error(t('nextChapterUnrecognized'));
    return chapter;
  }

  const AUTO = PREFIX + 'auto-next-chapter';
  const CONTINUATION = PREFIX + 'reader-continuation';
  function takeReaderContinuation() {
    try {
      const pending = sessionStorage.getItem(CONTINUATION);
      if (!pending) return null;
      sessionStorage.removeItem(CONTINUATION);
      const {chapterUrl, expiresAt} = JSON.parse(pending);
      return Date.now() < expiresAt ? chapterUrl : null;
    } catch {
      return null;
    }
  }
  let autoNext = false;
  const settingsChanged = new EventTarget();
  function applyAuto(value) {
    autoNext = value === true;
    settingsChanged.dispatchEvent(new Event('change'));
  }
  function toggleControl(signal) {
    const label = element('label');
    const input = element('input');
    input.type = 'checkbox';
    input.checked = autoNext;
    input.addEventListener('change', async () => {
      const enabled = input.checked;
      await write(AUTO, enabled);
      applyAuto(enabled);
    });
    settingsChanged.addEventListener('change', () => { input.checked = autoNext; }, {signal});
    label.append(input, document.createTextNode(t('autoContinue')));
    return label;
  }

  const VIEW = PREFIX + 'reader-view';
  const BUFFER_MODE = PREFIX + 'reader-buffer-mode';
  const PARALLEL_PRELOAD = PREFIX + 'parallel-preload';
  const SITE_PARALLEL_PRELOAD = PARALLEL_PRELOAD + '.' + location.origin;
  const PARALLEL_PRELOAD_CHOICES = [1, 2, 3, 4, 5, 6];
  const DEFAULT_PARALLEL_PRELOAD = 3;
  const SITE_REQUEST_QUEUE = 'komaglide-site-request-queue';
  const SITE_REQUEST_SLOTS = PARALLEL_PRELOAD_CHOICES.map(n => 'komaglide-site-request-' + n);
  const READ_AHEAD_PAGES = 3;
  const BUFFER_IDLE_MS = 1200;
  let siteRequestDefault = null;
  let localSiteRequests = Promise.resolve();

  async function readParallelPreload() {
    return (await read(SITE_PARALLEL_PRELOAD).catch(() => null)) ?? read(PARALLEL_PRELOAD).catch(() => null);
  }
  async function siteRequestLimit() {
    if (siteRequestDefault === null) return 1;
    const choice = await readParallelPreload();
    return PARALLEL_PRELOAD_CHOICES.includes(choice) ? choice : siteRequestDefault;
  }
  function defaultParallelPreloadFor(chapter) {
    return PARALLEL_PRELOAD_CHOICES.includes(chapter.defaultParallelPreload)
      ? chapter.defaultParallelPreload : DEFAULT_PARALLEL_PRELOAD;
  }
  function waitForDelay(ms, signal) {
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', cancel);
        resolve();
      }, ms);
      function cancel() {
        clearTimeout(timer);
        reject(signal.reason);
      }
      signal?.addEventListener('abort', cancel, {once:true});
    });
  }
  function withSiteLock(name, signal, work) {
    return navigator.locks ? navigator.locks.request(name, signal ? {signal} : {}, work) : work();
  }
  async function runSiteRequest(request, signal) {
    const locks = navigator.locks;
    const work = () => {
      signal?.throwIfAborted();
      return request();
    };
    if (!locks) {
      const task = localSiteRequests.then(work);
      localSiteRequests = task.catch(() => {});
      return task;
    }
    while (true) {
      let task;
      // Count every occupied slot under one lock, including requests started
      // before the user lowered the limit. Closing a tab releases its slots.
      await withSiteLock(SITE_REQUEST_QUEUE, signal, async () => {
        const limit = await siteRequestLimit();
        const {held} = await locks.query();
        const occupied = new Set(held.map(lock => lock.name).filter(name => SITE_REQUEST_SLOTS.includes(name)));
        if (occupied.size >= limit) return;
        const slot = SITE_REQUEST_SLOTS.find(name => !occupied.has(name));
        let admit;
        const admitted = new Promise(resolve => { admit = resolve; });
        task = withSiteLock(slot, signal, () => {
          admit();
          return work();
        });
        await Promise.race([admitted, task]);
      });
      if (task) return task;
      await waitForDelay(150, signal);
    }
  }
  function createFlow(root, first, overlay, view = {}) {
    const {onPreloadFinished} = view;
    const preload = Boolean(onPreloadFinished);
    const controller = new AbortController();
    const pane = element('main', '', 'pages');
    const chapterActions = element('div', '', overlay ? 'chapter-actions' : 'tail');
    const endMarker = overlay ? element('div', '', 'chapter-boundary') : chapterActions;
    const chapterTitle = overlay ? element('strong', first.chapterTitle, 'source-chapter-title') : null;
    const chapterSubtitle = overlay ? element('span', '', 'source-chapter-subtitle') : null;
    if (chapterSubtitle) chapterSubtitle.lang = 'ja';
    const message = element('span');
    message.setAttribute('role','status');
    const nextButton = button('', () => appendNext());
    const visited = new Set([first.baseURL, first.chapterUrl]);
    const displayedImages = new Map();
    const groups = [];
    let liveChapter = first;
    let sourceScroll;
    let group, position = view.position ?? first.startIndex ?? 1, controls, scrollFrame = 0, scrollAnchor = null;
    let lastReadGroup, lastReadPage, lastReadAt = 0;
    let mode = ['single', 'double'].includes(view.mode) ? view.mode : 'scroll';
    let theme = ['light', 'dark'].includes(view.theme) ? view.theme : 'system';
    let direction = view.direction === 'ltr' ? 'ltr' : 'rtl';
    let tapToTurn = view.tapToTurn !== false;
    let thumbnailSize = ['small', 'large'].includes(view.thumbnailSize) ? view.thumbnailSize : 'medium';
    let current = first, busy = false, nearEnd = false, stopped = false;
    let forwardGesture = false, navigating = false;
    let imageTasks = Promise.resolve();
    let bufferMode = view.bufferMode === 'ahead' ? 'ahead' : 'chapter';
    const defaultParallelPreload = defaultParallelPreloadFor(first);
    const savedParallelPreload = PARALLEL_PRELOAD_CHOICES.includes(view.parallelPreload) ? view.parallelPreload : null;
    let bufferScheduled = false, bufferReadyAt = 0, bufferCursor = 0, bufferTimer = null;
    let bufferGroup, bufferPosition, bufferLayout, bufferRevision = 0;
    const bufferAttempts = new WeakMap();
    const bufferRetries = new WeakMap();
    const pendingBuffers = new WeakMap();
    const failedBuffers = new Map();
    const pendingDraws = new WeakMap();
    let progressTimer;
    let checkNativeBuffer;
    const bufferProgress = element('span', '', 'buffer-progress');
    bufferProgress.hidden = true;
    const bufferError = element('div');
    bufferError.hidden = true;
    const entries = new WeakMap();
    const imageDimensions = new WeakMap();
    const requests = new WeakMap();
    const waitingForSource = new WeakSet();
    const options = {root: overlay || null, rootMargin:'360px 0px'};
    const imageObserver = preload ? null : new IntersectionObserver(changes => {
      for (const change of changes) {
        const figure = change.target;
        if (change.isIntersecting) loadFigure(figure);
        else if (mode === 'scroll' && requests.has(figure)) {
          // Release old image resources and leave the native pager free for the viewport.
          releaseFigure(figure);
        }
      }
      scheduleBuffer();
    }, options);
    function showPageRetry(figure, message) {
      const caption = element('figcaption', message + ' ');
      caption.append(button(t('retry'), () => {
        releaseFigure(figure);
        loadFigure(figure);
      }));
      figure.append(caption);
    }
    function loadFigure(figure) {
      if (figure.hidden || requests.has(figure)) return;
      const ticket = Symbol();
      requests.set(figure, ticket);
      pendingDraws.set(figure, ticket);
      // Independent pages must not wait for an earlier visible page's stalled
      // download. The site request limiter still bounds network concurrency.
      const independent = group === groups[0] && liveChapter?.parallelPages;
      const task = (independent ? Promise.resolve() : imageTasks).then(() => drawPage(figure, ticket)).catch(err => {
        if (!stopped && requests.get(figure) === ticket) showPageRetry(figure, err.message);
      }).finally(() => {
        if (pendingDraws.get(figure) === ticket) pendingDraws.delete(figure);
        scheduleBuffer();
      });
      if (!independent) imageTasks = task;
    }
    function releaseFigure(figure) {
      requests.delete(figure);
      waitingForSource.delete(figure);
      const image = displayedImages.get(figure);
      if (image) URL.revokeObjectURL(image.url);
      displayedImages.delete(figure);
      figure.replaceChildren();
      figure.style.minHeight = imageDimensions.has(figure) ? '' : 'min(60vh, 420px)';
    }
    function revealNativePage(figure, index) {
      if ((!overlay && !preload) || !liveChapter?.revealPage || groups[0].figures.get(index) !== figure) return false;
      const before = {left:window.scrollX, top:window.scrollY, behavior:'instant'};
      if (!liveChapter.revealPage(index)) return false;
      if (window.scrollX !== before.left || window.scrollY !== before.top) sourceScroll ??= before;
      return true;
    }
    async function resolveFigure(figure, showNotice) {
      const page = entries.get(figure);
      const source = liveChapter;
      if (page.imageUrl || (!overlay && !preload) || !source?.resolvePage || groups[0].figures.get(page.index) !== figure) return page;
      const notice = showNotice && element('figcaption', t('waitingForPage', {page: page.index}));
      if (notice) figure.append(notice);
      try {
        const entry = await source.resolvePage(page.index, controller.signal);
        if (stopped || !liveChapter) return page;
        const resolved = entry?.index === page.index && entry.imageUrl && pageFor(source, entry);
        if (!resolved?.imageUrl) throw new Error(t('sitePageFailed', {page: page.index}));
        entries.set(figure, resolved);
        return resolved;
      } finally {
        if (notice) notice.remove();
      }
    }

    function restartBuffer() {
      bufferRevision++;
      checkNativeBuffer?.();
      bufferCursor = 0;
      bufferReadyAt = performance.now() + (bufferMode === 'chapter' ? BUFFER_IDLE_MS : 0);
      scheduleBuffer();
    }
    function lastVisiblePage() {
      let end = visibleEnd();
      if (mode === 'scroll') {
        const bottom = overlay.getBoundingClientRect().bottom;
        while (end < group.total && group.figures.get(end + 1)?.getBoundingClientRect().top < bottom) end++;
      }
      return end;
    }
    // A lazy slot can take several scans to publish its URL after scrolling.
    // Keep the slot in view until the native loader responds or reading moves on.
    function waitForNativeBuffer(figure, stillWanted) {
      return new Promise((resolve, reject) => {
        function finish(page) {
          clearTimeout(timer);
          checkNativeBuffer = null;
          resolve(page);
        }
        const timer = setTimeout(() => {
          checkNativeBuffer = null;
          reject(new Error(t('siteImageTimeout')));
        }, 8000);
        checkNativeBuffer = () => {
          const page = entries.get(figure);
          if (!stillWanted()) finish(null);
          else if (page.imageUrl) finish(page);
        };
        checkNativeBuffer();
      });
    }
    async function updateBufferProgress() {
      const section = group;
      const {site, workId, chapterId} = section.chapter;
      try {
        const count = await savedPageCount([site, workId || '', chapterId]);
        if (stopped || group !== section) return;
        const failed = [...failedBuffers].some(([figure]) => section.figures.get(Number(figure.dataset.index)) === figure);
        bufferProgress.hidden = false;
        bufferProgress.textContent = t(failed ? 'bufferProgressMissing' : 'bufferProgress', {count, total: section.total});
      } catch {
        if (!stopped && group === section) bufferProgress.textContent = t('bufferProgressFailed');
      }
    }
    function scheduleBufferProgress() {
      clearTimeout(progressTimer);
      progressTimer = setTimeout(updateBufferProgress, 80);
    }
    async function bufferNextPage() {
      if (stopped) return false;
      if (performance.now() < bufferReadyAt) return true;
      const limit = group === groups[0] && liveChapter?.parallelPages ? await siteRequestLimit() : 1;
      if (stopped) return false;
      const full = preload || bufferMode === 'chapter';
      const end = preload ? 0 : lastVisiblePage();
      const count = full ? group.total : Math.min(READ_AHEAD_PAGES, group.total - end);
      const figures = [];
      const start = full ? bufferCursor || end : end;
      // Walk forward from the current spread, then wrap to earlier missing pages.
      for (let n = 0; n < count && figures.length < limit; n++) {
        const index = full ? (start + n) % count + 1 : start + n + 1;
        const figure = group.figures.get(index);
        if (!figure || pendingDraws.has(figure) || failedBuffers.has(figure) ||
            bufferAttempts.get(figure) === entries.get(figure)) continue;
        figures.push(figure);
        bufferCursor = index;
      }
      if (!figures.length) {
        const needsNextPage = full || group.total - end < READ_AHEAD_PAGES;
        if (needsNextPage && !busy && !message.textContent && group === groups.at(-1) && target()?.same) {
          await appendNext(true);
          return !message.textContent;
        }
        return false;
      }
      await Promise.all(figures.map(figure => {
        const task = bufferPage(figure).finally(() => pendingBuffers.delete(figure));
        pendingBuffers.set(figure, task);
        return task;
      }));
      return true;
    }
    async function bufferPage(figure) {
      const revision = bufferRevision;
      const page = entries.get(figure);
      const stillWanted = () => !stopped && revision === bufferRevision;
      try {
        let resolved = page;
        if (!(await lookupPage(page, false)).exists) {
          if (!stillWanted()) return true;
          resolved = await resolveFigure(figure, false);
          if (!stillWanted()) return true;
          if (!resolved.imageUrl && revealNativePage(figure, page.index)) {
            resolved = await waitForNativeBuffer(figure, stillWanted);
            if (!resolved || !stillWanted()) return true;
          }
          if (!resolved.imageUrl) throw new Error(t('imageNotAvailable'));
          await saveLoaded(resolved);
        }
        bufferAttempts.set(figure, resolved);
        bufferRetries.delete(figure);
      } catch (error) {
        if (!stillWanted()) return true;
        const retries = bufferRetries.get(figure) || 0;
        if (retries < 2) {
          bufferRetries.set(figure, retries + 1);
          bufferReadyAt = performance.now() + 1000;
        } else {
          failedBuffers.set(figure, error.message);
          if (!preload) showBufferErrors();
        }
      }
    }
    function bufferFailure(missing) {
      const [figure, reason] = missing[0];
      return t('bufferMissing', {count: missing.length, page: figure.dataset.index, reason});
    }
    function showBufferErrors() {
      const missing = [...failedBuffers].filter(([figure]) => group.figures.get(Number(figure.dataset.index)) === figure);
      bufferError.hidden = !missing.length;
      if (missing.length) {
        bufferError.replaceChildren(bufferFailure(missing) + ' ',
          button(t('retryPages'), () => {
            for (const [page] of missing) {
              failedBuffers.delete(page);
              bufferRetries.delete(page);
            }
            showBufferErrors();
            restartBuffer();
          }));
      }
      scheduleBufferProgress();
    }
    function scheduleBuffer() {
      if ((!overlay && !preload) || stopped || bufferScheduled) return;
      bufferScheduled = true;
      // Only idle detection and retry backoff need a timer. WebKit can throttle
      // timers in background tabs; successful batches should chain directly
      // from their network/storage completion instead.
      const delay = bufferReadyAt - performance.now();
      if (delay > 0) bufferTimer = setTimeout(runBuffer, delay);
      else runBuffer();
    }
    function runBuffer() {
      bufferTimer = null;
      if (stopped) {
        bufferScheduled = false;
        return;
      }
      // Start behind queued visible work. Native pagers keep using the same
      // serial queue because selecting a new page replaces the current image.
      const task = imageTasks.then(bufferNextPage);
      // Independent requests don't block a turn to a page outside their batch.
      const finished = task.catch(error => {
        console.warn('[KomaGlide]', error);
        if (preload) message.textContent = error.message;
        return false;
      });
      if (!(group === groups[0] && liveChapter?.parallelPages)) imageTasks = finished;
      void finished.then(more => {
        bufferScheduled = false;
        if (more) scheduleBuffer();
        else if (preload && !stopped) {
          onPreloadFinished(message.textContent || (failedBuffers.size ? bufferFailure([...failedBuffers]) : ''));
        }
      });
    }
    function resumeBuffer() {
      if (document.hidden || stopped) return;
      // A suspended tab can return before its overdue timer is delivered.
      // Keep an active batch intact so a resume never starts duplicate work.
      if (bufferTimer !== null) {
        clearTimeout(bufferTimer);
        bufferTimer = null;
        bufferScheduled = false;
      }
      scheduleBuffer();
    }
    document.addEventListener('visibilitychange', resumeBuffer, {signal:controller.signal});
    window.addEventListener('pageshow', resumeBuffer, {signal:controller.signal});

    async function drawPage(figure, ticket) {
      const obsolete = () => stopped || requests.get(figure) !== ticket;
      if (obsolete()) return;
      await pendingBuffers.get(figure);
      if (obsolete()) return;
      const cached = await lookupPage(entries.get(figure), true);
      if (cached.exists) {
        bufferAttempts.set(figure, entries.get(figure));
        if (failedBuffers.delete(figure)) showBufferErrors();
      }
      if (obsolete()) return;
      let page = entries.get(figure);
      const img = element('img');
      const dimensions = imageDimensions.get(figure);
      if (dimensions) [img.width, img.height] = dimensions;
      img.alt = t('pageNumber', {page: page.index});
      img.dataset.index = String(page.index);
      let blob = cached.blob;
      if (!blob) {
        page = await resolveFigure(figure, true);
        if (obsolete()) return;
        if (!page.imageUrl) {
          waitingForSource.add(figure);
          if (revealNativePage(figure, page.index)) {
            showPageRetry(figure, t('waitingForPage', {page: page.index}));
          } else {
            figure.append(element('figcaption', t('pageNotSavedOnSite', {page: page.index})));
          }
          return;
        }
        try {
          const result = await capture(page);
          blob = result.blob;
          if (result.storageError) {
            if (!obsolete()) figure.append(element('figcaption', result.storageError.message));
          } else {
            bufferAttempts.set(figure, page);
            if (failedBuffers.delete(figure)) showBufferErrors();
          }
        } catch (err) {
          if (obsolete()) return;
          figure.append(element('figcaption', t('onlineDisplay', {reason: err.message})));
          img.src = page.imageUrl;
        }
      }
      if (obsolete()) return;
      if (blob) {
        img.src = URL.createObjectURL(blob);
        displayedImages.set(figure, {url:img.src, blob});
      }
      img.addEventListener('load', () => {
        if (obsolete() || !img.naturalWidth || !img.naturalHeight) return;
        imageDimensions.set(figure, [img.naturalWidth, img.naturalHeight]);
        figure.dataset.measured = '';
        figure.style.setProperty('--image-width', img.naturalWidth + 'px');
        figure.style.setProperty('--image-ratio', img.naturalWidth + ' / ' + img.naturalHeight);
        figure.style.minHeight = '';
      });
      img.addEventListener('error', () => {
        if (!obsolete()) figure.append(element('figcaption',t('imageDisplayFailed')));
      });
      figure.prepend(img);
    }

    function insertFigure(section, page) {
      const following = page.index < section.lastIndex && [...section.figures].find(([n]) => n > page.index);
      const before = following?.[1] || groups[groups.indexOf(section) + 1]?.title || null;
      const figure = element('figure');
      figure.dataset.index = String(page.index);
      figure.style.minHeight = 'min(60vh, 420px)';
      entries.set(figure, page);
      section.figures.set(page.index, figure);
      if (following) section.figures = new Map([...section.figures].sort(([a], [b]) => a - b));
      section.lastIndex = Math.max(section.lastIndex, page.index);
      pane.insertBefore(figure, before);
      imageObserver?.observe(figure);
      return figure;
    }
    function ensureFigure(section, index) {
      if (section.figures.has(index)) return section.figures.get(index);
      // Some readers publish a page count before they create every image slot.
      // An absent slot can still have a local copy keyed by this page number.
      return insertFigure(section, {...section.chapter, index, imageUrl:''});
    }
    function addPages(chapter, heading) {
      let section = groups.at(-1);
      if (!section || heading) {
        const title = heading ? element('h2', chapter.chapterTitle) : null;
        if (title) pane.append(title);
        section = {title, chapter:chapterInfo(chapter), figures:new Map(), total:0, lastIndex:0};
        groups.push(section);
        if (!group) group = section;
      }
      mergePages(section, chapter);
      return section;
    }
    function mergePages(section, chapter) {
      const previousTotal = section.total;
      let changed = false;
      if (Number.isSafeInteger(chapter.total)) section.total = Math.max(section.total, chapter.total);
      // A single-image native pager exposes just the current page's URL.
      // Reserve its numbered slots so a scroll can request any page, including offline copies.
      if ((overlay || preload) && (chapter.resolvePage || (preload && chapter.revealPage))) {
        for (let index = previousTotal + 1; index <= section.total; index++) ensureFigure(section, index);
      }
      for (const entry of [...chapter.entries].sort((a, b) => a.index - b.index)) {
        const page = pageFor(chapter, entry);
        if (!page) continue;
        const existing = section.figures.get(page.index);
        if (existing) {
          const previousUrl = entries.get(existing).imageUrl;
          if (!page.imageUrl || previousUrl === page.imageUrl) continue;
          entries.set(existing, page);
          if (!displayedImages.has(existing) && (previousUrl || waitingForSource.has(existing))) {
            releaseFigure(existing);
            imageObserver?.unobserve(existing);
            imageObserver?.observe(existing);
          }
        } else insertFigure(section, page);
        section.total = Math.max(section.total, page.index);
        changed = true;
      }
      return changed || previousTotal !== section.total;
    }
    function firstVisible() {
      const top = overlay.getBoundingClientRect().top;
      if (scrollAnchor) {
        const bounds = scrollAnchor.getBoundingClientRect();
        if (bounds.bottom > top && bounds.top < overlay.getBoundingClientRect().bottom) return;
        scrollAnchor = null;
      }
      for (const section of groups) {
        for (const [index, figure] of section.figures) {
          if (figure.getBoundingClientRect().bottom > top + 1) {
            group = section;
            position = index;
            return;
          }
        }
      }
    }
    function visibleEnd() {
      const start = mode === 'double' ? position - ((position - 1) % 2) : position;
      return Math.min(group.total, start + (mode === 'double' ? 1 : 0));
    }
    function syncControls() {
      controls.update({mode, theme, direction, tapToTurn, thumbnailSize, current:position, total:group.total,
        chapterKey:JSON.stringify([group.chapter.workId, group.chapter.chapterId])});
      chapterTitle.textContent = group.chapter.chapterTitle;
      const subtitle = group.chapter.chapterSubtitle;
      chapterSubtitle.textContent = subtitle || '';
      chapterSubtitle.hidden = !subtitle;
      if (bufferGroup !== group || bufferPosition !== position || bufferLayout !== mode) {
        if (bufferGroup !== group) showBufferErrors();
        bufferGroup = group;
        bufferPosition = position;
        bufferLayout = mode;
        restartBuffer();
      } else scheduleBuffer();
    }
    function recordPosition() {
      if (lastReadGroup === group && lastReadPage === position) return;
      const {site, workId, chapterId} = group.chapter;
      const key = [site, workId || '', chapterId];
      writeComicPosition(key, position);
      if (lastReadGroup !== group || Date.now() - lastReadAt >= 5000) {
        lastReadAt = Date.now();
        void markComicChapterRead(key).catch(() => {});
      }
      lastReadGroup = group;
      lastReadPage = position;
    }
    function updateView() {
      if (!overlay || !group) return;
      syncControls();
      overlay.dataset.readerMode = mode;
      overlay.dataset.readerDirection = direction;
      overlay.classList.toggle('paged', mode !== 'scroll');
      const start = mode === 'double' ? position - ((position - 1) % 2) : position;
      const end = visibleEnd();
      if (mode !== 'scroll') {
        for (let index = start; index <= end; index++) ensureFigure(group, index);
      }
      for (const section of groups) {
        if (section.title) section.title.hidden = mode !== 'scroll';
        for (const [index, figure] of section.figures) {
          const hidden = mode !== 'scroll' && (section !== group || index < start || index > end);
          if (hidden && !figure.hidden) releaseFigure(figure);
          figure.hidden = hidden;
          const onSpread = mode === 'double' && !hidden;
          figure.classList.toggle('spread-single', onSpread && start === end);
          figure.classList.toggle('spread-right', onSpread && start < end && index === (direction === 'rtl' ? start : end));
          figure.classList.toggle('spread-left', onSpread && start < end && index === (direction === 'rtl' ? end : start));
          if (!hidden && mode !== 'scroll') loadFigure(figure);
        }
      }
      renderEnd();
    }
    function saveView() {
      writeReaderPreferences({mode, theme, direction, tapToTurn, thumbnailSize});
    }
    function scrollToPosition() {
      // At the end of a short chapter the viewport may also show an earlier page.
      // Keep the selected page until the reader scrolls again.
      scrollAnchor = ensureFigure(group, position);
      overlay.scrollTop += scrollAnchor.getBoundingClientRect().top - overlay.getBoundingClientRect().top;
    }
    function pickPage(index) {
      if (!Number.isSafeInteger(index) || index < 1 || index > group.total) return;
      position = index;
      updateView();
      if (mode === 'scroll') scrollToPosition();
      recordPosition();
    }
    function changeMode(value) {
      if (mode === 'scroll') firstVisible();
      mode = value;
      updateView();
      if (mode === 'scroll') scrollToPosition();
      else overlay.scrollTop = 0;
      saveView();
    }
    function target() {
      if (current.nextPage && !visited.has(current.nextPage)) return {url:current.nextPage, same:true};
      if (current.nextChapter && !visited.has(current.nextChapter)) return {url:current.nextChapter, same:false};
      if (overlay && liveChapter?.nextChapterNavigation) return {navigation:liveChapter.nextChapterNavigation};
      return null;
    }
    function renderEnd() {
      if (preload) return;
      const next = target();
      const paged = overlay && mode !== 'scroll';
      const atEnd = !paged || visibleEnd() === group.total;
      const loadedNext = paged && groups.indexOf(group) < groups.length - 1;
      previousGroup.hidden = !paged || groups.indexOf(group) < 1 || position > (mode === 'double' ? 2 : 1);
      nextButton.textContent = loadedNext ? t('nextChapter') : next?.same ? t('continuePage') : t('continueChapter');
      nextButton.disabled = busy || navigating;
      nextButton.hidden = !atEnd || (!loadedNext && !next);
      chapterActions.hidden = previousGroup.hidden && nextButton.hidden && !message.textContent;
    }
    async function appendNext(background = false) {
      if (stopped || busy || navigating) return;
      if (overlay && mode !== 'scroll' && groups.indexOf(group) < groups.length - 1) {
        group = groups[groups.indexOf(group) + 1];
        position = 1;
        updateView();
        recordPosition();
        return;
      }
      const next = target();
      if (!next) return;
      busy = true;
      message.textContent = t('connecting');
      renderEnd();
      try {
        if (next.navigation) {
          const {url, chapterUrl} = next.navigation;
          sessionStorage.setItem(CONTINUATION, JSON.stringify({chapterUrl, expiresAt:Date.now() + 60_000}));
          location.assign(url);
          navigating = true;
          return;
        }
        let chapter = await fetchChapter(next.url, controller.signal);
        if (stopped) return;
        visited.add(next.url);
        if (next.same) {
          const previous = current;
          const last = Math.max(...previous.entries.map(e => e.index));
          const more = chapter.entries.map((entry, i) => ({...entry, index:last + i + 1}));
          chapter = {...chapter, chapterId:previous.chapterId, chapterUrl:previous.chapterUrl,
            chapterTitle:previous.chapterTitle, workId:previous.workId, workTitle:previous.workTitle,
            total:last + more.length, entries:more};
        }
        current = chapter;
        const added = addPages(chapter, !next.same);
        if (overlay) {
          if (background) updateView();
          else if (mode === 'scroll') {
            firstVisible();
            syncControls();
          } else {
            group = added;
            position = chapter.entries[0]?.index || 1;
            updateView();
            recordPosition();
          }
        }
        message.textContent = '';
        if (overlay) scheduleBufferProgress();
        // Re-observe the boundary after layout. Small chapters may still fit in view.
        if (!preload) {
          boundary.unobserve(endMarker);
          boundary.observe(endMarker);
        }
      } catch (err) {
        message.textContent = err.message;
      } finally {
        busy = false;
        renderEnd();
      }
    }
    function maybeContinue() {
      if ((overlay && mode !== 'scroll') || !nearEnd || message.textContent) return;
      const next = target();
      if (!next || (!next.same && !autoNext)) return;
      if (next.navigation) {
        // A native chapter change replaces the document, so wait until the last
        // image has loaded and its bottom is in view.
        const lastImage = group.figures.get(group.total)?.querySelector('img');
        if (!lastImage?.complete || !lastImage.naturalWidth || (!overlay.scrollTop && !forwardGesture) ||
            endMarker.getBoundingClientRect().bottom > overlay.getBoundingClientRect().bottom + 1) return;
      }
      void appendNext();
    }
    const boundary = new IntersectionObserver(changes => {
      nearEnd = changes[changes.length-1].isIntersecting;
      maybeContinue();
    }, options);
    settingsChanged.addEventListener('change', maybeContinue, {signal:controller.signal});
    const previousGroup = button(t('previousChapter'), () => {
      group = groups[groups.indexOf(group) - 1];
      position = group.total;
      updateView();
      recordPosition();
    });
    chapterActions.append(message, previousGroup, nextButton);
    if (!overlay && !preload) chapterActions.append(toggleControl(controller.signal));
    root.append(pane, endMarker);
    if (preload) {
      addPages(first, false);
      scheduleBuffer();
    }
    if (overlay) {
      addPages(first, false);
      // A known current page count takes precedence over an older cache. A
      // paginated source counts only the pages in its current HTML document.
      const currentTotal = first.nextPage ? 0 : first.total;
      const cachedIndices = (view.cached?.indices || []).filter(index => !currentTotal || index <= currentTotal);
      const cachedTotal = currentTotal ? 0 : view.cached?.chapter.total || 0;
      group.total = Math.max(group.total, cachedTotal, cachedIndices.at(-1) || 0);
      for (const index of cachedIndices) ensureFigure(group, index);
      position = Math.max(1, Math.min(position, group.total || 1));
      const settingsExtras = [
        chapterTitle, chapterSubtitle, bufferError, toggleControl(controller.signal),
        button(t('library'), openShelf), button(t('closeReader'), () => overlay.close())
      ];
      overlay.append(...settingsExtras, chapterActions);
      trackFloatingViewport(bufferProgress, controller.signal);
      getShelfEvents().changes.addEventListener('change', ({detail}) => {
        const {workId, chapterId} = group.chapter;
        if (detail.kind === 'limit' || (detail.kind === 'saved' && detail.workId === workId && detail.chapterId === chapterId) ||
            detail.evicted?.some(([site, work, id]) => site === location.origin && work === (workId || '') && id === chapterId)) {
          scheduleBufferProgress();
        }
      }, {signal:controller.signal});
      controls = mountReaderControls(overlay, {
        mode, theme, direction, tapToTurn, thumbnailSize, keyTarget:overlay, themeTarget:overlay, tapTarget:pane, onMode:changeMode,
        settingsExtras, navigationExtras:[chapterActions], progressIndicator:bufferProgress, bufferMode,
        parallelPreload: first.parallelPages ? {
          value: savedParallelPreload ?? 'default',
          defaultValue: defaultParallelPreload,
          choices: PARALLEL_PRELOAD_CHOICES,
          async onChange(value) {
            const choice = value === 'default' ? value : Number(value);
            await write(SITE_PARALLEL_PRELOAD, choice);
            scheduleBuffer();
          }
        } : null,
        onBufferMode(value) {
          bufferMode = value;
          void write(BUFFER_MODE, value).catch(() => {});
          restartBuffer();
        },
        onTheme(value) {
          theme = value;
          controls.update({theme});
          saveView();
        },
        onDirection(value) { direction = value; updateView(); saveView(); },
        onTapToTurn(value) { tapToTurn = value; controls.update({tapToTurn}); saveView(); },
        onThumbnailSize(value) { thumbnailSize = value; controls.update({thumbnailSize}); saveView(); },
        onTurn:pickPage, onPick:pickPage,
        getCurrentPage() {
          if (mode === 'scroll') { firstVisible(); syncControls(); }
          return position;
        },
        async getThumbnail(index, size) {
          if (!Number.isSafeInteger(index) || index < 1 || index > group.total) return null;
          const figure = group.figures.get(index);
          const local = displayedImages.get(figure);
          if (local) return makeReaderThumbnail(local.blob, size);
          // A preview reads only from the local library. Missing pages stay selectable.
          const page = entries.get(figure) || {...group.chapter, index};
          const {blob} = await lookupPage(page, true);
          return blob ? makeReaderThumbnail(blob, size) : null;
        }
      });
      updateView();
      if (mode === 'scroll' && position > 1) scrollToPosition();
      recordPosition();
      const clearScrollAnchor = () => { scrollAnchor = null; if (mode === 'scroll') restartBuffer(); };
      const scrollInput = {passive:true, signal:controller.signal};
      for (const type of ['wheel', 'touchmove']) overlay.addEventListener(type, clearScrollAnchor, scrollInput);
      const checkNativeEnd = () => {
        if (liveChapter?.nextChapterNavigation) maybeContinue();
      };
      const readPastEnd = () => { forwardGesture = true; checkNativeEnd(); };
      overlay.addEventListener('wheel', event => { if (event.deltaY > 0) readPastEnd(); }, scrollInput);
      overlay.addEventListener('touchmove', readPastEnd, scrollInput);
      overlay.addEventListener('keydown', event => {
        if (['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(event.key)) clearScrollAnchor();
        if (['ArrowDown','PageDown','End'].includes(event.key) || (event.key === ' ' && !event.shiftKey)) readPastEnd();
      }, scrollInput);
      pane.addEventListener('load', checkNativeEnd, {capture:true, signal:controller.signal});
      window.addEventListener('pageshow', event => {
        if (!event.persisted || !navigating) return;
        navigating = false;
        message.textContent = '';
        // Close the restored overlay so Back stays on the chapter just left.
        overlay.close();
      }, {signal:controller.signal});
      overlay.addEventListener('pointerdown', event => {
        if (event.target === overlay) clearScrollAnchor();
      }, scrollInput);
      overlay.addEventListener('scroll', () => {
        if (scrollFrame || mode !== 'scroll') return;
        scrollFrame = requestAnimationFrame(() => {
          scrollFrame = 0;
          if (mode === 'scroll' && !stopped) {
            firstVisible();
            recordPosition();
            syncControls();
            checkNativeEnd();
          }
        });
      }, {passive:true, signal:controller.signal});
    }
    renderEnd();
    if (!preload) boundary.observe(endMarker);
    function dispose() {
      if (overlay && scrollFrame && mode === 'scroll') {
        firstVisible();
        recordPosition();
      }
      stopped = true;
      checkNativeBuffer?.();
      controller.abort();
      controls?.destroy();
      cancelAnimationFrame(scrollFrame);
      clearTimeout(progressTimer);
      clearTimeout(bufferTimer);
      imageObserver?.disconnect();
      boundary.disconnect();
      for (const {url} of displayedImages.values()) URL.revokeObjectURL(url);
      if (sourceScroll && liveChapter) window.scrollTo(sourceScroll);
    }
    function refreshSource(chapter) {
      const previousNavigation = liveChapter?.nextChapterNavigation?.url;
      liveChapter = chapter.workId === first.workId && chapter.chapterId === first.chapterId ? chapter : null;
      if (liveChapter) {
        const section = groups[0];
        const subtitleChanged = section.chapter.chapterSubtitle !== liveChapter.chapterSubtitle;
        section.chapter.chapterSubtitle = liveChapter.chapterSubtitle;
        if (mergePages(section, liveChapter) || subtitleChanged) updateView();
      }
      if (previousNavigation !== liveChapter?.nextChapterNavigation?.url) {
        renderEnd();
        maybeContinue();
      }
      checkNativeBuffer?.();
    }
    return {dispose, refreshSource};
  }

  function trackFloatingViewport(target, signal) {
    const viewport = window.visualViewport;
    if (!viewport) return;
    let frame = 0;
    function update() {
      frame = 0;
      if (viewport.height > 0) {
        target.style.setProperty('--floating-visible-bottom', (viewport.offsetTop + viewport.height) + 'px');
      }
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    viewport.addEventListener('resize', schedule, {signal});
    viewport.addEventListener('scroll', schedule, {passive:true, signal});
    window.addEventListener('resize', schedule, {signal});
    window.addEventListener('pageshow', schedule, {signal});
    signal?.addEventListener('abort', () => cancelAnimationFrame(frame), {once:true});
    update();
  }

  function fitReaderViewport() {
    const viewport = window.visualViewport;
    if (!viewport || !matchMedia('(pointer: coarse)').matches) return;
    const width = document.documentElement.clientWidth;
    const scale = viewport.scale;
    const deviceWidth = viewport.width * scale;
    if (width <= deviceWidth + 1) return;

    // A desktop-width page can leave the mobile browser zoomed out even when
    // the dialog fills the layout viewport. Use the device width while it is open.
    const content = 'width=device-width, initial-scale=1';
    const original = [...document.head.querySelectorAll('meta[name="viewport" i]')]
      .map(meta => [meta, meta.getAttribute('content')]);
    const added = original.length ? null : element('meta');
    if (added) {
      added.name = 'viewport';
      added.content = content;
      document.head.append(added);
    }
    for (const [meta] of original) meta.content = content;
    return async () => {
      const owned = (added ? [[added, null]] : original).filter(([meta]) => meta.content === content);
      if (!owned.length) return;
      const afterLayout = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      // Chromium can retain both the last viewport width and zoom after
      // removing a viewport tag. Apply the original values before removing it.
      const restoredScale = scale * (viewport.width * viewport.scale / deviceWidth);
      const previousView = 'width=' + width + ', initial-scale=' + restoredScale;
      for (const [meta] of owned) meta.content = previousView;
      await afterLayout();
      for (const [meta, previous] of owned) {
        if (meta.content !== previousView) continue;
        if (meta === added) meta.content = '';
        else if (previous === null) meta.removeAttribute('content');
        else meta.content = previous;
      }
      if (added?.content === '') {
        await afterLayout();
        if (added.content === '') added.remove();
      }
    };
  }

  function sourceReader() {
    const host = element('div');
    host.className = 'kg-source-tools';
    const root = readerRoot(host);
    const dock = element('div','', 'dock');
    dock.setAttribute('role', 'group');
    dock.setAttribute('aria-label', 'KomaGlide');
    const status = button(t('library'), openShelf);
    status.className = 'dock-shelf';
    status.title = t('openSiteLibrary');
    const count = element('span', '', 'dock-count');
    status.append(count);
    const errorNotice = element('p', '', 'dock-error');
    errorNotice.setAttribute('role', 'status');
    errorNotice.tabIndex = 0;
    const open = button(t('verticalReader'), openReader);
    open.className = 'dock-reader';
    const preloadButton = button(t('startPreload'), startPreload);
    preloadButton.className = 'dock-preload';
    dock.append(open, preloadButton, status, errorNotice);
    root.append(dock);
    document.body.append(host);
    trackFloatingViewport(dock);
    let chapter, inlineHost, inlineFlow, dialog, overlayFlow;
    let preloadJob, preloadError = '', captureError = '';

    function updatePreloadStatus() {
      preloadButton.disabled = Boolean(preloadJob);
      const label = t(preloadJob ? 'preloading' : preloadError ? 'retryPages' : 'startPreload');
      if (preloadButton.textContent !== label) preloadButton.textContent = label;
      const detail = preloadError || captureError;
      if (errorNotice.textContent !== detail) errorNotice.textContent = detail;
    }
    function stopPreload() {
      preloadJob?.flow?.dispose();
      preloadJob = null;
      updatePreloadStatus();
    }
    function startPreload() {
      if (preloadJob || dialog || !chapter) return;
      const job = {};
      preloadJob = job;
      preloadError = '';
      updatePreloadStatus();
      job.flow = createFlow(element('div'), chapter, null, {
        onPreloadFinished(error) {
          preloadError = error;
          stopPreload();
        }
      });
    }
    async function openReader() {
      if (dialog || !chapter) return;
      const selected = chapter;
      const key = [location.origin, selected.workId || '', selected.chapterId];
      const resumePreload = preloadJob && chapter.chapterUrl;
      stopPreload();
      dialog = element('dialog');
      dialog.setAttribute('aria-label',t('verticalReader'));
      const [legacyView, bufferMode, parallelPreload, cached] = await Promise.all([
        read(VIEW).catch(() => null), read(BUFFER_MODE).catch(() => null),
        selected.parallelPages && readParallelPreload(), readChapter(key).catch(() => null),
      ]);
      const position = selected.pageSelected ? selected.startIndex : readComicPosition(key);
      const restoreViewport = fitReaderViewport();
      root.append(dialog);
      dialog.showModal();
      const savedOverflow = document.documentElement.style.overflow;
      document.documentElement.style.overflow = 'hidden';
      dialog.addEventListener('close', async () => {
        overlayFlow?.dispose();
        overlayFlow = null;
        dialog.remove();
        document.documentElement.style.overflow = savedOverflow;
        if (restoreViewport) await restoreViewport();
        dialog = null;
        open.focus({preventScroll:true});
        if (resumePreload && resumePreload === chapter.chapterUrl) void startPreload();
      }, {once:true});
      overlayFlow = createFlow(dialog, selected, dialog, {
        ...readReaderPreferences(legacyView), bufferMode: bufferMode ?? legacyView?.bufferMode, parallelPreload, cached, position,
      });
    }
    registerMenu(t('verticalReader'), openReader);
    return {
      openReader,
      update(value) {
        const changed = chapter?.chapterId !== value.chapterId || chapter?.workId !== value.workId;
        chapter = value;
        overlayFlow?.refreshSource(value);
        preloadJob?.flow?.refreshSource(value);
        if (!changed) return;
        preloadError = captureError = '';
        stopPreload();
        inlineFlow?.dispose();
        inlineFlow = null;
        inlineHost?.remove();
        if (!value.nextPage && !value.nextChapter) return;
        const last = value.entries.at(-1)?.img;
        if (!last?.isConnected) return;
        const anchor = last.closest('.webcomic-page,[data-comic-pages],#comic,.comic-pages,#comic-pages,#comicpage') ||
          last.closest('picture,a') || last;
        inlineHost = element('div');
        anchor.after(inlineHost);
        inlineFlow = createFlow(readerRoot(inlineHost), chapter, null);
      },
      show(text, error) {
        count.textContent = text;
        captureError = error || '';
        updatePreloadStatus();
      }
    };
  }

  function runSource() {
    let continuation = takeReaderContinuation();
    const saved = new Map();
    const failures = new Map();
    const queue = [];
    const pending = new Map();
    let active = false;
    let rescanAfterCapture = false;
    let scanScheduled = false;
    let hasNativePager = false;
    let pageLabelSelector;
    let controls;
    let chapterKey;
    let chapterTotal;
    let statusRevision = 0;
    let statusTimer;
    if (typeof GM_addValueChangeListener === 'function') {
      GM_addValueChangeListener(AUTO, (_name, _old, value) => applyAuto(value));
    }
    void read(AUTO).then(applyAuto);

    function show(text, error) { controls?.show(text, error); }

    function isCurrentChapter(page) {
      return page.chapterId === chapterKey[2] && (page.workId || '') === chapterKey[1];
    }

    function refreshStatus() {
      const revision = ++statusRevision;
      clearTimeout(statusTimer);
      if (active) return;
      const failure = [...failures.values()].find(item => isCurrentChapter(item.page));
      if (failure) {
        show(t('savingPaused'), failure.error);
        return;
      }
      // One metadata read per burst, including writes by the reader or another tab.
      statusTimer = setTimeout(async () => {
        try {
          const count = await savedPageCount(chapterKey);
          if (revision !== statusRevision || active) return;
          const key = chapterTotal >= count && chapterTotal > 0 ? 'savedPagesOfTotal' : 'savedPages';
          show(t(key, {count, total: chapterTotal}));
        } catch (error) {
          if (revision === statusRevision && !active) show(t('savedCountFailed'), error.message);
        }
      }, 60);
    }

    async function drain() {
      if (active || !queue.length) return;
      active = true;
      while (queue.length) {
        const {page, key} = queue.shift();
        if (isCurrentChapter(page)) show(t('savingPage', {page: page.index}));
        try {
          await saveLoaded(page);
          saved.set(key, page);
          failures.delete(key);
        } catch (err) {
          const attempts = (failures.get(key)?.attempts || 0) + 1;
          const failure = {page, attempts, error: String(err.message), retryAt: Date.now() + 2500 * attempts,
            waitingForSpace: err.name === 'QuotaExceededError' || err.message === t('insufficientStorage')};
          failures.set(key, failure);
          if (attempts < 3) setTimeout(() => {
            if (failures.get(key) === failure && isCurrentChapter(page)) schedule();
          }, 2600 * attempts);
          console.warn('[KomaGlide]', err.message);
        } finally { pending.delete(key); }
      }
      active = false;
      refreshStatus();
      if (rescanAfterCapture) {
        rescanAfterCapture = false;
        schedule();
      }
    }

    let pendingSubtitle;
    function rememberSubtitle(chapter, key, subtitle) {
      if (chapterSubtitles.get(chapter.chapterUrl) === subtitle) return;
      chapterSubtitles.set(chapter.chapterUrl, subtitle);
      void setChapterSubtitle(key, subtitle).then(changed => {
        if (changed) getShelfEvents().announce({kind:'subtitle'});
      }).catch(() => {});
    }
    function syncSubtitle(chapter) {
      if (!chapter.loadChapterSubtitle) return;
      if (chapter.chapterSubtitle !== undefined) {
        rememberSubtitle(chapter, chapterKey, chapter.chapterSubtitle);
      } else if (chapterSubtitles.has(chapter.chapterUrl)) {
        chapter.chapterSubtitle = chapterSubtitles.get(chapter.chapterUrl);
      } else if (pendingSubtitle?.url !== chapter.chapterUrl) {
        pendingSubtitle?.controller.abort();
        const controller = new AbortController();
        pendingSubtitle = {url:chapter.chapterUrl, controller};
        const key = chapterKey;
        void (async () => {
          // A cached chapter can show its subtitle even with the gallery offline.
          const storedSubtitle = await readChapterSubtitle(key).catch(() => undefined);
          const subtitle = storedSubtitle ?? await chapter.loadChapterSubtitle(controller.signal);
          if (controller.signal.aborted || subtitle === undefined) return;
          if (!chapterSubtitles.has(chapter.chapterUrl)) rememberSubtitle(chapter, key, subtitle);
          schedule();
        })().catch(() => {});
      }
    }

    function scan() {
      const chapter = detectChapter();
      if (!chapter) return;
      siteRequestDefault = chapter.parallelPages ? defaultParallelPreloadFor(chapter) : null;
      hasNativePager = Boolean(chapter.resolvePage);
      pageLabelSelector = chapter.pageLabelSelector;
      if (!controls) {
        controls = sourceReader();
        getShelfEvents().changes.addEventListener('change', ({detail}) => {
          if (detail.evicted?.length) {
            const evicted = new Set(detail.evicted.map(key => JSON.stringify(key)));
            const includes = page => evicted.has(JSON.stringify([page.site, page.workId || '', page.chapterId]));
            for (const [id, page] of saved) {
              if (includes(page)) saved.delete(id);
            }
            if (detail.kind === 'removed') {
              let retry = false;
              for (const [id, failure] of failures) {
                if (includes(failure.page)) failures.delete(id);
                else if (failure.waitingForSpace) {
                  failures.delete(id);
                  if (isCurrentChapter(failure.page)) retry = true;
                }
              }
              if (retry) schedule();
            }
          }
          if (detail.kind === 'saved' && detail.index) {
            failures.delete(JSON.stringify([detail.site, detail.workId || '', detail.chapterId, detail.index]));
          } else if (detail.kind === 'limit' && failures.size) {
            failures.clear();
            if (!detail.evicted?.length) schedule();
          }
          if (detail.kind === 'saved' || detail.kind === 'limit' || detail.evicted?.length) refreshStatus();
        });
      }
      if (!chapterKey || !isCurrentChapter(chapter) || chapterTotal !== chapter.total) {
        chapterKey = [location.origin, chapter.workId || '', chapter.chapterId];
        chapterTotal = chapter.total;
        refreshStatus();
      }
      syncSubtitle(chapter);
      controls.update(chapter);
      if (continuation === chapter.chapterUrl) {
        continuation = null;
        void controls.openReader();
      }
      for (const entry of chapter.entries) {
        const {img, index} = entry;
        if (!img.complete || !img.naturalWidth || (img.naturalWidth <= 2 && img.naturalHeight <= 2)) continue;
        const page = pageFor(chapter, entry, true);
        if (!page) continue;
        const key = JSON.stringify([page.site, page.workId, page.chapterId, index]);
        const previous = saved.get(key);
        if (previous && (!page.confirmedSource || previous.confirmedSource || previous.imageUrl === page.imageUrl)) continue;
        if (pending.has(key)) {
          if (pending.get(key) !== page.imageUrl) rescanAfterCapture = true;
          continue;
        }
        const failure = failures.get(key);
        if (failure?.page.imageUrl === page.imageUrl &&
            (failure.attempts >= 3 || Date.now() < failure.retryAt)) continue;
        if (failure && failure.page.imageUrl !== page.imageUrl) failures.delete(key);
        queue.push({page, key});
        pending.set(key, page.imageUrl);
      }
      void drain();
    }
    function schedule() {
      if (scanScheduled) return;
      scanScheduled = true;
      setTimeout(() => {
        scanScheduled = false;
        scan();
      }, 120);
    }
    document.addEventListener('load', event => {
      if (!(event.target instanceof HTMLImageElement)) return;
      // Take a snapshot after the native load handler updates its page number
      // and before the next user action can replace the shared image node.
      if (hasNativePager) queueMicrotask(scan);
      else schedule();
    }, true);
    new MutationObserver(changes => {
      // Some readers finish labelling an already decoded image in a later DOM update.
      const selector = pageLabelSelector ? 'img,source,' + pageLabelSelector : 'img,source';
      if (changes.some(({target, addedNodes}) => target instanceof HTMLImageElement ||
        (pageLabelSelector && target.closest?.(pageLabelSelector)) ||
        [...addedNodes].some(node => node.nodeType === 1 && (node.matches(selector) || node.querySelector(selector))))) schedule();
    }).observe(document.documentElement, {
      subtree:true, childList:true, attributes:true, attributeFilter:['src','srcset','data-src','data-lazy-src'],
    });
    window.addEventListener('popstate', schedule);
    window.addEventListener('hashchange', schedule);
    prepareHitomi(document, new URL(location.href), schedule);
    scan();
  }

  const language = read(languageKey).catch(() => null);
  async function start() {
    const localePreference = await language;
    document.documentElement?.setAttribute('data-komaglide-started', '');
    setLocale(localePreference);
    registerMenu(t('openKomaGlideLibrary'), openShelf);
    registerMenu(t('novelShelf'), openNovelShelf);
    if (await restoreNovelReader()) return;
    if (location.hash.startsWith(SHELF_HASH)) {
      document.documentElement?.removeAttribute('data-komaglide-shelf');
      displayShelf();
    }
    else if (!runSourceNovel()) runSource();
  }
  if (location.hash.startsWith(SHELF_HASH)) {
    if (document.readyState === 'loading' &&
        !document.documentElement?.matches('[data-komaglide-started],[data-komaglide-shelf]')) {
      document.open();
      document.write('<!doctype html><html data-komaglide-opening><head></head><body></body></html>');
      document.close();
      // Finish the replacement document before stopping any remaining host load.
      // Cancelling the navigation first suppresses Chromium's tab icon updates.
      window.stop();
    }
    // Mount after WebKit/Chromium finish replacing the cancelled navigation document.
    setTimeout(start, 0);
  } else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, {once: true});
  } else {
    void start();
  }
  // Install after document.open(), which clears document/window listeners.
  document.addEventListener(probeEvent, event => {
    event.preventDefault();
    refreshMenus();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) refreshMenus(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshMenus();
  });
})();
