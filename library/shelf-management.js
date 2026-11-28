import { locale, t } from './i18n.js';
import { removeShelfChapters, renameShelfItem } from './store.js';

export function mountShelfManagement({ el, notify, announce, messageFor }) {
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
