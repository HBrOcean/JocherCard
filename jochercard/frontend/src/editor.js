// JocherCard 编辑器核心 — VS Code 式文件树 / 多标签 / Blockly 工作区 / 代码预览 / 导出

import * as Blockly from 'blockly';
import * as zhHans from 'blockly/msg/zh-hans';
import { defineBlocks, buildToolbox } from './blocks.js';
import { getGenerator, generators } from './generators/index.js';
import { historyActionForKey, isTypingTarget } from './history.js';
import {
  APP_VERSION, FORGE_VERSION, PROJECT_SETTINGS_FILE,
  CLASS_FILE_SUFFIX, MAIN_FILE_SUFFIX, FORGE_FILE_RE, createDefaultProject,
  AUTOSAVE_PREFIX, AUTOSAVE_DELAY_MS,
  PREVIEW_DEBOUNCE_MS, MAX_PREVIEW_CHARS, TOAST_DURATION_MS,
} from './config.js';
import { api } from './api.js';

Blockly.setLocale(zhHans);
defineBlocks();

// ---------- 主题(Scratch 风格 zelos 渲染器 + 深色) ----------

const jcTheme = Blockly.Theme.defineTheme('jochercard', {
  base: Blockly.Themes.Zelos,
  componentStyles: {
    workspaceBackgroundColour: '#1b1b1f',
    toolboxBackgroundColour: '#252526',
    toolboxForegroundColour: '#d4d4d4',
    flyoutBackgroundColour: '#202024',
    flyoutForegroundColour: '#cccccc',
    flyoutOpacity: 1,
    scrollbarColour: '#4a4a4a',
    insertionMarkerColour: '#ffffff',
    insertionMarkerOpacity: 0.4,
    cursorColour: '#4f8cff',
    selectedGlowColour: '#4f8cff',
  },
  fontStyle: { family: 'Segoe UI, PingFang SC, Microsoft YaHei, sans-serif', size: 12 },
});

// ---------- 全局状态 ----------

const state = {
  workspaceRoot: null,
  project: createDefaultProject(),
  files: new Map(),   // relPath -> file model
  activeRel: null,
  previewVisible: true,
};

const $ = (sel) => document.querySelector(sel);

function fileNameOf(rel) {
  const i = rel.lastIndexOf('/');
  return i < 0 ? rel : rel.slice(i + 1);
}

function baseNameOf(rel) {
  const n = fileNameOf(rel);
  return n.replace(FORGE_FILE_RE, '');
}

function fileKind(rel) {
  if (rel.endsWith(CLASS_FILE_SUFFIX)) return 'class';
  if (rel.endsWith(MAIN_FILE_SUFFIX)) return 'main';
  return 'other';
}

function fileIcon(rel) {
  const k = fileKind(rel);
  if (k === 'class') return '🧩';
  if (k === 'main') return '🚀';
  return '📄';
}

// ---------- Toast ----------

let toastTimer = null;
export function toast(msg, type = '') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = type;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), TOAST_DURATION_MS);
}

// ---------- 项目设置 ----------

async function loadProjectSettings() {
  try {
    const text = await api.readFile(PROJECT_SETTINGS_FILE);
    const obj = JSON.parse(text);
    state.project = { ...createDefaultProject(), ...obj };
  } catch {
    state.project = createDefaultProject();
    await saveProjectSettings();
  }
  // 兼容旧配置: 目标语言不可用时回落到 C++
  if (!generators[state.project.targetLanguage]) state.project.targetLanguage = 'cpp';
}

async function saveProjectSettings() {
  if (!state.workspaceRoot) return;
  try {
    await api.writeFile(PROJECT_SETTINGS_FILE, JSON.stringify(state.project, null, 2));
  } catch (e) {
    toast('保存项目设置失败: ' + e.message, 'error');
  }
}

// ---------- 资源管理器 ----------

async function refreshTree() {
  if (!state.workspaceRoot) return;
  try {
    const { tree } = await api.tree();
    renderTree(tree);
    $('#workspace-indicator').textContent = state.workspaceRoot;
    $('#status-workspace').textContent = '工作区: ' + state.workspaceRoot;
  } catch (e) {
    toast('读取文件树失败: ' + e.message, 'error');
  }
}

function renderTree(root) {
  const box = $('#file-tree');
  box.innerHTML = '';
  const rootNode = document.createElement('div');
  rootNode.className = 'tree-row root-row';
  rootNode.innerHTML = `<span class="icon">🗂</span><span class="label">${escapeHtml(fileNameOf(state.workspaceRoot))}</span>`;
  box.appendChild(rootNode);

  const kids = document.createElement('div');
  kids.className = 'tree-children';
  box.appendChild(kids);

  // 排序: 主程序 > 类 > 其他文件,目录穿插在各类分组之后
  const entries = (root.children || []).slice();
  const weight = (n) => {
    if (n.type === 'dir') return 2;
    const k = fileKind(n.path);
    return k === 'main' ? 0 : k === 'class' ? 1 : 3;
  };
  entries.sort((a, b) => weight(a) - weight(b) || a.name.localeCompare(b.name));

  for (const node of entries) {
    kids.appendChild(renderNode(node, 1));
  }
}

function renderNode(node, depth) {
  const wrap = document.createElement('div');
  wrap.className = 'tree-node';

  const row = document.createElement('div');
  row.className = 'tree-row';
  row.style.paddingLeft = 8 + depth * 14 + 'px';
  row.dataset.path = node.path;

  const isDir = node.type === 'dir';
  const isForge = fileKind(node.path) !== 'other';
  const actions = [];
  if (isForge) {
    actions.push(`<button data-act="rename" title="重命名">✎</button>`);
  }
  actions.push(`<button data-act="delete" title="删除">🗑</button>`);

  row.innerHTML = `
    <span class="twisty">${isDir ? '▶' : ''}</span>
    <span class="icon">${isDir ? '📁' : fileIcon(node.path)}</span>
    <span class="label" title="${escapeHtml(node.path)}">${escapeHtml(node.name)}</span>
    <span class="row-actions">${actions.join('')}</span>`;

  if (isDir) {
    const kidsBox = document.createElement('div');
    kidsBox.className = 'tree-children hidden';
    let expanded = false;
    row.addEventListener('click', (ev) => {
      if (ev.target.closest('button')) return;
      expanded = !expanded;
      kidsBox.classList.toggle('hidden', !expanded);
      row.querySelector('.twisty').textContent = expanded ? '▼' : '▶';
      row.querySelector('.icon').textContent = expanded ? '📂' : '📁';
    });
    const entries = (node.children || []).slice()
      .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? 1 : -1));
    for (const child of entries) kidsBox.appendChild(renderNode(child, depth + 1));
    wrap.appendChild(row);
    wrap.appendChild(kidsBox);
  } else {
    row.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button');
      if (btn) {
        ev.stopPropagation();
        if (btn.dataset.act === 'rename') renameFileDialog(node.path);
        if (btn.dataset.act === 'delete') deleteFileDialog(node.path);
        return;
      }
      openFile(node.path);
    });
    wrap.appendChild(row);
  }
  return wrap;
}

// ---------- 文件模型 / 标签页 ----------

async function openFile(rel) {
  if (!isForgeFile(rel)) {
    toast(`仅支持编辑积木文件 (${CLASS_FILE_SUFFIX} / ${MAIN_FILE_SUFFIX})`, 'error');
    return;
  }
  if (state.files.has(rel)) {
    activateTab(rel);
    return;
  }
  let text;
  try {
    text = await api.readFile(rel);
  } catch (e) {
    toast(e.status === 404 ? `文件不存在: ${rel}` : `打开文件失败: ${e.message}`, 'error');
    return;
  }
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    toast(`文件内容损坏（JSON 解析失败）: ${rel}`, 'error');
    return;
  }
  const restored = maybeRestoreAutosave(rel, text);
  if (restored) doc = restored;
  if (!doc || doc.forge !== FORGE_VERSION || !doc.workspace) {
    toast('不是有效的 JocherCard 积木文件', 'error');
    return;
  }

  // 创建 DOM
  const panel = document.createElement('div');
  panel.className = 'tab-panel';
  panel.dataset.path = rel;
  const bdiv = document.createElement('div');
  bdiv.className = 'blockly-div';
  panel.appendChild(bdiv);
  $('#tab-panels').appendChild(panel);

  const tab = document.createElement('div');
  tab.className = 'tab';
  tab.dataset.path = rel;
  tab.innerHTML = `
    <span class="icon">${fileIcon(rel)}</span>
    <span class="label">${escapeHtml(baseNameOf(rel))}</span>
    <span class="dirty hidden">●</span>
    <button class="close" title="关闭">×</button>`;
  $('#tabbar').appendChild(tab);

  tab.addEventListener('click', (ev) => {
    if (ev.target.closest('.close')) { closeFile(rel); return; }
    activateTab(rel);
  });

  // Blockly 工作区
  const model = {
    rel,
    kind: doc.kind,
    name: doc.name || '',
    ws: null,
    dirty: false,
    autosaveTimer: null,
    panel,
    tab,
  };
  state.files.set(rel, model);

  // 先让面板可见,再注入 Blockly,保证画布尺寸计算正确
  panel.classList.add('active');
  const ws = Blockly.inject(bdiv, {
    toolbox: buildToolbox(state.project.blockMode),
    renderer: 'zelos',
    theme: jcTheme,
    trashcan: true,
    zoom: { controls: true, wheel: true, startScale: 0.85, minScale: 0.4, maxScale: 2.2 },
    grid: { spacing: 28, length: 3, colour: '#2c2c30', snap: false },
    move: { scrollbars: { horizontal: true, vertical: true }, drag: true, wheel: true },
  });
  model.ws = ws;

  activateTab(rel);
  try {
    Blockly.serialization.workspaces.load(doc.workspace, ws);
  } catch (e) {
    toast('载入积木失败: ' + e.message, 'error');
  }
  schedulePreview();

  ws.addChangeListener((ev) => {
    if (ev.isUiEvent) return;
    if (![Blockly.Events.BLOCK_CHANGE, Blockly.Events.BLOCK_CREATE, Blockly.Events.BLOCK_DELETE,
      Blockly.Events.BLOCK_MOVE, Blockly.Events.VAR_CREATE, Blockly.Events.VAR_DELETE].includes(ev.type)) return;
    if (!model.dirty) {
      model.dirty = true;
      renderDirtyMarks();
    }
    schedulePreview();
    scheduleAutosave(model);
  });
}

function isForgeFile(rel) {
  const k = fileKind(rel);
  return k === 'class' || k === 'main';
}

function activateTab(rel) {
  state.activeRel = rel;
  for (const [p, m] of state.files) {
    const active = p === rel;
    m.tab.classList.toggle('active', active);
    m.panel.classList.toggle('active', active);
    if (active) {
      Blockly.svgResize(m.ws);
      m.ws.scrollCenter();
    }
  }
  document.querySelectorAll('#file-tree .tree-row').forEach((r) => {
    r.classList.toggle('selected', r.dataset.path === rel);
  });
  $('#welcome').classList.toggle('hidden', state.files.size > 0);
  schedulePreview();
}

async function closeFile(rel) {
  const m = state.files.get(rel);
  if (!m) return;
  if (m.dirty) {
    const ok = confirm(`“${baseNameOf(rel)}” 有未保存的修改,保存并关闭?`);
    if (!ok) return;
    await saveFile(rel);
  }
  m.ws.dispose();
  m.panel.remove();
  m.tab.remove();
  clearTimeout(m.autosaveTimer);
  state.files.delete(rel);
  if (state.activeRel === rel) {
    const next = state.files.keys().next();
    state.activeRel = next.done ? null : next.value;
    if (state.activeRel) activateTab(state.activeRel);
  }
  $('#welcome').classList.toggle('hidden', state.files.size > 0);
  schedulePreview();
}

function renderDirtyMarks() {
  let dirtyCount = 0;
  for (const [rel, m] of state.files) {
    m.tab.querySelector('.dirty').classList.toggle('hidden', !m.dirty);
    m.tab.querySelector('.label').textContent = baseNameOf(rel);
    if (m.dirty) dirtyCount++;
  }
  $('#status-dirty').textContent = dirtyCount ? `${dirtyCount} 个未保存文件` : '';
}

// ---------- 自动保存(localStorage, 防抖 3s) ----------

function autosaveKey(rel) {
  return `${AUTOSAVE_PREFIX}${state.workspaceRoot || ''}::${rel}`;
}

function scheduleAutosave(model) {
  clearTimeout(model.autosaveTimer);
  model.autosaveTimer = setTimeout(() => writeAutosave(model), AUTOSAVE_DELAY_MS);
}

function writeAutosave(model) {
  try {
    const text = serializeFile(model);
    localStorage.setItem(autosaveKey(model.rel), JSON.stringify({ ts: Date.now(), text }));
  } catch {
    // 存储配额不足或隐私模式: 静默放弃自动保存, 不影响正常编辑
  }
}

function clearAutosave(rel) {
  try { localStorage.removeItem(autosaveKey(rel)); } catch { /* ignore */ }
}

/** 打开文件时检查是否有更新的自动保存; 有则询问是否恢复。 */
function maybeRestoreAutosave(rel, fileText) {
  let raw = null;
  try { raw = localStorage.getItem(autosaveKey(rel)); } catch { return null; }
  if (!raw) return null;
  let saved = null;
  try { saved = JSON.parse(raw); } catch { /* 损坏的自动保存 */ }
  if (!saved || typeof saved.text !== 'string') { clearAutosave(rel); return null; }
  if (saved.text === fileText) { clearAutosave(rel); return null; }
  let restored = null;
  const when = new Date(saved.ts || Date.now()).toLocaleString();
  if (window.confirm(`检测到 ${when} 的自动保存（上次未正常保存），是否恢复？`)) {
    try { restored = JSON.parse(saved.text); } catch { restored = null; }
  }
  if (!restored) clearAutosave(rel);
  return restored;
}

/** 切换工作区时清理其他工作区遗留的自动保存, 避免无限增长。 */
function pruneAutosaves() {
  try {
    const keep = `${AUTOSAVE_PREFIX}${state.workspaceRoot || ''}::`;
    const stale = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(AUTOSAVE_PREFIX) && !k.startsWith(keep)) stale.push(k);
    }
    for (const k of stale) localStorage.removeItem(k);
  } catch { /* ignore */ }
}

// ---------- 序列化 / 保存 ----------

function serializeFile(m) {
  return JSON.stringify({
    forge: FORGE_VERSION,
    kind: m.kind,
    name: m.kind === 'class' ? m.name : undefined,
    workspace: Blockly.serialization.workspaces.save(m.ws),
  }, null, 2);
}

async function saveFile(rel) {
  const m = state.files.get(rel);
  if (!m) return;
  try {
    await api.writeFile(rel, serializeFile(m));
    m.dirty = false;
    clearTimeout(m.autosaveTimer);
    clearAutosave(rel);
    renderDirtyMarks();
  } catch (e) {
    toast('保存失败: ' + e.message, 'error');
  }
}

async function saveAll() {
  for (const rel of state.files.keys()) {
    await saveFile(rel);
  }
}

// ---------- 新建 / 重命名 / 删除 ----------

function seedClassWorkspace(className) {
  return {
    blocks: {
      blocks: [{
        type: 'bf_class',
        x: 30, y: 30,
        fields: { NAME: className },
        inputs: {
          FIELDS: { block: { type: 'bf_field', fields: { TYPE: 'int', NAME: 'age' } } },
          METHODS: {
            block: {
              type: 'bf_method',
              fields: { RET: 'void', NAME: 'greet' },
              inputs: {
                BODY: {
                  block: {
                    type: 'bf_print',
                    fields: { NEWLINE: true },
                    inputs: { VALUE: { shadow: { type: 'bf_str', fields: { TEXT: `你好,我是${className}` } } } },
                  },
                },
              },
            },
          },
        },
      }],
    },
  };
}

function seedMainWorkspace() {
  return {
    blocks: {
      blocks: [{
        type: 'bf_main',
        x: 30, y: 30,
        inputs: {
          BODY: {
            block: {
              type: 'bf_print',
              fields: { NEWLINE: true },
              inputs: { VALUE: { shadow: { type: 'bf_str', fields: { TEXT: '你好, JocherCard!' } } } },
            },
          },
        },
      }],
    },
  };
}

async function createClassFile(className) {
  const rel = `${className}${CLASS_FILE_SUFFIX}`;
  const doc = { forge: FORGE_VERSION, kind: 'class', name: className, workspace: seedClassWorkspace(className) };
  try {
    await api.writeFile(rel, JSON.stringify(doc, null, 2));
  } catch (e) {
    toast('创建失败: ' + e.message, 'error');
    return;
  }
  await refreshTree();
  await openFile(rel);
}

async function createMainFile() {
  let rel = `main${MAIN_FILE_SUFFIX}`;
  let n = 1;
  const exists = await pathExists(rel);
  while (exists) {
    n++;
    rel = `main${n}${MAIN_FILE_SUFFIX}`;
    if (!(await pathExists(rel))) break;
  }
  const doc = { forge: FORGE_VERSION, kind: 'main', workspace: seedMainWorkspace() };
  try {
    await api.writeFile(rel, JSON.stringify(doc, null, 2));
  } catch (e) {
    toast('创建失败: ' + e.message, 'error');
    return;
  }
  await refreshTree();
  await openFile(rel);
}

async function pathExists(rel) {
  try {
    await api.readFile(rel);
    return true;
  } catch {
    return false;
  }
}

async function renameFileDialog(rel) {
  const k = fileKind(rel);
  if (k === 'other') {
    toast('仅支持重命名积木文件', 'error');
    return;
  }
  const m = state.files.get(rel);
  if (m && m.dirty) await saveFile(rel);

  const initial = k === 'class' ? baseNameOf(rel) : fileNameOf(rel);
  const input = await promptDialog(k === 'class' ? '重命名类' : '重命名主程序', initial);
  if (input === null) return;

  let newRel;
  if (k === 'class') {
    if (!/^[A-Za-z_]\w*$/.test(input)) {
      toast('类名必须是合法标识符(字母/数字/下划线,且不以数字开头)', 'error');
      return;
    }
    newRel = `${input}${CLASS_FILE_SUFFIX}`;
  } else {
    newRel = input.endsWith(MAIN_FILE_SUFFIX) ? input : input + MAIN_FILE_SUFFIX;
  }
  if (newRel === rel) return;

  // 若类文件被重命名,同步文件内的类名
  try {
    if (k === 'class') {
      const doc = JSON.parse(await api.readFile(rel));
      doc.name = input;
      if (doc.workspace && doc.workspace.blocks) {
        for (const b of doc.workspace.blocks.blocks || []) {
          if (b.type === 'bf_class') b.fields = { ...(b.fields || {}), NAME: input };
        }
      }
      await api.writeFile(rel, JSON.stringify(doc, null, 2));
    }
    await api.rename(rel, newRel);
  } catch (e) {
    toast('重命名失败: ' + e.message, 'error');
    return;
  }
  if (state.files.has(rel)) await closeFile(rel);
  await refreshTree();
  await openFile(newRel);
}

async function deleteFileDialog(rel) {
  if (!confirm(`确定删除 “${fileNameOf(rel)}” ?此操作不可恢复。`)) return;
  try {
    await api.delete(rel);
  } catch (e) {
    toast('删除失败: ' + e.message, 'error');
    return;
  }
  if (state.files.has(rel)) await closeFile(rel);
  await refreshTree();
}

// ---------- 代码预览 / 生成 ----------

let previewTimer = null;
function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(renderPreview, PREVIEW_DEBOUNCE_MS);
}

async function renderPreview() {
  const box = $('#preview-body');
  const gen = getGenerator(state.project.targetLanguage);
  const langSel = $('#lang-select');
  if (langSel) langSel.value = gen.id;
  $('#status-lang').textContent = gen.statusLabel;

  const rel = state.activeRel;
  if (!rel || !state.files.has(rel)) {
    box.innerHTML = '<div class="preview-empty">打开积木文件后显示生成的代码</div>';
    return;
  }
  const m = state.files.get(rel);
  const doc = {
    kind: m.kind,
    name: m.name,
    fileName: m.rel,
    workspaceJson: Blockly.serialization.workspaces.save(m.ws),
  };
  let files;
  try {
    files = gen.generate({ files: [doc] });
  } catch (e) {
    box.innerHTML = `<div class="preview-empty">生成失败: ${escapeHtml(e.message)}</div>`;
    return;
  }
  box.innerHTML = files.map((f) => {
    const truncated = f.content.length > MAX_PREVIEW_CHARS;
    const shown = truncated ? f.content.slice(0, MAX_PREVIEW_CHARS) : f.content;
    const note = truncated
      ? `<div class="preview-empty">内容过长，仅显示前 ${MAX_PREVIEW_CHARS.toLocaleString()} 个字符（导出文件不受影响）</div>`
      : '';
    return `
    <div class="code-section">
      <div class="code-filename">${escapeHtml(f.path)}</div>
      <pre class="code">${highlight(gen.id, shown)}</pre>
      ${note}
    </div>`;
  }).join('');
}

// 简易 C++ 高亮(单次扫描, 避免关键字替换破坏已插入的标签)
function highlight(lang, code) {
  if (lang !== 'cpp') return escapeHtml(code);
  const out = escapeHtml(code);
  const re = /(&quot;[^&]*?&quot;)|\/\/[^\n]*|\b(pragma once|class|public|private|if|else|while|for|return|break|continue|int|long|float|double|bool|void|true|false|std|include)\b|\b(\d+(?:\.\d+)?)\b/g;
  return out.replace(re, (m, str, kw, num) => {
    if (str) return `<span class="s">${m}</span>`;
    if (kw) return `<span class="k">${m}</span>`;
    if (num) return `<span class="n">${m}</span>`;
    return `<span class="c">${m}</span>`; // 行注释
  });
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ---------- 导出 ----------

async function exportSource() {
  if (!state.workspaceRoot) {
    toast('请先打开一个工作区文件夹', 'error');
    return;
  }
  await saveAll();
  await refreshTree();

  try {
    const { tree } = await api.tree();
    const forgeFiles = [];
    collectForge(tree, forgeFiles);

    const project = { files: [] };
    for (const rel of forgeFiles) {
      const text = await api.readFile(rel);
      const doc = JSON.parse(text);
      project.files.push({
        kind: doc.kind,
        name: doc.name || '',
        fileName: rel,
        workspaceJson: doc.workspace,
      });
    }
    const gen = getGenerator(state.project.targetLanguage);
    const outFiles = gen.generate(project);
    const result = await api.exportFiles(gen.exportDir, outFiles);
    toast(`已导出 ${result.written.length} 个文件 → ${gen.exportDir}/ (${result.written.join(', ')})`, 'ok');
    await refreshTree();
  } catch (e) {
    toast('导出失败: ' + e.message, 'error');
  }
}

function collectForge(node, out) {
  if (node.type === 'file') {
    if (isForgeFile(node.path)) out.push(node.path);
    return;
  }
  for (const c of node.children || []) collectForge(c, out);
}

// ---------- 打开文件夹 / 模态框 ----------

async function openFolderDialog() {
  const backdrop = $('#modal-backdrop');
  const input = $('#modal-path');
  const dirsBox = $('#modal-dirs');
  let current = null;

  async function load(path) {
    try {
      const r = await api.browse(path);
      current = r.path;
      input.value = r.path;
      dirsBox.innerHTML = '';
      if (r.parent) {
        const up = document.createElement('div');
        up.className = 'dir-row';
        up.innerHTML = `<span>↩</span><span>..</span>`;
        up.addEventListener('dblclick', () => load(r.parent));
        dirsBox.appendChild(up);
      }
      for (const d of r.dirs) {
        const row = document.createElement('div');
        row.className = 'dir-row';
        row.innerHTML = `<span>📁</span><span>${escapeHtml(d)}</span>`;
        row.addEventListener('click', () => load(joinPath(r.path, d)));
        row.addEventListener('dblclick', () => openIt(joinPath(r.path, d)));
        dirsBox.appendChild(row);
      }
      if (!r.dirs.length) dirsBox.innerHTML = '<div class="dir-row" style="color:#888">(空目录 — 可直接点「打开此目录」)</div>';
    } catch (e) {
      toast('浏览目录失败: ' + e.message, 'error');
    }
  }

  function joinPath(base, name) {
    return base.endsWith('/') || base.endsWith('\\') ? base + name : base + '/' + name;
  }

  async function openIt(path) {
    try {
      const r = await api.openWorkspace(path);
      await onWorkspaceOpened(r.workspace);
      backdrop.classList.add('hidden');
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  $('#modal-ok').onclick = () => openIt(input.value.trim());
  $('#modal-up').onclick = () => {
    const i = Math.max(current.lastIndexOf('/'), current.lastIndexOf('\\'));
    if (i > 0) load(current.slice(0, i));
  };
  $('#modal-cancel').onclick = () => backdrop.classList.add('hidden');

  backdrop.classList.remove('hidden');
  await load(state.workspaceRoot || null);
}

function promptDialog(title, initial = '') {
  return new Promise((resolve) => {
    const backdrop = $('#prompt-backdrop');
    const input = $('#prompt-input');
    $('#prompt-title').textContent = title;
    input.value = initial;
    backdrop.classList.remove('hidden');
    input.focus();
    input.select();

    function done(val) {
      backdrop.classList.add('hidden');
      $('#prompt-ok').onclick = null;
      $('#prompt-cancel').onclick = null;
      input.onkeydown = null;
      resolve(val);
    }
    $('#prompt-ok').onclick = () => done(input.value.trim());
    $('#prompt-cancel').onclick = () => done(null);
    input.onkeydown = (e) => {
      if (e.key === 'Enter') done(input.value.trim());
      if (e.key === 'Escape') done(null);
    };
  });
}

// ---------- 工作区打开后的初始化 ----------

async function onWorkspaceOpened(rootPath) {
  state.workspaceRoot = rootPath;
  // 关闭所有已打开标签
  for (const rel of Array.from(state.files.keys())) {
    const m = state.files.get(rel);
    m.ws.dispose();
    m.panel.remove();
    m.tab.remove();
  }
  state.files.clear();
  state.activeRel = null;

  await loadProjectSettings();
  pruneAutosaves();
  await refreshTree();
  $('#welcome').classList.remove('hidden');
  updateStatus();
  toast('已打开工作区: ' + rootPath, 'ok');
}

function updateStatus() {
  $('#status-mode').textContent = '积木模式: ' + (state.project.blockMode === 'native' ? '语言积木 (C++)' : '统一积木');
  const gen = getGenerator(state.project.targetLanguage);
  $('#status-lang').textContent = gen.statusLabel;
  const langSel = $('#lang-select');
  if (langSel) langSel.value = gen.id;
}

// ---------- 模式切换(统一积木 / 语言积木) ----------

async function toggleBlockMode() {
  state.project.blockMode = state.project.blockMode === 'unified' ? 'native' : 'unified';
  await saveProjectSettings();
  const toolbox = buildToolbox(state.project.blockMode);
  for (const m of state.files.values()) {
    m.ws.updateToolbox(toolbox);
  }
  updateStatus();
  toast(state.project.blockMode === 'native' ? '已切换到语言积木模式(显示 C++ 语法标签)' : '已切换到统一积木模式', 'ok');
}

// ---------- 示例工程 ----------

async function createDemoProject() {
  if (!state.workspaceRoot) {
    toast('请先打开一个文件夹', 'error');
    return;
  }
  await createClassFile2('Dog', demoDogDoc('Dog'));
  await api.writeFile(`Cat${CLASS_FILE_SUFFIX}`, JSON.stringify(demoCatDoc(), null, 2));
  await api.writeFile(`main${MAIN_FILE_SUFFIX}`, JSON.stringify(demoMainDoc(), null, 2));
  await refreshTree();
  toast('示例工程已创建: Dog / Cat / main', 'ok');
}

function demoDogDoc(name) {
  return {
    forge: FORGE_VERSION, kind: 'class', name,
    workspace: seedClassWorkspace(name),
  };
}

function createClassFile2(name, doc) {
  return api.writeFile(`${name}${CLASS_FILE_SUFFIX}`, JSON.stringify(doc, null, 2));
}

function demoCatDoc() {
  return {
    forge: FORGE_VERSION, kind: 'class', name: 'Cat',
    workspace: {
      blocks: {
        blocks: [{
          type: 'bf_class', x: 30, y: 30, fields: { NAME: 'Cat' },
          inputs: {
            FIELDS: {
              block: {
                type: 'bf_field', fields: { TYPE: 'string', NAME: 'name' },
                next: { block: { type: 'bf_field', fields: { TYPE: 'int', NAME: 'lives' } } },
              },
            },
            METHODS: {
              block: {
                type: 'bf_method', fields: { RET: 'void', NAME: 'meow' },
                inputs: {
                  BODY: {
                    block: {
                      type: 'bf_print', fields: { NEWLINE: true },
                      inputs: { VALUE: { shadow: { type: 'bf_str', fields: { TEXT: '喵~' } } } },
                    },
                  },
                },
              },
            },
          },
        }],
      },
    },
  };
}

function demoMainDoc() {
  return {
    forge: FORGE_VERSION, kind: 'main',
    workspace: {
      blocks: {
        blocks: [
          {
            type: 'bf_main', x: 30, y: 30,
            inputs: {
              BODY: {
                block: {
                  type: 'bf_declare',
                  fields: { TYPE: 'Dog', NAME: 'dog' },
                  next: {
                    block: {
                      type: 'bf_call_stmt', fields: { CALLEE: 'dog.greet', ARGS: '' },
                      next: {
                        block: {
                          type: 'bf_for',
                          fields: { VAR: 'i' },
                          inputs: {
                            COUNT: { shadow: { type: 'bf_num', fields: { NUM: 3 } } },
                            DO: {
                              block: {
                                type: 'bf_print', fields: { NEWLINE: true },
                                inputs: { VALUE: { block: { type: 'bf_var', fields: { NAME: 'i' } } } },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    },
  };
}

// ---------- 输入提示(变量名建议,轻量) ----------

// ---------- 撤销 / 重做 ----------

function activeWorkspace() {
  const m = state.files.get(state.activeRel);
  return m ? m.ws : null;
}

/** 对当前标签页执行撤销 / 重做; 变更会经由工作区监听器触发脏标记与预览刷新。 */
function historyStep(redo) {
  const ws = activeWorkspace();
  if (!ws) {
    toast('请先打开一个积木文件', 'error');
    return;
  }
  const pending = redo ? ws.getRedoStack().length : ws.getUndoStack().length;
  if (!pending) {
    toast(redo ? '没有可重做的操作' : '没有可撤销的操作');
    return;
  }
  ws.undo(redo);
}

// ---------- 菜单 / 事件绑定 / 启动 ----------

function bindUi() {
  // 菜单开合
  document.querySelectorAll('.menu').forEach((menu) => {
    menu.querySelector('.menu-btn').addEventListener('click', (ev) => {
      ev.stopPropagation();
      const wasOpen = menu.classList.contains('open');
      document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open'));
      if (!wasOpen) menu.classList.add('open');
    });
    menu.querySelectorAll('.menu-item').forEach((item) => {
      item.addEventListener('click', async () => {
        document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open'));
        await dispatchAction(item.dataset.action);
      });
    });
  });
  document.addEventListener('click', () => {
    document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open'));
  });

  // 工具栏按钮
  $('#btn-open-folder').addEventListener('click', openFolderDialog);
  $('#btn-new-class').addEventListener('click', async () => {
    const name = await promptDialog('新建类(合法标识符,如 Dog)');
    if (name === null) return;
    if (!/^[A-Za-z_]\w*$/.test(name)) {
      toast('类名必须是合法标识符', 'error');
      return;
    }
    await createClassFile(name);
  });
  $('#btn-new-main').addEventListener('click', createMainFile);
  $('#btn-refresh').addEventListener('click', refreshTree);
  $('#btn-export').addEventListener('click', exportSource);
  $('#btn-welcome-open').addEventListener('click', openFolderDialog);
  $('#btn-welcome-demo').addEventListener('click', createDemoProject);

  // 目标语言下拉
  const langSel = $('#lang-select');
  if (langSel) {
    langSel.innerHTML = Object.values(generators)
      .map((g) => `<option value="${g.id}">${g.label}</option>`).join('');
    langSel.addEventListener('change', async () => {
      state.project.targetLanguage = langSel.value;
      await saveProjectSettings();
      updateStatus();
      schedulePreview();
      toast('目标语言已切换为 ' + getGenerator(langSel.value).label, 'ok');
    });
  }

  // 键盘快捷键
  document.addEventListener('keydown', (e) => {
    const historyAction = historyActionForKey(e);
    if (historyAction) {
      // Blockly 画布内由 Blockly 自带快捷键处理, 输入框内保留浏览器原生撤销
      const inBlockly = e.target.closest?.('.blockly-div');
      if (!e.defaultPrevented && !inBlockly && !isTypingTarget(e.target)) {
        e.preventDefault();
        historyStep(historyAction === 'redo');
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (state.activeRel) saveFile(state.activeRel);
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
      e.preventDefault();
      exportSource();
    }
  });

  window.addEventListener('resize', () => {
    for (const m of state.files.values()) {
      if (m.rel === state.activeRel) Blockly.svgResize(m.ws);
    }
  });

  $('#status-version').textContent = 'v' + APP_VERSION;
}

async function dispatchAction(action) {
  switch (action) {
    case 'openFolder': openFolderDialog(); break;
    case 'newClass': {
      const name = await promptDialog('新建类(合法标识符,如 Dog)');
      if (name !== null && /^[A-Za-z_]\w*$/.test(name)) await createClassFile(name);
      else if (name !== null) toast('类名必须是合法标识符', 'error');
      break;
    }
    case 'newMain': createMainFile(); break;
    case 'undo': historyStep(false); break;
    case 'redo': historyStep(true); break;
    case 'save': if (state.activeRel) saveFile(state.activeRel); break;
    case 'saveAll': saveAll().then(() => toast('已全部保存', 'ok')); break;
    case 'export': exportSource(); break;
    case 'toggleMode': toggleBlockMode(); break;
    case 'togglePreview': {
      state.previewVisible = !state.previewVisible;
      $('#layout').classList.toggle('preview-hidden', !state.previewVisible);
      for (const m of state.files.values()) {
        if (m.rel === state.activeRel) setTimeout(() => Blockly.svgResize(m.ws), 50);
      }
      break;
    }
    default: break;
  }
}

export async function boot() {
  bindUi();
  try {
    const st = await api.state();
    if (st.workspace) {
      await onWorkspaceOpened(st.workspace);
      return;
    }
    if (st.lastWorkspace) {
      $('#workspace-indicator').textContent = '上次工作区: ' + st.lastWorkspace;
    }
  } catch (e) {
    toast('连接后端失败: ' + e.message, 'error');
  }
  $('#welcome').classList.remove('hidden');
}
