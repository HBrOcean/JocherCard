// JocherCard C# 生成器 — 项目 IR → [{path, content}]
// 纯函数,可在 Node 中单测。一个类 → <Name>.cs;主程序 → Program.cs。

import { projectToIr } from '../ir.js';

const TYPE_MAP = {
  int: 'int',
  long: 'long',
  float: 'float',
  double: 'double',
  bool: 'bool',
  string: 'string',
};

// C# 关键字：标识符命中时追加 '_' 避让，避免生成无法编译的代码。
const CSHARP_KEYWORDS = new Set([
  'abstract', 'as', 'base', 'bool', 'break', 'byte', 'case', 'catch', 'char', 'checked', 'class',
  'const', 'continue', 'decimal', 'default', 'delegate', 'do', 'double', 'else', 'enum', 'event',
  'explicit', 'extern', 'false', 'finally', 'fixed', 'float', 'for', 'foreach', 'goto', 'if',
  'implicit', 'in', 'int', 'interface', 'internal', 'is', 'lock', 'long', 'namespace', 'new',
  'null', 'object', 'operator', 'out', 'override', 'params', 'private', 'protected', 'public',
  'readonly', 'ref', 'return', 'sbyte', 'sealed', 'short', 'sizeof', 'stackalloc', 'static',
  'string', 'struct', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'uint', 'ulong',
  'unchecked', 'unsafe', 'ushort', 'using', 'virtual', 'void', 'volatile', 'while', 'yield',
]);

function mapType(t) {
  if (!t) return 'int';
  return TYPE_MAP[t] || ident(t);
}

function mapRet(t) {
  return t === 'void' ? 'void' : mapType(t);
}

function escapeStr(v) {
  return String(v)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
}

function ident(name) {
  const s = String(name).trim();
  let id = /^[A-Za-z_]\w*$/.test(s) ? s : sanitizeIdent(s);
  if (CSHARP_KEYWORDS.has(id)) id += '_'; // 关键字避让：class → class_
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

// 声明未给初值时补类型零值，保证局部变量可读且通过编译。
function defaultInit(t) {
  switch (t) {
    case 'int': return ' = 0';
    case 'long': return ' = 0L';
    case 'float': return ' = 0.0f';
    case 'double': return ' = 0.0';
    case 'bool': return ' = false';
    case 'string': return ' = ""';
    default: return ' = null';
  }
}

// ---------- 表达式 ----------

function expr(e) {
  switch (e.kind) {
    case 'num':
      return String(e.v);
    case 'str':
      return `"${escapeStr(e.v)}"`;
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
      return `${e.obj === 'this' ? 'this' : ident(e.obj)}.${ident(e.name)}`;
    default:
      return '0';
  }
}

// ---------- 语句 ----------

function stmts(list, indent) {
  const pad = '    '.repeat(indent);
  const out = [];
  for (const s of list) {
    switch (s.kind) {
      case 'declare':
        out.push(`${pad}${mapType(s.type)} ${ident(s.name)}${s.init ? ' = ' + expr(s.init) : defaultInit(s.type)};`);
        break;
      case 'assign':
        out.push(`${pad}${ident(s.name)} ${s.op} ${expr(s.expr)};`);
        break;
      case 'print':
        out.push(`${pad}Console.${s.newline ? 'WriteLine' : 'Write'}(${expr(s.expr)});`);
        break;
      case 'if':
        out.push(`${pad}if (${expr(s.cond)})`);
        out.push(`${pad}{`);
        out.push(...stmts(s.then, indent + 1));
        if (s.else && s.else.length) {
          out.push(`${pad}}`);
          out.push(`${pad}else`);
          out.push(`${pad}{`);
          out.push(...stmts(s.else, indent + 1));
        }
        out.push(`${pad}}`);
        break;
      case 'while':
        out.push(`${pad}while (${expr(s.cond)})`);
        out.push(`${pad}{`);
        out.push(...stmts(s.body, indent + 1));
        out.push(`${pad}}`);
        break;
      case 'for':
        out.push(`${pad}for (int ${ident(s.variable)} = 0; ${ident(s.variable)} < ${expr(s.count)}; ${ident(s.variable)}++)`);
        out.push(`${pad}{`);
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

// ---------- 文件生成 ----------

export function generateCSharp(project) {
  const ir = projectToIr(project);
  const out = [];

  for (const f of ir.files) {
    if (f.kind !== 'class') continue;
    const cls = className(f.name);
    const lines = [];
    lines.push(`using System;`);
    lines.push('');
    lines.push(`// 由 JocherCard 积木代码工坊生成`);
    lines.push(`public class ${cls}`);
    lines.push(`{`);
    for (const fd of f.fields) {
      lines.push(`    public ${mapType(fd.type)} ${ident(fd.name)}${defaultInit(fd.type)};`);
    }
    if (f.fields.length) lines.push('');
    f.methods.forEach((m, i) => {
      lines.push(`    public ${mapRet(m.ret)} ${ident(m.name)}(${(m.params || '').trim()})`);
      lines.push(`    {`);
      lines.push(...stmts(m.body, 2));
      lines.push(`    }`);
      if (i < f.methods.length - 1) lines.push('');
    });
    lines.push(`}`);
    out.push({ path: `${cls}.cs`, content: lines.join('\n') + '\n' });
  }

  // ---- Program.cs ----
  const mainFile = ir.files.find((f) => f.kind === 'main');
  if (mainFile) {
    const lines = [];
    lines.push(`using System;`);
    lines.push('');
    lines.push(`// 由 JocherCard 积木代码工坊生成`);
    lines.push(`class Program`);
    lines.push(`{`);
    lines.push(`    static void Main()`);
    lines.push(`    {`);
    lines.push(...stmts(mainFile.body, 2));
    lines.push(`    }`);
    lines.push(`}`);
    out.push({ path: 'Program.cs', content: lines.join('\n') + '\n' });
  }

  return out;
}
