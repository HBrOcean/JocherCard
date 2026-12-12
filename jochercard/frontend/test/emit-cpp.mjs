// 从样例工程生成 C++ 源码，供 CI 做语法检查（g++ -fsyntax-only）。
// 用法: node test/emit-cpp.mjs [输出目录]   （默认 ./build/generated）
//
// 样例文件形如 { forge:1, kind:'main', workspace:{ blocks:{ blocks:[...] } } }，
// 这里按 frontend/src/editor.js 导出时的结构转换为 generateCpp 需要的
// { files:[{ kind, name, fileName, workspaceJson }] }。

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateCpp } from '../src/generators/cpp.js';
import { FORGE_VERSION } from '../src/config.js';

const frontendRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const samplesDir = resolve(frontendRoot, '..', 'samples', 'baseline');
const outDir = resolve(process.argv[2] || './build/generated');

function loadProject(samplePath) {
  const doc = JSON.parse(readFileSync(samplePath, 'utf8'));
  if (!doc || doc.forge !== FORGE_VERSION || !doc.workspace) {
    throw new Error(`样例格式不正确（缺少 forge:${FORGE_VERSION} / workspace）: ${samplePath}`);
  }
  return {
    files: [
      {
        kind: doc.kind || 'main',
        name: doc.name || '',
        fileName: basename(samplePath),
        workspaceJson: doc.workspace,
      },
    ],
  };
}

function emit(samplePath, targetDir) {
  if (!existsSync(samplePath)) {
    throw new Error(`样例文件不存在: ${samplePath}`);
  }
  const files = generateCpp(loadProject(samplePath));
  if (!files.length) {
    throw new Error(`没有生成任何文件: ${samplePath}`);
  }
  mkdirSync(targetDir, { recursive: true });
  for (const f of files) {
    const dest = join(targetDir, f.path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, f.content, 'utf8');
    console.log(`${samplePath} -> ${dest}`);
  }
}

// 优先用 codegen 目录下的多文件工程（main + class），能覆盖跨文件 include 与类生成；
// 该目录不存在时退回单文件样例。
const codegenDir = join(samplesDir, 'codegen');

function loadProjectDir(dir) {
  const names = readdirSync(dir).filter((n) => n.endsWith('.json')).sort();
  if (!names.length) throw new Error(`目录下没有 .json 样例: ${dir}`);
  return {
    files: names.map((n) => {
      const doc = JSON.parse(readFileSync(join(dir, n), 'utf8'));
      if (!doc || doc.forge !== FORGE_VERSION || !doc.workspace) {
        throw new Error(`样例格式不正确（缺少 forge:${FORGE_VERSION} / workspace）: ${n}`);
      }
      return {
        kind: doc.kind || 'main',
        name: doc.name || '',
        fileName: n,
        workspaceJson: doc.workspace,
      };
    }),
  };
}

if (existsSync(codegenDir)) {
  const outFiles = generateCpp(loadProjectDir(codegenDir));
  if (!outFiles.length) throw new Error('没有生成任何文件: codegen');
  mkdirSync(outDir, { recursive: true });
  for (const f of outFiles) {
    const dest = join(outDir, f.path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, f.content, 'utf8');
    console.log(`codegen -> ${dest}`);
  }
} else {
  emit(join(samplesDir, 'main.bfmain.json'), outDir);
}
