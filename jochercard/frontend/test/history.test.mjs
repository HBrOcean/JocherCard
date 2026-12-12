// 撤销/重做快捷键映射单元测试 — node --test

import test from 'node:test';
import assert from 'node:assert/strict';
import { historyActionForKey, isTypingTarget } from '../src/history.js';

test('Ctrl+Z 映射为撤销', () => {
  assert.equal(historyActionForKey({ key: 'z', ctrlKey: true }), 'undo');
  assert.equal(historyActionForKey({ key: 'Z', ctrlKey: true }), 'undo');
});

test('Ctrl+Shift+Z 与 Ctrl+Y 映射为重做', () => {
  assert.equal(historyActionForKey({ key: 'z', ctrlKey: true, shiftKey: true }), 'redo');
  assert.equal(historyActionForKey({ key: 'y', ctrlKey: true }), 'redo');
});

test('macOS Cmd 组合键同样生效', () => {
  assert.equal(historyActionForKey({ key: 'z', metaKey: true }), 'undo');
  assert.equal(historyActionForKey({ key: 'z', metaKey: true, shiftKey: true }), 'redo');
  assert.equal(historyActionForKey({ key: 'y', metaKey: true }), 'redo');
});

test('无修饰键、Alt 组合或其他按键不处理', () => {
  assert.equal(historyActionForKey({ key: 'z' }), null);
  assert.equal(historyActionForKey({ key: 'z', ctrlKey: true, altKey: true }), null);
  assert.equal(historyActionForKey({ key: 's', ctrlKey: true }), null);
  assert.equal(historyActionForKey({ key: '', ctrlKey: true }), null);
  assert.equal(historyActionForKey(null), null);
});

test('输入类元素识别为文本输入目标', () => {
  assert.equal(isTypingTarget({ tagName: 'INPUT' }), true);
  assert.equal(isTypingTarget({ tagName: 'textarea' }), true);
  assert.equal(isTypingTarget({ tagName: 'SELECT' }), true);
  assert.equal(isTypingTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isTypingTarget({ tagName: 'DIV' }), false);
  assert.equal(isTypingTarget(null), false);
});
