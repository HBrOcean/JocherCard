// JocherCard IR — 把 Blockly 工作区 JSON 反序列化为语言中立的中间表示 (IR)。
// 纯 JSON → 纯 JSON,不依赖 Blockly 运行时,可在 Node 中直接单测。
//
// 项目 IR 形如:
// {
//   files: [
//     { kind:'class', name:'Dog', fileName:'Dog.bfclass.json',
//       fields:[{type,name}],
//       methods:[{ret,name,params,body:[StmtIR]}] },
//     { kind:'main', fileName:'main.bfmain.json', body:[StmtIR] }
//   ]
// }
//
// StmtIR:
//   {kind:'declare', type, name, init:ExprIR|null}
//   {kind:'assign',  name, op, expr:ExprIR}
//   {kind:'print',   expr:ExprIR, newline:bool}
//   {kind:'if',      cond:ExprIR, then:[StmtIR], else:[StmtIR]|null}
//   {kind:'while',   cond:ExprIR, body:[StmtIR]}
//   {kind:'for',     variable, count:ExprIR, body:[StmtIR]}
//   {kind:'break'} | {kind:'continue'}
//   {kind:'callStmt', callee, args}
//   {kind:'return',  expr:ExprIR|null}
//   {kind:'comment', text}
//   {kind:'raw',     code}
//
// ExprIR:
//   {kind:'num', v} {kind:'str', v} {kind:'bool', v} {kind:'var', name}
//   {kind:'bin', op, a, b} {kind:'not', a}
//   {kind:'call', callee, args} {kind:'member', obj, name}

const NUM0 = { kind: 'num', v: 0 };

/** 容错:非数组一律视为空数组 */
function asArray(v) {
  return Array.isArray(v) ? v : [];
}

/** 容错:非对象一律视为空对象 */
function asObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}

export function projectToIr(project) {
  const files = asArray(asObject(project).files).map((f) => fileToIr(f));
  return { files };
}

function fileToIr(f) {
  const src = asObject(f);
  const blocksJson = asObject(src.workspaceJson).blocks;
  const ws = asArray(asObject(blocksJson).blocks);
  if (src.kind === 'class') {
    const classBlock = ws.find((b) => b && b.type === 'bf_class');
    const fields = classBlock ? chain(inputBlock(classBlock, 'FIELDS'))
      .filter((b) => b && b.type === 'bf_field')
      .map((b) => ({ type: fieldStr(b, 'TYPE', 'int'), name: fieldStr(b, 'NAME', 'value') }))
      : [];
    const methods = classBlock ? chain(inputBlock(classBlock, 'METHODS'))
      .filter((b) => b && b.type === 'bf_method')
      .map((b) => ({
        ret: fieldStr(b, 'RET', 'void'),
        name: fieldStr(b, 'NAME', 'run'),
        params: fieldStr(b, 'PARAMS', ''),
        body: chain(inputBlock(b, 'BODY')).map(stmtIr).filter(Boolean),
      }))
      : [];
    return {
      kind: 'class',
      name: src.name || (classBlock ? fieldStr(classBlock, 'NAME', '') : '') || 'Class',
      fileName: src.fileName,
      fields,
      methods,
    };
  }
  // main
  const mainBlock = ws.find((b) => b && b.type === 'bf_main');
  return {
    kind: 'main',
    fileName: src.fileName,
    body: mainBlock ? chain(inputBlock(mainBlock, 'BODY')).map(stmtIr).filter(Boolean) : [],
  };
}

// ---------- Blockly JSON 遍历辅助 ----------

function inputBlock(blockJson, name) {
  const inp = blockJson.inputs && blockJson.inputs[name];
  return (inp && inp.block) || null;
}

/** 沿 next 链收集语句块 */
function chain(first) {
  const out = [];
  let b = first;
  while (b) {
    out.push(b);
    b = (b.next && b.next.block) || null;
  }
  return out;
}

function fieldStr(blockJson, key, dflt) {
  const v = blockJson.fields && blockJson.fields[key];
  return v === undefined || v === null || v === '' ? dflt : String(v);
}

// ---------- 语句 → IR ----------

function stmtIr(b) {
  switch (b.type) {
    case 'bf_declare':
      return {
        kind: 'declare',
        type: fieldStr(b, 'TYPE', 'int'),
        name: fieldStr(b, 'NAME', 'x'),
        init: inputBlock(b, 'VALUE') || inputShadow(b, 'VALUE')
          ? exprIr(inputBlock(b, 'VALUE') || inputShadow(b, 'VALUE'))
          : null,
      };
    case 'bf_set':
      return {
        kind: 'assign',
        name: fieldStr(b, 'NAME', 'x'),
        op: fieldStr(b, 'OP', '='),
        expr: exprIr(inputBlock(b, 'VALUE') || inputShadow(b, 'VALUE')) || NUM0,
      };
    case 'bf_print':
      return {
        kind: 'print',
        expr: exprIr(inputBlock(b, 'VALUE') || inputShadow(b, 'VALUE')) || { kind: 'str', v: '' },
        newline: b.fields ? b.fields.NEWLINE !== false : true,
      };
    case 'bf_if':
      return {
        kind: 'if',
        cond: exprIr(inputBlock(b, 'COND') || inputShadow(b, 'COND')) || NUM0,
        then: chain(inputBlock(b, 'DO')).map(stmtIr).filter(Boolean),
        else: null,
      };
    case 'bf_if_else':
      return {
        kind: 'if',
        cond: exprIr(inputBlock(b, 'COND') || inputShadow(b, 'COND')) || NUM0,
        then: chain(inputBlock(b, 'DO0')).map(stmtIr).filter(Boolean),
        else: chain(inputBlock(b, 'ELSE')).map(stmtIr).filter(Boolean),
      };
    case 'bf_while':
      return {
        kind: 'while',
        cond: exprIr(inputBlock(b, 'COND') || inputShadow(b, 'COND')) || NUM0,
        body: chain(inputBlock(b, 'DO')).map(stmtIr).filter(Boolean),
      };
    case 'bf_for':
      return {
        kind: 'for',
        variable: fieldStr(b, 'VAR', 'i'),
        count: exprIr(inputBlock(b, 'COUNT') || inputShadow(b, 'COUNT')) || NUM0,
        body: chain(inputBlock(b, 'DO')).map(stmtIr).filter(Boolean),
      };
    case 'bf_break':
      return { kind: 'break' };
    case 'bf_continue':
      return { kind: 'continue' };
    case 'bf_call_stmt':
      return { kind: 'callStmt', callee: fieldStr(b, 'CALLEE', ''), args: fieldStr(b, 'ARGS', '') };
    case 'bf_return': {
      const inner = inputBlock(b, 'VALUE');
      const shadow = inputShadow(b, 'VALUE');
      return { kind: 'return', expr: inner || shadow ? exprIr(inner || shadow) : null };
    }
    case 'bf_comment':
      return { kind: 'comment', text: (b.fields && b.fields.TEXT) || '' };
    case 'bf_raw':
      return { kind: 'raw', code: (b.fields && b.fields.CODE) || '' };
    default:
      return null; // 未知块类型忽略
  }
}

function inputShadow(blockJson, name) {
  const inp = blockJson.inputs && blockJson.inputs[name];
  return (inp && inp.shadow) || null;
}

// ---------- 表达式 → IR ----------

function exprIr(b) {
  if (!b) return null;
  switch (b.type) {
    case 'bf_num': {
      const v = b.fields && b.fields.NUM;
      return { kind: 'num', v: typeof v === 'number' ? v : parseFloat(v) || 0 };
    }
    case 'bf_str':
      return { kind: 'str', v: (b.fields && b.fields.TEXT) || '' };
    case 'bf_bool':
      return { kind: 'bool', v: (b.fields && b.fields.VAL) !== 'FALSE' };
    case 'bf_var':
      return { kind: 'var', name: (b.fields && b.fields.NAME) || 'x' };
    case 'bf_arith':
      return {
        kind: 'bin',
        op: fieldStr(b, 'OP', '+'),
        a: exprIr(inputBlock(b, 'A') || inputShadow(b, 'A')) || NUM0,
        b: exprIr(inputBlock(b, 'B') || inputShadow(b, 'B')) || NUM0,
      };
    case 'bf_compare':
      return {
        kind: 'bin',
        op: fieldStr(b, 'OP', '=='),
        a: exprIr(inputBlock(b, 'A') || inputShadow(b, 'A')) || NUM0,
        b: exprIr(inputBlock(b, 'B') || inputShadow(b, 'B')) || NUM0,
      };
    case 'bf_logic':
      return {
        kind: 'bin',
        op: fieldStr(b, 'OP', '&&'),
        a: exprIr(inputBlock(b, 'A') || inputShadow(b, 'A')) || NUM0,
        b: exprIr(inputBlock(b, 'B') || inputShadow(b, 'B')) || NUM0,
      };
    case 'bf_not':
      return { kind: 'not', a: exprIr(inputBlock(b, 'A') || inputShadow(b, 'A')) || NUM0 };
    case 'bf_call':
      return { kind: 'call', callee: fieldStr(b, 'CALLEE', 'func'), args: fieldStr(b, 'ARGS', '') };
    case 'bf_member':
      return {
        kind: 'member',
        obj: fieldStr(b, 'OBJ', 'this'),
        name: (b.fields && b.fields.NAME) || 'value',
      };
    default:
      return null;
  }
}
