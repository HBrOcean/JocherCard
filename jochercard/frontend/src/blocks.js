// JocherCard 统一积木块集 — 语言无关的积木定义 + 工具箱。
// 命名前缀 bf_ 与 ir.js 中解析逻辑一一对应。

import * as Blockly from 'blockly';

const HUE_CLASS = 260;  // 类与结构(紫)
const HUE_FLOW = 200;   // 控制流(蓝)
const HUE_VAR = 30;     // 变量(橙)
const HUE_IO = 150;     // 输入输出(绿)
const HUE_MATH = 55;    // 运算(黄)
const HUE_VALUE = 160;  // 值(青)

export function defineBlocks() {
  Blockly.defineBlocksWithJsonArray([
    // ============ 类与结构 ============
    {
      type: 'bf_class',
      message0: '类 %1',
      args0: [{ type: 'field_input', name: 'NAME', text: 'MyClass' }],
      message1: '字段 %1',
      args1: [{ type: 'input_statement', name: 'FIELDS' }],
      message2: '方法 %1',
      args2: [{ type: 'input_statement', name: 'METHODS' }],
      colour: HUE_CLASS,
      tooltip: '一个类会导出为 .h/.cpp(或对应语言的文件)',
      helpUrl: '',
    },
    {
      type: 'bf_field',
      message0: '字段 %1 %2',
      args0: [
        { type: 'field_dropdown', name: 'TYPE', options: [
          ['整数 int', 'int'], ['长整数 long', 'long'], ['小数 float', 'float'],
          ['双精度 double', 'double'], ['布尔 bool', 'bool'], ['字符串 string', 'string'],
        ] },
        { type: 'field_input', name: 'NAME', text: 'value' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: HUE_CLASS,
      tooltip: '类的成员变量',
    },
    {
      type: 'bf_method',
      message0: '方法 %1 %2 ( %3 )',
      args0: [
        { type: 'field_dropdown', name: 'RET', options: [
          ['无返回 void', 'void'], ['int', 'int'], ['long', 'long'], ['float', 'float'],
          ['double', 'double'], ['bool', 'bool'], ['string', 'string'],
        ] },
        { type: 'field_input', name: 'NAME', text: 'run' },
        { type: 'field_input', name: 'PARAMS', text: '' },
      ],
      message1: '执行 %1',
      args1: [{ type: 'input_statement', name: 'BODY' }],
      previousStatement: null,
      nextStatement: null,
      colour: HUE_CLASS,
      tooltip: '类的方法。参数写法如: int a, double b',
    },
    {
      type: 'bf_main',
      message0: '🚀 主程序 (程序入口)',
      message1: '启动时执行 %1',
      args1: [{ type: 'input_statement', name: 'BODY' }],
      colour: HUE_CLASS,
      tooltip: '整个项目的入口,导出为 main 函数',
    },

    // ============ 变量与语句 ============
    {
      type: 'bf_declare',
      message0: '声明 %1 %2 = %3',
      args0: [
        { type: 'field_dropdown', name: 'TYPE', options: [
          ['整数 int', 'int'], ['长整数 long', 'long'], ['小数 float', 'float'],
          ['双精度 double', 'double'], ['布尔 bool', 'bool'], ['字符串 string', 'string'],
        ] },
        { type: 'field_input', name: 'NAME', text: 'x' },
        { type: 'input_value', name: 'VALUE' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: HUE_VAR,
      tooltip: '声明一个变量并赋初始值',
    },
    {
      type: 'bf_set',
      message0: '设置 %1 %2 %3',
      args0: [
        { type: 'field_input', name: 'NAME', text: 'x' },
        { type: 'field_dropdown', name: 'OP', options: [
          ['=', '='], ['+=', '+='], ['-=', '-='], ['*=', '*='], ['/=', '/='],
        ] },
        { type: 'input_value', name: 'VALUE' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: HUE_VAR,
      tooltip: '给变量赋值',
    },
    {
      type: 'bf_print',
      message0: '打印 %1 %2',
      args0: [
        { type: 'input_value', name: 'VALUE' },
        { type: 'field_checkbox', name: 'NEWLINE', checked: true },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: HUE_IO,
      tooltip: '输出到控制台(自动映射: cout / Console.WriteLine / System.out.println / Serial.println)',
    },
    {
      type: 'bf_if',
      message0: '如果 %1',
      args0: [{ type: 'input_value', name: 'COND' }],
      message1: '执行 %1',
      args1: [{ type: 'input_statement', name: 'DO' }],
      previousStatement: null,
      nextStatement: null,
      colour: HUE_FLOW,
      tooltip: '条件判断',
    },
    {
      type: 'bf_if_else',
      message0: '如果 %1',
      args0: [{ type: 'input_value', name: 'COND' }],
      message1: '执行 %1',
      args1: [{ type: 'input_statement', name: 'DO0' }],
      message2: '否则 %1',
      args2: [{ type: 'input_statement', name: 'ELSE' }],
      previousStatement: null,
      nextStatement: null,
      colour: HUE_FLOW,
      tooltip: '条件判断(带否则分支)',
    },
    {
      type: 'bf_while',
      message0: '当 %1 时循环',
      args0: [{ type: 'input_value', name: 'COND' }],
      message1: '执行 %1',
      args1: [{ type: 'input_statement', name: 'DO' }],
      previousStatement: null,
      nextStatement: null,
      colour: HUE_FLOW,
      tooltip: '条件循环',
    },
    {
      type: 'bf_for',
      message0: '循环 %1 次 (变量 %2 从 0 计数)',
      args0: [
        { type: 'input_value', name: 'COUNT' },
        { type: 'field_input', name: 'VAR', text: 'i' },
      ],
      message1: '执行 %1',
      args1: [{ type: 'input_statement', name: 'DO' }],
      previousStatement: null,
      nextStatement: null,
      colour: HUE_FLOW,
      tooltip: '重复执行指定次数,循环变量从 0 开始',
    },
    {
      type: 'bf_break',
      message0: '跳出循环',
      previousStatement: null,
      nextStatement: null,
      colour: HUE_FLOW,
    },
    {
      type: 'bf_continue',
      message0: '进入下一次循环',
      previousStatement: null,
      nextStatement: null,
      colour: HUE_FLOW,
    },
    {
      type: 'bf_return',
      message0: '返回 %1',
      args0: [{ type: 'input_value', name: 'VALUE' }],
      previousStatement: null,
      nextStatement: null,
      colour: HUE_FLOW,
      tooltip: '从方法返回(可带返回值)',
    },
    {
      type: 'bf_call_stmt',
      message0: '调用 %1 ( %2 )',
      args0: [
        { type: 'field_input', name: 'CALLEE', text: 'run' },
        { type: 'field_input', name: 'ARGS', text: '' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: HUE_VAR,
      tooltip: '调用一个方法,如: dog.bark / std::to_string',
    },
    {
      type: 'bf_comment',
      message0: '备注 %1',
      args0: [{ type: 'field_input', name: 'TEXT', text: '' }],
      previousStatement: null,
      nextStatement: null,
      colour: HUE_VAR,
      tooltip: '生成注释',
    },
    {
      type: 'bf_raw',
      message0: '原生代码 %1',
      args0: [{ type: 'field_input', name: 'CODE', text: '' }],
      previousStatement: null,
      nextStatement: null,
      colour: HUE_VAR,
      tooltip: '直接写一行目标语言代码(逃生舱)',
    },

    // ============ 表达式 ============
    {
      type: 'bf_num',
      message0: '%1',
      args0: [{ type: 'field_number', name: 'NUM', value: 0 }],
      output: null,
      colour: HUE_MATH,
    },
    {
      type: 'bf_str',
      message0: '“ %1 ”',
      args0: [{ type: 'field_input', name: 'TEXT', text: '' }],
      output: null,
      colour: HUE_VALUE,
    },
    {
      type: 'bf_bool',
      message0: '%1',
      args0: [{ type: 'field_dropdown', name: 'VAL', options: [['真', 'TRUE'], ['假', 'FALSE']] }],
      output: null,
      colour: HUE_VALUE,
    },
    {
      type: 'bf_var',
      message0: '变量 %1',
      args0: [{ type: 'field_input', name: 'NAME', text: 'x' }],
      output: null,
      colour: HUE_VAR,
      tooltip: '读取一个变量',
    },
    {
      type: 'bf_arith',
      message0: '%1 %2 %3',
      args0: [
        { type: 'input_value', name: 'A' },
        { type: 'field_dropdown', name: 'OP', options: [
          ['+', '+'], ['-', '-'], ['×', '*'], ['÷', '/'], ['%', '%'],
        ] },
        { type: 'input_value', name: 'B' },
      ],
      inputsInline: true,
      output: null,
      colour: HUE_MATH,
    },
    {
      type: 'bf_compare',
      message0: '%1 %2 %3',
      args0: [
        { type: 'input_value', name: 'A' },
        { type: 'field_dropdown', name: 'OP', options: [
          ['=', '=='], ['≠', '!='], ['<', '<'], ['≤', '<='], ['>', '>'], ['≥', '>='],
        ] },
        { type: 'input_value', name: 'B' },
      ],
      inputsInline: true,
      output: null,
      colour: HUE_MATH,
    },
    {
      type: 'bf_logic',
      message0: '%1 %2 %3',
      args0: [
        { type: 'input_value', name: 'A' },
        { type: 'field_dropdown', name: 'OP', options: [['并且', '&&'], ['或者', '||']] },
        { type: 'input_value', name: 'B' },
      ],
      inputsInline: true,
      output: null,
      colour: HUE_MATH,
    },
    {
      type: 'bf_not',
      message0: '非 %1',
      args0: [{ type: 'input_value', name: 'A' }],
      output: null,
      colour: HUE_MATH,
    },
    {
      type: 'bf_call',
      message0: '调用 %1 ( %2 )',
      args0: [
        { type: 'field_input', name: 'CALLEE', text: 'sqrt' },
        { type: 'field_input', name: 'ARGS', text: '' },
      ],
      output: null,
      colour: HUE_VAR,
      tooltip: '方法调用作为表达式,如: std::to_string(x)',
    },
    {
      type: 'bf_member',
      message0: '%1 的 %2',
      args0: [
        { type: 'field_input', name: 'OBJ', text: 'this' },
        { type: 'field_input', name: 'NAME', text: 'value' },
      ],
      output: null,
      colour: HUE_VAR,
      tooltip: '访问成员,如: this->name 或 dog.age',
    },
  ]);
}

// ---------- 工具箱 ----------

const shadowNum = (v) => ({ type: 'bf_num', fields: { NUM: v } });
const shadowStr = (v) => ({ type: 'bf_str', fields: { TEXT: v } });
const shadowBool = () => ({ type: 'bf_bool', fields: { VAL: 'TRUE' } });

export function buildToolbox(mode /* 'unified' | 'native' */) {
  return {
    kind: 'categoryToolbox',
    contents: [
      {
        kind: 'category',
        name: '🧱 类与结构',
        colour: String(HUE_CLASS),
        contents: [
          { kind: 'block', type: 'bf_class' },
          { kind: 'block', type: 'bf_main' },
          { kind: 'block', type: 'bf_field' },
          { kind: 'block', type: 'bf_method' },
        ],
      },
      {
        kind: 'category',
        name: '📦 变量',
        colour: String(HUE_VAR),
        contents: [
          {
            kind: 'block', type: 'bf_declare',
            inputs: { VALUE: { shadow: shadowNum(0) } },
          },
          {
            kind: 'block', type: 'bf_declare',
            fields: { TYPE: 'string', NAME: 'name' },
            inputs: { VALUE: { shadow: shadowStr('hello') } },
          },
          { kind: 'block', type: 'bf_set', inputs: { VALUE: { shadow: shadowNum(1) } } },
          { kind: 'block', type: 'bf_var' },
          { kind: 'block', type: 'bf_call_stmt' },
          { kind: 'block', type: 'bf_comment' },
          { kind: 'block', type: 'bf_raw' },
        ],
      },
      {
        kind: 'category',
        name: '🔁 控制流',
        colour: String(HUE_FLOW),
        contents: [
          { kind: 'block', type: 'bf_if', inputs: { COND: { shadow: shadowBool() } } },
          { kind: 'block', type: 'bf_if_else', inputs: { COND: { shadow: shadowBool() } } },
          { kind: 'block', type: 'bf_while', inputs: { COND: { shadow: shadowBool() } } },
          { kind: 'block', type: 'bf_for', inputs: { COUNT: { shadow: shadowNum(10) } } },
          { kind: 'sep', gap: '12' },
          { kind: 'block', type: 'bf_break' },
          { kind: 'block', type: 'bf_continue' },
          { kind: 'block', type: 'bf_return' },
        ],
      },
      {
        kind: 'category',
        name: '🖨 输出',
        colour: String(HUE_IO),
        contents: [
          {
            kind: 'label', 'text': mode === 'native' ? '↓ C++: std::cout' : '↓ 自动映射目标语言',
          },
          { kind: 'block', type: 'bf_print', fields: { NEWLINE: true }, inputs: { VALUE: { shadow: shadowStr('你好') } } },
          { kind: 'block', type: 'bf_print', fields: { NEWLINE: false }, inputs: { VALUE: { shadow: shadowNum(42) } } },
        ],
      },
      {
        kind: 'category',
        name: '➗ 运算',
        colour: String(HUE_MATH),
        contents: [
          { kind: 'block', type: 'bf_arith', inputs: { A: { shadow: shadowNum(1) }, B: { shadow: shadowNum(1) } } },
          { kind: 'block', type: 'bf_compare', inputs: { A: { shadow: shadowNum(1) }, B: { shadow: shadowNum(1) } } },
          { kind: 'block', type: 'bf_logic', inputs: { A: { shadow: shadowBool() }, B: { shadow: shadowBool() } } },
          { kind: 'block', type: 'bf_not', inputs: { A: { shadow: shadowBool() } } },
        ],
      },
      {
        kind: 'category',
        name: '🔤 值',
        colour: String(HUE_VALUE),
        contents: [
          { kind: 'block', type: 'bf_num', fields: { NUM: 123 } },
          { kind: 'block', type: 'bf_str', fields: { TEXT: '文本' } },
          { kind: 'block', type: 'bf_bool' },
          { kind: 'block', type: 'bf_call' },
          { kind: 'block', type: 'bf_member' },
        ],
      },
    ],
  };
}
