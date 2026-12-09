// BlockForge JavaScript 生成器 — 项目 IR → [{path, content}]
// 纯函数,可在 Node 中单测。一个类 → <Name>.js;主程序 → main.js(顶层语句)。

import { projectToIr } from '../ir.js';

// JavaScript 关键字/保留字：标识符命中时追加 '_' 避让。
const JS_KEYWORDS = new Set([
  'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default',
  'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if',
  'implements', 'import', 'in', 'instanceof', 'interface', 'let', 'new', 'null', 'package',
  'private', 'protected', 'public', 'return', 'static', 'super', 'switch', 'this', 'throw', 'true',
  'try', 'typeof', 'var', 'void', 'while', 'with', 'yield',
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
  if (JS_KEYWORDS.has(id)) id += '_'; // 关键字避让：let → let_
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
      return 'false';
    case 'string':
      return '""';
    default:
      return 'null';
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
    .filter(Boolean);
}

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
  if (ctx && ctx.fields.has(id) && !ctx.locals.has(id)) return `this.${id}`;
  return id;
}

function expr(e, ctx) {
  switch (e.kind) {
    case 'num':
      return String(e.v);
    case 'str':
      return `"${escapeStr(e.v)}"`;
    case 'bool':
      return e.v ? 'true' : 'false';
    case 'var':
      return varRef(e.name, ctx);
    case 'bin':
      return `(${expr(e.a, ctx)} ${e.op} ${expr(e.b, ctx)})`;
    case 'not':
      return `(!${expr(e.a, ctx)})`;
    case 'call':
      return `${e.callee}(${e.args || ''})`;
    case 'member': {
      const obj = e.obj === 'this' ? 'this' : ident(e.obj);
      return `${obj}.${ident(e.name)}`;
    }
    default:
      return '0';
  }
}

// ---------- 语句 ----------

function stmts(list, indent, ctx) {
  const pad = '    '.repeat(indent);
  const out = [];
  for (const s of list) {
    switch (s.kind) {
      case 'declare':
        out.push(`${pad}let ${ident(s.name)}${s.init ? ' = ' + expr(s.init, ctx) : ''};`);
        break;
      case 'assign':
        out.push(`${pad}${varRef(s.name, ctx)} ${s.op} ${expr(s.expr, ctx)};`);
        break;
      case 'print':
        out.push(s.newline ? `${pad}console.log(${expr(s.expr, ctx)});` : `${pad}process.stdout.write(String(${expr(s.expr, ctx)}));`);
        break;
      case 'if':
        out.push(`${pad}if (${expr(s.cond, ctx)}) {`);
        out.push(...stmts(s.then, indent + 1, ctx));
        if (s.else && s.else.length) {
          out.push(`${pad}} else {`);
          out.push(...stmts(s.else, indent + 1, ctx));
        }
        out.push(`${pad}}`);
        break;
      case 'while':
        out.push(`${pad}while (${expr(s.cond, ctx)}) {`);
        out.push(...stmts(s.body, indent + 1, ctx));
        out.push(`${pad}}`);
        break;
      case 'for':
        out.push(`${pad}for (let ${ident(s.variable)} = 0; ${ident(s.variable)} < ${expr(s.count, ctx)}; ${ident(s.variable)}++) {`);
        out.push(...stmts(s.body, indent + 1, ctx));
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
        out.push(`${pad}return${s.expr ? ' ' + expr(s.expr, ctx) : ''};`);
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

export function generateJavaScript(project) {
  const ir = projectToIr(project);
  const out = [];

  for (const f of ir.files) {
    if (f.kind !== 'class') continue;
    const cls = className(f.name);
    const fields = new Set(f.fields.map((fd) => ident(fd.name)));
    const lines = [];
    lines.push(`// 由 BlockForge 积木代码工坊生成`);
    lines.push(`class ${cls} {`);
    if (f.fields.length) {
      lines.push(`    constructor() {`);
      for (const fd of f.fields) {
        lines.push(`        this.${ident(fd.name)} = ${defaultValue(fd.type)};`);
      }
      lines.push(`    }`);
    }
    for (const m of f.methods) {
      const names = paramNames(m.params);
      const locals = collectLocals(m.body, new Set(names));
      const ctx = { fields, locals };
      if (f.fields.length) lines.push('');
      lines.push(`    ${ident(m.name)}(${names.join(', ')}) {`);
      lines.push(...stmts(m.body, 2, ctx));
      lines.push(`    }`);
    }
    lines.push(`}`);
    out.push({ path: `${cls}.js`, content: lines.join('\n') + '\n' });
  }

  // ---- main.js ----
  const mainFile = ir.files.find((f) => f.kind === 'main');
  if (mainFile) {
    const lines = [];
    lines.push(`// 由 BlockForge 积木代码工坊生成`);
    lines.push(...stmts(mainFile.body, 0, null));
    out.push({ path: 'main.js', content: lines.join('\n') + '\n' });
  }

  return out;
}
