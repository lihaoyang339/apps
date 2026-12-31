'use strict';

const api = window.hangnotes;
const root = document.querySelector('#app');
const dialog = document.querySelector('#editor');
const status = document.querySelector('#status');
const isLine = new URLSearchParams(location.search).get('view') === 'line';
const shades = { honey: '#f6e8b8', sky: '#d6e1ea', rose: '#ead2d0', mint: '#d8e7d5', lilac: '#e1d8ea',
  sand: '#ece1ca', olive: '#e0e4c7', seaGlass: '#d1e5df', blush: '#efd9cf' };
const paperLabels = { plain: ['素纸', 'Plain'], ruled: ['横线', 'Ruled'], grid: ['方格', 'Grid'],
  dotted: ['点阵', 'Dotted'], linen: ['亚麻', 'Linen'], manuscript: ['稿纸', 'Manuscript'] };
const shadeLabels = { honey: ['蜂蜜黄', 'Honey'], sky: ['雾蓝', 'Sky'], rose: ['豆沙', 'Rose'],
  mint: ['薄荷绿', 'Mint'], lilac: ['丁香紫', 'Lilac'], sand: ['亚麻', 'Sand'], olive: ['浅橄榄', 'Olive'],
  seaGlass: ['海沫绿', 'Seafoam'], blush: ['珊瑚粉', 'Blush'] };
const shelves = { open: ['待办', 'My Notes'], hanging: ['晾衣绳', 'On the Line'],
  completed: ['已完成', 'Completed'], deleted: ['最近删除', 'Recently Deleted'] };
let state, shelf = 'open', query = '', settings = false, showHelp = false, notice;
let sourceId, dragTarget;
const t = (zh, en) => state?.preferences.language === 'en' ? en : zh;

function element(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value);
  }
  node.append(...children.filter(child => child != null));
  return node;
}
function button(title, action, attrs) {
  return element('button', { type: 'button', onclick: action, ...attrs }, title);
}
function selector(label, options, selected, change) {
  const select = element('select', { 'aria-label': label });
  for (const [value, title] of options) select.append(element('option', { value }, title));
  select.value = selected;
  if (change) select.addEventListener('change', () => change(select.value));
  return select;
}
function field(label, input) { return element('label', { class: 'field' }, element('span', {}, label), input); }
function check(label, checked, change) {
  const input = element('input', { type: 'checkbox' });
  input.checked = checked;
  if (change) input.addEventListener('change', () => change(input.checked));
  return element('label', { class: 'row' }, input, label);
}
function say(message) {
  status.textContent = message;
  clearTimeout(notice);
  notice = setTimeout(() => { status.textContent = ''; }, 4500);
}
function accept(next) {
  if (!state || next.revision > state.revision) {
    state = next;
    if (!sourceId) render();
  }
}
async function run(command) {
  const result = await api.dispatch(command);
  if (result.error) {
    say(result.error === 'CONFLICT'
      ? t('便签已在另一窗口更新。关闭编辑后重试。', 'This note changed in another window. Close the editor and retry.')
      : t('未能保存更改。请检查数据后重试。', 'Could not save changes. Check your data and retry.'));
    return false;
  }
  accept(result.state);
  return true;
}
function preference(key, value) { return run({ type: 'preferences', fields: { [key]: value } }); }
function action(type, note, fields) {
  return run({ type, id: note.id, revision: note.revision, ...(fields ? { fields } : {}) });
}
function matches(note, name) {
  if (name === 'deleted') return !!note.deletedAt;
  if (name === 'completed') return !!note.completedAt && !note.deletedAt;
  return !note.completedAt && !note.deletedAt && (name !== 'hanging' || note.hanging);
}
function icon(size = 38) { return element('img', { src: '../assets/LineMark.svg', class: 'line-mark', alt: '', width: size, height: size }); }
function welcome() {
  const label = t('首次使用', 'Quick Start');
  if (!state.preferences.language) return element('section', { class: 'welcome stack' }, icon(76),
    element('h1', {}, '欢迎使用 HangNotes / Welcome to HangNotes'),
    element('p', { class: 'muted' }, '选择语言开始使用。Choose a language to get started.'),
    element('div', { class: 'row wrap' },
      button('简体中文', () => { showHelp = true; preference('language', 'zh'); }, { class: 'primary' }),
      button('English', () => { showHelp = true; preference('language', 'en'); })));
  return element('section', { class: 'welcome stack' }, icon(76), element('h1', {}, label),
    element('p', {}, t('新增便签，写下任务，并设置截止时间。', 'Create a note, write a task, and set a deadline.')),
    element('p', {}, t('将鼠标停在屏幕顶边，或点击「查看晾衣绳」。拖动便签顶部可以排序。', 'Pause your pointer at the top edge or click Show Clothesline. Drag the top of a note to reorder.')),
    element('p', {}, t('点击子任务可以勾选。完成的便签可在「已完成」找回。', 'Click a subtask to check it off. Find finished notes under Completed.')),
    button(t('进入主页', 'Go to My Notes'), () => { showHelp = false; render(); }, { class: 'primary' }));
}
function languagePicker() {
  return selector(t('界面语言', 'Language'), [['zh', '简体中文'], ['en', 'English']],
    state.preferences.language, value => preference('language', value));
}
function workspace() {
  const header = element('header', { class: 'brand' }, icon(), element('h1', {}, 'HangNotes'),
    element('div', { class: 'spacer' }), languagePicker(), button(t('使用指南', 'Guide'), () => { showHelp = true; render(); }));
  const nav = element('nav', {},
    button(t('我的待办', 'My Notes'), () => { settings = false; render(); }, { 'aria-pressed': String(!settings) }),
    button(t('设置', 'Settings'), () => { settings = true; render(); }, { 'aria-pressed': String(settings) }),
    button(t('查看晾衣绳', 'Show Clothesline'), () => api.view('line')),
    button(t('新增便签', 'New Note'), () => edit(), { class: 'primary' }));

  if (settings) return [header, nav, preferences()];
  const search = element('input', { type: 'search', placeholder: t('搜索便签', 'Search notes'), 'aria-label': t('搜索便签', 'Search notes') });
  search.value = query;
  const list = element('section', { class: 'note-list', 'aria-label': t(...shelves[shelf]) });
  const refresh = () => {
    const notes = state.notes.filter(note => matches(note, shelf) && note.text.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
    list.replaceChildren(element('h2', {}, t(...shelves[shelf])), ...(notes.length ? notes.map(row) : [
      element('p', { class: 'muted' }, query ? t('没有匹配的便签。', 'No matching notes.') : t('这里还没有便签。', 'No notes here yet.'))
    ]));
  };
  search.addEventListener('input', () => { query = search.value; refresh(); });
  refresh();
  const sidebar = element('aside', {}, search, ...Object.entries(shelves).map(([key, words]) =>
    button(t(...words) + ' · ' + state.notes.filter(note => matches(note, key)).length,
      () => { shelf = key; render(); }, { 'aria-pressed': String(key === shelf) })));
  return [header, nav, element('div', { class: 'workspace' }, sidebar, list)];
}
function row(note) {
  const open = matches(note, 'open');
  const title = note.text.split('\n').find(line => line.trim()) || note.text;
  const show = button(title, () => edit(note), { class: 'open-note' });
  if (note.dueAt) show.append(element('small', {}, new Date(note.dueAt).toLocaleString(state.preferences.language)));
  return element('article', { class: 'note-row' }, show,
    open ? button(t('完成', 'Done'), () => action('complete', note))
      : button(t('恢复', 'Restore'), () => action('restore', note)));
}
function preferences() {
  const prefs = state.preferences;
  const range = (key, min, max, step) => {
    const input = element('input', { type: 'range', min, max, step, value: prefs[key] });
    input.addEventListener('change', () => preference(key, Number(input.value)));
    return input;
  };
  return element('section', { class: 'section stack' }, element('h2', {}, t('设置', 'Settings')),
    field(t('外观', 'Appearance'), selector(t('主题', 'Theme'),
      [['system', t('跟随系统', 'System')], ['light', t('浅色', 'Light')], ['dark', t('深色', 'Dark')]],
      prefs.theme, theme => preference('theme', theme))),
    check(t('鼠标停在屏幕顶边时展开晾衣绳', 'Show the line when the pointer pauses at the top edge'),
      prefs.autoReveal, value => preference('autoReveal', value)),
    check(t('关闭窗口时保留在系统托盘', 'Keep running in the system tray when the window closes'),
      prefs.closeToTray, value => preference('closeToTray', value)),
    check(t('启用快速新增快捷键 Ctrl+Alt+N', 'Enable Ctrl+Alt+N for quick notes'), prefs.shortcut, value => preference('shortcut', value)),
    element('details', { class: 'stack' }, element('summary', {}, t('便签外观与间距', 'Paper and spacing')),
      field(t('默认纹理', 'Default texture'), selector(t('默认纹理', 'Default texture'), Object.entries(paperLabels).map(([key, words]) => [key, t(...words)]), prefs.paper, value => preference('paper', value))),
      field(t('默认颜色', 'Default color'), selector(t('默认颜色', 'Default color'), Object.entries(shadeLabels).map(([key, words]) => [key, t(...words)]), prefs.shade, value => preference('shade', value))),
      field(t('尺寸', 'Size'), range('scale', 0.75, 1.35, 0.05)),
      field(t('间距', 'Gap'), range('gap', 12, 64, 1))));
}
function toLocal(date) {
  const time = new Date(date);
  return new Date(time.valueOf() - time.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function details(title, ...items) { return element('details', { class: 'stack' }, element('summary', {}, title), ...items); }
function edit(note) {
  if (dialog.open) dialog.close();
  if (note && !matches(note, 'open')) {
    dialog.replaceChildren(element('div', { class: 'stack' }, element('h2', {}, t('便签', 'Note')),
      element('p', { class: 'note-text' }, note.text),
      element('footer', {}, button(t('关闭', 'Close'), () => dialog.close()),
        button(t('恢复', 'Restore'), async () => { if (await action('restore', note)) dialog.close(); }),
        note.deletedAt ? button(t('永久删除', 'Delete Permanently'), async () => {
          if (confirm(t('永久删除这张便签？', 'Permanently delete this note?')) && await action('purge', note)) dialog.close();
        }) : null)));
    dialog.showModal();
    return;
  }
  const text = element('textarea', { required: '', maxlength: '20000', placeholder: t('要做什么？', 'What needs doing?') });
  text.value = note?.text ?? '';
  const due = element('input', { type: 'datetime-local' });
  if (note?.dueAt) due.value = toLocal(note.dueAt);
  const prefs = state.preferences;
  const paper = selector(t('纹理', 'Texture'), Object.entries(paperLabels).map(([key, words]) => [key, t(...words)]), note?.paper ?? prefs.paper);
  const shade = selector(t('纸色', 'Paper color'), Object.entries(shadeLabels).map(([key, words]) => [key, t(...words)]), note?.shade ?? prefs.shade);
  const layout = selector(t('子任务布局', 'Subtask layout'), [['vertical', t('竖排', 'Vertical')], ['horizontal', t('横排', 'Horizontal')]], note?.subtaskLayout ?? 'vertical');
  let hanging = note?.hanging ?? true;
  const subs = structuredClone(note?.subtasks ?? []);
  const subEditor = element('div', { class: 'stack' });
  function add(nodes) { nodes.push({ id: crypto.randomUUID(), text: '', completed: false, children: [] }); refreshSubs(); }
  function editSubs(nodes, depth) {
    return element('div', { class: 'subs' }, ...nodes.map((sub, index) => {
      const input = element('input', { type: 'text', maxlength: '2000', required: '', 'aria-label': t('子任务', 'Subtask') });
      input.value = sub.text;
      input.addEventListener('input', () => { sub.text = input.value; });
      return element('div', { class: 'subedit' }, element('div', { class: 'row wrap' },
        check(t('完成', 'Done'), sub.completed, value => { sub.completed = value; }), input,
        depth < 11 ? button(t('添加下一级', 'Add Child'), () => add(sub.children)) : null,
        button(t('移除', 'Remove'), () => { nodes.splice(index, 1); refreshSubs(); })),
        sub.children.length ? editSubs(sub.children, depth + 1) : null);
    }));
  }
  function refreshSubs() { subEditor.replaceChildren(editSubs(subs, 0), button(t('添加子任务', 'Add Subtask'), () => add(subs))); }
  refreshSubs();
  const error = element('p', { class: 'muted', role: 'alert' });
  const save = element('button', { type: 'submit', class: 'primary' }, t('保存便签', 'Save Note'));
  const form = element('form', { class: 'stack' },
    element('h2', {}, note ? t('编辑便签', 'Edit Note') : t('新增便签', 'New Note')),
    field(t('任务内容', 'Task'), text),
    field(t('截止时间（可选）', 'Deadline (optional)'), due),
    check(t('挂在晾衣绳上', 'Hang on the clothesline'), hanging, value => { hanging = value; }),
    details(t('子任务', 'Subtasks'), field(t('排列', 'Layout'), layout), subEditor),
    details(t('便签外观', 'Paper Appearance'), field(t('纹理', 'Texture'), paper), field(t('纸色', 'Paper color'), shade)),
    error, element('footer', { class: 'row wrap' }, save, button(t('取消', 'Cancel'), () => dialog.close()),
      note ? button(t('完成任务', 'Complete'), async () => { if (await action('complete', note)) dialog.close(); }) : null,
      note ? button(t('移到最近删除', 'Move to Trash'), async () => { if (await action('trash', note)) dialog.close(); }) : null));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!text.value.trim()) { error.textContent = t('请输入任务内容。', 'Enter a task first.'); return; }
    const fields = { text: text.value.trim(), dueAt: due.value ? new Date(due.value).toISOString() : null,
      paper: paper.value, shade: shade.value, hanging, subtasks: subs, subtaskLayout: layout.value };
    save.disabled = true;
    try {
      if (await (note ? action('update', note, fields) : run({ type: 'create', fields }))) dialog.close();
      else error.textContent = t('保存失败，当前编辑仍保留。', 'Save failed. Your edits are still here.');
    } finally { save.disabled = false; }
  });
  dialog.replaceChildren(form);
  dialog.showModal();
}

function paper(note, ...children) {
  return element('div', { class: 'paper ' + note.paper, style: '--paper:' + shades[note.shade] }, ...children);
}
function countdown(deadline) {
  const seconds = Math.floor((Date.parse(deadline) - Date.now()) / 1000);
  const minutes = Math.ceil(Math.abs(seconds) / 60);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes % 1440 / 60);
  const remaining = minutes % 60;
  const time = t(days + '天 ' + hours + '小时 ' + remaining + '分钟', days + 'd ' + hours + 'h ' + remaining + 'm');
  return seconds <= 0 ? t('超时 ', 'Overdue ') + time : time;
}
function subCards(note, nodes) {
  return element('div', { class: 'subs ' + note.subtaskLayout }, ...nodes.map(node => {
    const control = button(node.text, () => {
      const subtasks = structuredClone(note.subtasks);
      const find = items => {
        for (const item of items) {
          if (item.id === node.id) return item;
          const child = find(item.children);
          if (child) return child;
        }
      };
      find(subtasks).completed = !node.completed;
      action('update', note, { subtasks });
    }, { 'aria-pressed': String(node.completed) });
    if (node.completed) control.prepend('✓ ');
    return element('div', { class: 'subitem' }, paper(note, control),
      node.children.length ? subCards(note, node.children) : null);
  }));
}
function clearDrop() {
  if (dragTarget) dragTarget.card.removeAttribute('data-drop');
  dragTarget = null;
}
async function reorder(id, targetId, placement) {
  clearDrop();
  sourceId = null;
  await run({ type: 'reorder', id, targetId, placement });
  render();
}
function hangingCard(note, notes) {
  const card = element('article', { class: 'hanging-note' });
  const drag = button(t('拖动排序', 'Drag to reorder'), () => {}, { class: 'drag-handle', draggable: 'true',
    title: t('左右拖动，或按 Alt+方向键', 'Drag left or right, or use Alt+arrow') });
  drag.addEventListener('dragstart', event => {
    sourceId = note.id;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', note.id);
    event.dataTransfer.setDragImage(card, card.offsetWidth / 2, 20);
    card.classList.add('dragging');
  });
  drag.addEventListener('dragend', () => {
    if (!sourceId) return;
    sourceId = null;
    clearDrop();
    render();
  });
  drag.addEventListener('keydown', event => {
    if (!event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const previous = event.key === 'ArrowLeft';
    const neighbor = notes[notes.indexOf(note) + (previous ? -1 : 1)];
    if (!neighbor) return;
    event.preventDefault();
    reorder(note.id, neighbor.id, previous ? 'before' : 'after').then(() => {
      document.querySelector('[data-note="' + note.id + '"] .drag-handle')?.focus();
    });
  });
  card.dataset.note = note.id;
  card.addEventListener('dragover', event => {
    if (!sourceId || sourceId === note.id) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const from = notes.findIndex(item => item.id === sourceId);
    const placement = from < notes.indexOf(note) ? 'after' : 'before';
    if (dragTarget?.card !== card) clearDrop();
    dragTarget = { card, placement };
    card.dataset.drop = placement;
  });
  card.addEventListener('dragleave', event => {
    if (!card.contains(event.relatedTarget) && dragTarget?.card === card) clearDrop();
  });
  card.addEventListener('drop', event => {
    if (!sourceId || dragTarget?.card !== card) return;
    event.preventDefault();
    reorder(sourceId, note.id, dragTarget.placement);
  });
  card.append(paper(note, drag, element('p', { class: 'note-text' }, note.text),
    element('div', { class: 'row wrap' },
      button(t('编辑', 'Edit'), () => api.view('edit', note.id)),
      button(t('完成', 'Done'), () => action('complete', note)))),
    note.dueAt ? element('span', { class: 'countdown', 'data-deadline': note.dueAt }, countdown(note.dueAt)) : null,
    note.subtasks.length ? subCards(note, note.subtasks) : null);
  return card;
}
function clothesline() {
  const notes = state.notes.filter(note => matches(note, 'hanging'));
  const rope = element('section', { class: 'rope',
    style: '--width:' + Math.round(190 * state.preferences.scale) + 'px;--gap:' + state.preferences.gap + 'px' },
    ...notes.map(note => hangingCard(note, notes)));
  if (!notes.length) rope.append(element('p', { class: 'muted' }, t('晾衣绳还是空的。', 'Nothing is hanging yet.')));
  return [element('header', { class: 'rope-top' }, element('strong', {}, t('晾衣绳', 'Clothesline')),
    element('div', { class: 'row' }, button(t('新增便签', 'New Note'), () => api.view('new'), { class: 'primary' }),
      button(t('打开主窗口', 'Open Workspace'), () => api.view('workspace')),
      button(t('收起', 'Hide'), () => api.view('close-line')))), rope];
}
function render() {
  if (!state) return;
  const oldScroll = root.querySelector('.rope')?.scrollLeft ?? 0;
  const prefs = state.preferences;
  document.documentElement.lang = prefs.language === 'en' ? 'en' : 'zh-Hans';
  document.documentElement.dataset.theme = prefs.theme === 'system'
    ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : prefs.theme;
  const content = !prefs.language || showHelp ? welcome() : isLine ? clothesline() : workspace();
  root.replaceChildren(...[content].flat());
  const rope = root.querySelector('.rope');
  if (rope) rope.scrollLeft = oldScroll;
}

api.onState(accept);
api.onAction(({ action: intent, id }) => {
  if (!state?.preferences.language || isLine) return;
  if (intent === 'new') edit();
  if (intent === 'edit') {
    const note = state.notes.find(item => item.id === id);
    if (note) edit(note);
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && isLine) api.view('close-line');
  if (event.key.toLowerCase() === 'n' && event.ctrlKey && !isLine && state?.preferences.language && !dialog.open) {
    event.preventDefault();
    edit();
  }
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', render);
setInterval(() => {
  for (const label of document.querySelectorAll('[data-deadline]')) label.textContent = countdown(label.dataset.deadline);
}, 15000);
api.snapshot().then(result => {
  if (result.state) accept(result.state);
  else root.replaceChildren(element('section', { class: 'section stack' }, element('h1', {}, 'HangNotes'),
    element('p', {}, '无法读取便签，原文件已保留。 / Could not read your notes. The original files are intact.')));
});
