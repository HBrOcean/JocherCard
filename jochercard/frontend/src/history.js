// 撤销/重做快捷键映射 — 纯函数, 便于单元测试

/**
 * 将键盘事件映射为撤销/重做动作。
 * Ctrl+Z / Cmd+Z → undo；Ctrl+Shift+Z、Ctrl+Y / Cmd+Shift+Z、Cmd+Y → redo。
 * 带 Alt 的组合键不处理, 避免与系统/浏览器快捷键冲突。
 * @param {{key?: string, ctrlKey?: boolean, metaKey?: boolean, shiftKey?: boolean, altKey?: boolean}} ev
 * @returns {'undo'|'redo'|null}
 */
export function historyActionForKey(ev) {
  if (!ev || ev.altKey) return null;
  if (!(ev.ctrlKey || ev.metaKey)) return null;
  const key = String(ev.key || '').toLowerCase();
  if (key === 'z') return ev.shiftKey ? 'redo' : 'undo';
  if (key === 'y') return 'redo';
  return null;
}

/**
 * 判断事件目标是否为文本输入类元素（此时应让浏览器原生撤销生效）。
 * @param {EventTarget|null|undefined} target
 * @returns {boolean}
 */
export function isTypingTarget(target) {
  if (!target || !target.tagName) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable === true;
}
