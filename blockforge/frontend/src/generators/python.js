// BlockForge Python 生成器 — 项目 IR → [{path, content}]
// 纯函数,可在 Node 中单测。一个类 → <Name>.py;主程序 → main.py(顶层语句,不包函数)。

import { projectToIr } from '../ir.js';

// Python 关键字：标识符命中时追加 '_' 避让。
const PYTHON_KEYWORDS = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue',
  'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in',
  'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with',
  'yield', 'match', 'case',
]);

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
  if (PYTHON_KEYWORDS.has(id)) id += '_'; // 关键字避让：def → def_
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

function defaultValue(t) {
  switch (t) {
    case 'int':
    case 'long':
      return '0';
    case 'float':
    case 'double':
      return '0.0';
    case 'bool':
      return 'False';
    case 'string':
      return '""';
    default:
      return 'None';
  }
}

// 解析 "double w, double h" 这类带类型的参数串，只保留参数名。
function paramNames(params) {
  return String(params || '')
    .split(',')
    .map((p) => {
      let token = p.trim();
      if (!token) return '';
      const eq = token.indexOf('=');
      if (eq >= 0) token = token.slice(0, eq).trim();
      const m = token.match(/([A-Za-z_]\w*)\s*$/);
      return ident(m ? m[1] : token);
    })
    .filter((n) => n && n !== 'self');
}

// 收集方法体内声明的局部变量，用于区分字段引用与本地区变量。
function collectLocals(list, out) {
  for (const s of list || []) {
    if (!s) continue;
    switch (s.kind) {
      case 'declare':
        out.add(ident(s.name));
        break;
      case 'for':
        out.add(ident(s.variable));
        collectLocals(s.body, out);
        break;
      case 'if':
        collectLocals(s.then, out);
        collectLocals(s.else, out);
        break;
      case 'while':
        collectLocals(s.body, out);
        break;
      default:
        break;
    }
  }
  return out;
}

// ---------- 表达式 ----------

function varRef(name, ctx) {
  const id = ident(name);
  if (ctx && ctx.fields.has(id) && !ctx.locals.has(id)) return `self.${id}`;
  return id;
}

function expr(e, ctx) {
  switch (e.kind) {
    case 'num':
      return String(e.v);
    case 'str':
      return `"${escapeStr(e.v)}"`;
    case 'bool':
      return e.v ? 'True' : 'False';
    case 'var':
      return varRef(e.name, ctx);
    case 'bin': {
      let op = e.op;
      if (op === '&&') op = 'and';
      else if (op === '||') op = 'or';
      return `(${expr(e.a, ctx)} ${op} ${expr(e.b, ctx)})`;
    }
    case 'not':
      return `not ${expr(e.a, ctx)}`;
    case 'call':
      return `${e.callee}(${e.args || ''})`;
    case 'member': {
      const obj = e.obj === 'this' ? 'self' : ident(e.obj);
      return `${obj}.${ident(e.name)}`;
    }
    default:
      return '0';
  }
}

// ---------- 语句 ----------

function stmts(list, indent, ctx) {
  const pad = '    '.repeat(indent);
  const childPad = '    '.repeat(indent + 1);
  const out = [];
  for (const s of list) {
    switch (s.kind) {
      case 'declare':
        out.push(`${pad}${ident(s.name)} = ${s.init ? expr(s.init, ctx) : defaultValue(s.type)}`);
        break;
      case 'assign':
        out.push(`${pad}${varRef(s.name, ctx)} ${s.op} ${expr(s.expr, ctx)}`);
        break;
      case 'print':
        out.push(s.newline ? `${pad}print(${expr(s.expr, ctx)})` : `${pad}print(${expr(s.expr, ctx)}, end='')`);
        break;
      case 'if': {
        out.push(`${pad}if ${expr(s.cond, ctx)}:`);
        const thenLines = stmts(s.then, indent + 1, ctx);
        out.push(...(thenLines.length ? thenLines : [`${childPad}pass`]));
        if (s.else && s.else.length) {
          out.push(`${pad}else:`);
          const elseLines = stmts(s.else, indent + 1, ctx);
          out.push(...(elseLines.length ? elseLines : [`${childPad}pass`]));
        }
        break;
      }
      case 'while': {
        out.push(`${pad}while ${expr(s.cond, ctx)}:`);
        const bodyLines = stmts(s.body, indent + 1, ctx);
        out.push(...(bodyLines.length ? bodyLines : [`${childPad}pass`]));
        break;
      }
      case 'for': {
        out.push(`${pad}for ${ident(s.variable)} in range(${expr(s.count, ctx)}):`);
        const bodyLines = stmts(s.body, indent + 1, ctx);
        out.push(...(bodyLines.length ? bodyLines : [`${childPad}pass`]));
        break;
      }
      case 'break':
        out.push(`${pad}break`);
        break;
      case 'continue':
        out.push(`${pad}continue`);
        break;
      case 'callStmt':
        out.push(`${pad}${s.callee}(${s.args || ''})`);
        break;
      case 'return':
        out.push(`${pad}return${s.expr ? ' ' + expr(s.expr, ctx) : ''}`);
        break;
      case 'comment':
        out.push(`${pad}# ${String(s.text).replace(/\n/g, ' ')}`);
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

export function generatePython(project) {
  const ir = projectToIr(project);
  const out = [];

  for (const f of ir.files) {
    if (f.kind !== 'class') continue;
    const cls = className(f.name);
    const fields = new Set(f.fields.map((fd) => ident(fd.name)));
    const lines = [];
    lines.push(`# 由 BlockForge 积木代码工坊生成`);
    lines.push('');
    lines.push(`class ${cls}:`);
    if (f.fields.length) {
      lines.push(`    def __init__(self):`);
      for (const fd of f.fields) {
        lines.push(`        self.${ident(fd.name)} = ${defaultValue(fd.type)}`);
      }
    }
    for (const m of f.methods) {
      const names = paramNames(m.params);
      const locals = collectLocals(m.body, new Set(names));
      const ctx = { fields, locals };
      lines.push('');
      lines.push(`    def ${ident(m.name)}(self${names.length ? ', ' + names.join(', ') : ''}):`);
      const body = stmts(m.body, 2, ctx);
      lines.push(...(body.length ? body : ['        pass']));
    }
    if (!f.fields.length && !f.methods.length) lines.push('    pass');
    out.push({ path: `${cls}.py`, content: lines.join('\n') + '\n' });
  }

  // ---- main.py ----
  const mainFile = ir.files.find((f) => f.kind === 'main');
  if (mainFile) {
    const lines = [];
    lines.push(`# 由 BlockForge 积木代码工坊生成`);
    lines.push(...stmts(mainFile.body, 0, null));
    out.push({ path: 'main.py', content: lines.join('\n') + '\n' });
  }

  return out;
}
