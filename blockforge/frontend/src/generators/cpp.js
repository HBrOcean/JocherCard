// BlockForge C++ 生成器 — 项目 IR → [{path, content}]
// 纯函数,可在 Node 中单测。一个类 → ClassName.h + ClassName.cpp;主程序 → main.cpp。

import { projectToIr } from '../ir.js';

const TYPE_MAP = {
  int: 'int',
  long: 'long long',
  float: 'float',
  double: 'double',
  bool: 'bool',
  string: 'std::string',
};

// C++ 关键字：标识符命中时追加 '_' 避让，避免生成无法编译的代码。
const CPP_KEYWORDS = new Set([
  'alignas', 'alignof', 'and', 'and_eq', 'asm', 'auto', 'bitand', 'bitor', 'bool', 'break',
  'case', 'catch', 'char', 'char8_t', 'char16_t', 'char32_t', 'class', 'compl', 'const',
  'consteval', 'constexpr', 'constinit', 'const_cast', 'continue', 'co_await', 'co_return',
  'co_yield', 'decltype', 'default', 'delete', 'do', 'double', 'dynamic_cast', 'else', 'enum',
  'explicit', 'export', 'extern', 'false', 'float', 'for', 'friend', 'goto', 'if', 'inline',
  'int', 'long', 'mutable', 'namespace', 'new', 'noexcept', 'not', 'not_eq', 'nullptr',
  'operator', 'or', 'or_eq', 'private', 'protected', 'public', 'register', 'reinterpret_cast',
  'return', 'short', 'signed', 'sizeof', 'static', 'static_assert', 'static_cast', 'struct',
  'switch', 'template', 'this', 'thread_local', 'throw', 'true', 'try', 'typedef', 'typeid',
  'typename', 'union', 'unsigned', 'using', 'virtual', 'void', 'volatile', 'wchar_t', 'while',
  'xor', 'xor_eq',
]);

function mapType(t) {
  return TYPE_MAP[t] || t || 'int';
}

function mapRet(t) {
  return t === 'void' ? 'void' : mapType(t);
}

// ---------- 表达式 ----------

function expr(e) {
  switch (e.kind) {
    case 'num':
      return String(e.v);
    case 'str': {
      const esc = String(e.v)
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\n/g, '\\n')
        .replace(/\r/g, '\\r')
        .replace(/\t/g, '\\t');
      return `"${esc}"`;
    }
    case 'bool':
      return e.v ? 'true' : 'false';
    case 'var':
      return ident(e.name);
    case 'bin':
      return `(${expr(e.a)} ${e.op} ${expr(e.b)})`;
    case 'not':
      return `(!${expr(e.a)})`;
    case 'call':
      return `${e.callee}(${e.args || ''})`;
    case 'member':
      return `${e.obj === 'this' ? 'this->' : e.obj + '.'}${ident(e.name)}`;
    default:
      return '0';
  }
}

function ident(name) {
  const s = String(name).trim();
  let id = /^[A-Za-z_]\w*$/.test(s) ? s : sanitizeIdent(s);
  if (CPP_KEYWORDS.has(id)) id += '_'; // 关键字避让：int → int_
  return id;
}

function sanitizeIdent(s) {
  let out = String(s).replace(/[^\w]/g, '_');
  if (!out || /^[0-9]/.test(out)) out = '_' + out;
  return out;
}

function className(name) {
  return ident(name).replace(/^./, (c) => c.toUpperCase());
}

// ---------- 语句 ----------

function stmts(list, indent) {
  const pad = '    '.repeat(indent);
  const out = [];
  for (const s of list) {
    switch (s.kind) {
      case 'declare':
        out.push(`${pad}${mapType(s.type)} ${ident(s.name)}${s.init ? ' = ' + expr(s.init) : ''};`);
        break;
      case 'assign':
        out.push(`${pad}${ident(s.name)} ${s.op} ${expr(s.expr)};`);
        break;
      case 'print':
        out.push(`${pad}std::cout << ${expr(s.expr)}${s.newline ? ' << std::endl' : ''};`);
        break;
      case 'if':
        out.push(`${pad}if (${expr(s.cond)}) {`);
        out.push(...stmts(s.then, indent + 1));
        if (s.else && s.else.length) {
          out.push(`${pad}} else {`);
          out.push(...stmts(s.else, indent + 1));
        }
        out.push(`${pad}}`);
        break;
      case 'while':
        out.push(`${pad}while (${expr(s.cond)}) {`);
        out.push(...stmts(s.body, indent + 1));
        out.push(`${pad}}`);
        break;
      case 'for':
        out.push(`${pad}for (int ${ident(s.variable)} = 0; ${ident(s.variable)} < ${expr(s.count)}; ++${ident(s.variable)}) {`);
        out.push(...stmts(s.body, indent + 1));
        out.push(`${pad}}`);
        break;
      case 'break':
        out.push(`${pad}break;`);
        break;
      case 'continue':
        out.push(`${pad}continue;`);
        break;
      case 'callStmt':
        out.push(`${pad}${s.callee}(${s.args || ''});`);
        break;
      case 'return':
        out.push(`${pad}return${s.expr ? ' ' + expr(s.expr) : ''};`);
        break;
      case 'comment':
        out.push(`${pad}// ${String(s.text).replace(/\n/g, ' ')}`);
        break;
      case 'raw':
        out.push(`${pad}${s.code}`);
        break;
      default:
        break;
    }
  }
  return out;
}

function methodSignature(m) {
  const ret = mapRet(m.ret);
  const name = ident(m.name);
  const params = (m.params || '').trim();
  return `${ret} ${name}(${params})`;
}

// ---------- 文件生成 ----------

export function generateCpp(project) {
  const ir = projectToIr(project);
  const out = [];
  const classNames = ir.files.filter((f) => f.kind === 'class').map((f) => className(f.name));

  for (const f of ir.files) {
    if (f.kind !== 'class') continue;
    const cls = className(f.name);

    // ---- ClassName.h ----
    const h = [];
    h.push(`#pragma once`);
    h.push('');
    h.push(`// 由 BlockForge 积木代码工坊生成`);
    h.push(`#include <string>`);
    h.push('');
    h.push(`class ${cls} {`);
    h.push(`public:`);
    for (const fd of f.fields) {
      h.push(`    ${mapType(fd.type)} ${ident(fd.name)};`);
    }
    if (f.fields.length) h.push('');
    for (const m of f.methods) {
      h.push(`    ${methodSignature(m)};`);
    }
    h.push(`};`);
    out.push({ path: `${cls}.h`, content: h.join('\n') + '\n' });

    // ---- ClassName.cpp ----
    const cpp = [];
    cpp.push(`#include "${cls}.h"`);
    cpp.push('');
    cpp.push(`#include <iostream>`);
    cpp.push('');
    for (const m of f.methods) {
      cpp.push(`${mapRet(m.ret)} ${cls}::${ident(m.name)}(${(m.params || '').trim()}) {`);
      cpp.push(...stmts(m.body, 1));
      cpp.push(`}`);
      cpp.push('');
    }
    if (!f.methods.length) {
      // 移除尾部空行
      cpp.pop();
    }
    out.push({ path: `${cls}.cpp`, content: cpp.join('\n') + '\n' });
  }

  // ---- main.cpp ----
  const mainFiles = ir.files.filter((f) => f.kind === 'main');
  if (mainFiles.length) {
    const m = [];
    m.push(`#include <iostream>`);
    for (const c of classNames) m.push(`#include "${c}.h"`);
    m.push('');
    for (const mf of mainFiles) {
      m.push(`int main() {`);
      m.push(...stmts(mf.body, 1));
      m.push(`    return 0;`);
      m.push(`}`);
      out.push({ path: 'main.cpp', content: m.join('\n') + '\n' });
      break; // 多个主程序文件时只取第一个
    }
  }

  return out;
}

// ---------- 语言注册表 ----------

export const generators = {
  cpp: {
    id: 'cpp',
    label: 'C++',
    extensions: ['.h', '.cpp'],
    statusLabel: '目标语言：C++ (.h/.cpp)',
    exportDir: 'export/cpp',
    generate: generateCpp,
  },
  // 后续可注册: cs / java / ino
};

export function getGenerator(id) {
  return generators[id] || generators.cpp;
}
