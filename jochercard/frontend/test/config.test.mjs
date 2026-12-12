// 全局常量与版本联动测试 — node --test

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  APP_VERSION, FORGE_VERSION, CLASS_FILE_SUFFIX, MAIN_FILE_SUFFIX,
  FORGE_FILE_RE, createDefaultProject,
} from '../src/config.js';

const frontendRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(frontendRoot, '..', '..');

test('APP_VERSION 与 package.json 版本一致', () => {
  const pkg = JSON.parse(readFileSync(resolve(frontendRoot, 'package.json'), 'utf8'));
  assert.equal(APP_VERSION, pkg.version);
});

test('CHANGELOG 包含当前版本的发布记录', () => {
  const log = readFileSync(resolve(repoRoot, 'CHANGELOG.md'), 'utf8');
  const escaped = APP_VERSION.replace(/\./g, '\\.');
  assert.match(log, new RegExp(`^## \\[${escaped}\\]`, 'm'));
});

test('积木文件后缀与匹配正则一致', () => {
  assert.equal(`Dog${CLASS_FILE_SUFFIX}`.replace(FORGE_FILE_RE, ''), 'Dog');
  assert.equal(`main${MAIN_FILE_SUFFIX}`.replace(FORGE_FILE_RE, ''), 'main');
  assert.equal('notes.txt'.replace(FORGE_FILE_RE, ''), 'notes.txt');
});

test('默认项目为 C++ 统一积木, 且每次返回新对象', () => {
  const a = createDefaultProject();
  assert.deepEqual(a, { forge: FORGE_VERSION, targetLanguage: 'cpp', blockMode: 'unified' });
  assert.notEqual(a, createDefaultProject());
});
