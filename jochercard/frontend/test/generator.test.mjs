// JocherCard 生成器单元测试 — node --test
// 覆盖: Blockly 工作区 JSON → IR 解析 → C++ 多文件生成

import test from 'node:test';
import assert from 'node:assert/strict';
import { projectToIr } from '../src/ir.js';
import { generateCpp } from '../src/generators/cpp.js';

const dogWorkspace = {
  blocks: {
    blocks: [
      {
        type: 'bf_class',
        x: 30, y: 30,
        fields: { NAME: 'Dog' },
        inputs: {
          FIELDS: {
            block: {
              type: 'bf_field',
              fields: { TYPE: 'string', NAME: 'name' },
              next: { block: { type: 'bf_field', fields: { TYPE: 'int', NAME: 'age' } } },
            },
          },
          METHODS: {
            block: {
              type: 'bf_method',
              fields: { RET: 'void', NAME: 'bark' },
              inputs: {
                BODY: {
                  block: {
                    type: 'bf_print',
                    fields: { NEWLINE: true },
                    inputs: { VALUE: { block: { type: 'bf_var', fields: { NAME: 'name' } } } },
                  },
                },
              },
            },
          },
        },
      },
    ],
  },
};

const mainWorkspace = {
  blocks: {
    blocks: [
      {
        type: 'bf_main',
        x: 30, y: 30,
        inputs: {
          BODY: {
            block: {
              type: 'bf_declare',
              fields: { TYPE: 'Dog', NAME: 'd' },
              next: {
                block: {
                  type: 'bf_for',
                  fields: { VAR: 'i' },
                  inputs: {
                    COUNT: { shadow: { type: 'bf_num', fields: { NUM: 3 } } },
                    DO: {
                      block: {
                        type: 'bf_print',
                        fields: { NEWLINE: false },
                        inputs: {
                          VALUE: {
                            block: {
                              type: 'bf_arith',
                              fields: { OP: '*' },
                              inputs: {
                                A: { block: { type: 'bf_var', fields: { NAME: 'i' } } },
                                B: { shadow: { type: 'bf_num', fields: { NUM: 2 } } },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    ],
  },
};

function buildProject() {
  return {
    files: [
      { kind: 'class', name: 'Dog', fileName: 'Dog.bfclass.json', workspaceJson: dogWorkspace },
      { kind: 'main', fileName: 'main.bfmain.json', workspaceJson: mainWorkspace },
    ],
  };
}

test('IR: 类字段与方法解析', () => {
  const ir = projectToIr(buildProject());
  const dog = ir.files[0];
  assert.equal(dog.kind, 'class');
  assert.equal(dog.name, 'Dog');
  assert.deepEqual(dog.fields, [
    { type: 'string', name: 'name' },
    { type: 'int', name: 'age' },
  ]);
  assert.equal(dog.methods.length, 1);
  assert.equal(dog.methods[0].ret, 'void');
  assert.equal(dog.methods[0].name, 'bark');
  assert.equal(dog.methods[0].body[0].kind, 'print');
  assert.deepEqual(dog.methods[0].body[0].expr, { kind: 'var', name: 'name' });
});

test('IR: 主程序语句链与 shadow 缺省值', () => {
  const ir = projectToIr(buildProject());
  const main = ir.files[1];
  const [declare, loop] = main.body;
  assert.equal(declare.kind, 'declare');
  assert.equal(declare.type, 'Dog');
  assert.equal(declare.name, 'd');
  assert.equal(loop.kind, 'for');
  assert.deepEqual(loop.count, { kind: 'num', v: 3 });
  const print = loop.body[0];
  assert.equal(print.newline, false);
  assert.equal(print.expr.kind, 'bin');
  assert.deepEqual(print.expr.b, { kind: 'num', v: 2 });
});

test('C++: 多文件拆分 (.h/.cpp/main.cpp)', () => {
  const out = generateCpp(buildProject());
  const paths = out.map((f) => f.path);
  assert.deepEqual(paths, ['Dog.h', 'Dog.cpp', 'main.cpp']);
});

test('C++: 头文件内容', () => {
  const out = generateCpp(buildProject());
  const h = out.find((f) => f.path === 'Dog.h').content;
  assert.match(h, /#pragma once/);
  assert.match(h, /#include <string>/);
  assert.match(h, /class Dog \{/);
  assert.match(h, /std::string name;/);
  assert.match(h, /int age;/);
  assert.match(h, /void bark\(\);/);
});

test('C++: 实现文件内容', () => {
  const out = generateCpp(buildProject());
  const cpp = out.find((f) => f.path === 'Dog.cpp').content;
  assert.match(cpp, /#include "Dog\.h"/);
  assert.match(cpp, /void Dog::bark\(\) \{/);
  assert.match(cpp, /std::cout << name << std::endl;/);
});

test('C++: main 内容(for 循环/括号表达式/include 类头文件)', () => {
  const out = generateCpp(buildProject());
  const main = out.find((f) => f.path === 'main.cpp').content;
  assert.match(main, /#include <iostream>/);
  assert.match(main, /#include "Dog\.h"/);
  assert.match(main, /Dog d;/);
  assert.match(main, /for \(int i = 0; i < 3; \+\+i\) \{/);
  assert.match(main, /std::cout << \(i \* 2\);/);
  assert.match(main, /return 0;/);
});

test('C++: 类型映射/字符串转义/控制流', () => {
  const ws = {
    blocks: {
      blocks: [{
        type: 'bf_main',
        inputs: {
          BODY: {
            block: {
              type: 'bf_declare',
              fields: { TYPE: 'string', NAME: 'msg' },
              inputs: { VALUE: { block: { type: 'bf_str', fields: { TEXT: '他说:"hi"\n' } } } },
              next: {
                block: {
                  type: 'bf_if_else',
                  inputs: {
                    COND: { block: { type: 'bf_compare', fields: { OP: '>=', inputs: undefined },
                      inputs: {
                        A: { shadow: { type: 'bf_num', fields: { NUM: 1 } } },
                        B: { shadow: { type: 'bf_num', fields: { NUM: 2 } } },
                      } } },
                    DO0: { block: { type: 'bf_print', fields: { NEWLINE: true },
                      inputs: { VALUE: { shadow: { type: 'bf_str', fields: { TEXT: '大' } } } } } },
                    ELSE: { block: { type: 'bf_while',
                      inputs: {
                        COND: { shadow: { type: 'bf_bool', fields: { VAL: 'FALSE' } } },
                        DO: { block: { type: 'bf_break' } },
                      } } },
                  },
                },
              },
            },
          },
        },
      }],
    },
  };
  const out = generateCpp({ files: [{ kind: 'main', fileName: 'm.bfmain.json', workspaceJson: ws }] });
  const main = out[0].content;
  assert.match(main, /std::string msg = "他说:\\"hi\\"\\n";/);
  assert.match(main, /if \(\(1 >= 2\)\) \{/);
  assert.match(main, /\} else \{/);
  assert.match(main, /while \(false\) \{/);
  assert.match(main, /break;/);
});

test('C++: 方法参数/返回值/成员访问', () => {
  const ws = {
    blocks: {
      blocks: [{
        type: 'bf_class',
        fields: { NAME: 'Calc' },
        inputs: {
          METHODS: {
            block: {
              type: 'bf_method',
              fields: { RET: 'double', NAME: 'area', PARAMS: 'double w, double h' },
              inputs: {
                BODY: {
                  block: {
                    type: 'bf_return',
                    inputs: { VALUE: { block: { type: 'bf_arith', fields: { OP: '*' },
                      inputs: {
                        A: { block: { type: 'bf_var', fields: { NAME: 'w' } } },
                        B: { block: { type: 'bf_var', fields: { NAME: 'h' } } },
                      } } } },
                  },
                },
              },
              next: {
                block: {
                  type: 'bf_method',
                  fields: { RET: 'void', NAME: 'show' },
                  inputs: {
                    BODY: {
                      block: {
                        type: 'bf_print',
                        fields: { NEWLINE: true },
                        inputs: { VALUE: { block: { type: 'bf_member', fields: { OBJ: 'this', NAME: 'w' } } } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      }],
    },
  };
  const out = generateCpp({ files: [{ kind: 'class', name: 'Calc', fileName: 'Calc.bfclass.json', workspaceJson: ws }] });
  const cpp = out.find((f) => f.path === 'Calc.cpp').content;
  assert.match(cpp, /double Calc::area\(double w, double h\) \{/);
  assert.match(cpp, /return \(w \* h\);/);
  assert.match(cpp, /std::cout << this->w << std::endl;/);
});

test('C++: 空工程只生成空集合', () => {
  const out = generateCpp({ files: [] });
  assert.deepEqual(out, []);
});

// ---------- 正确性回归(优化阶段一) ----------

const blk = (type, fields, inputs) => ({ type, fields, inputs });
const asBlock = (b) => ({ block: b });
const asShadow = (b) => ({ shadow: b });

// 构造仅含一个 main 文件的工程,返回 main.cpp 内容
function genMainCpp(bodyBlock) {
  const ws = { blocks: { blocks: [{ type: 'bf_main', inputs: { BODY: { block: bodyBlock } } }] } };
  const out = generateCpp({ files: [{ kind: 'main', fileName: 'main.bfmain.json', workspaceJson: ws }] });
  return out.find((f) => f.path === 'main.cpp').content;
}

test('C++: 关键字标识符避让(声明与引用一致)', () => {
  const body = blk('bf_declare', { TYPE: 'int', NAME: 'for' },
    { VALUE: asShadow(blk('bf_num', { NUM: 1 })) });
  body.next = { block: blk('bf_print', { NEWLINE: true }, { VALUE: asBlock(blk('bf_var', { NAME: 'for' })) }) };
  const main = genMainCpp(body);
  assert.match(main, /int for_ = 1;/);
  assert.match(main, /std::cout << for_ << std::endl;/);
});

test('C++: 非关键字标识符不受影响', () => {
  const body = blk('bf_print', { NEWLINE: true }, { VALUE: asBlock(blk('bf_var', { NAME: 'count' })) });
  assert.match(genMainCpp(body), /std::cout << count << std::endl;/);
});

test('C++: 字符串转义补全 \\t 与 \\r', () => {
  const body = blk('bf_print', { NEWLINE: true }, { VALUE: asShadow(blk('bf_str', { TEXT: 'a\tb\rc' })) });
  assert.match(genMainCpp(body), /std::cout << "a\\tb\\rc" << std::endl;/);
});

// ---------- 容错(畸形 workspace JSON) ----------

test('容错: projectToIr 对 null / 非数组 files 返回空工程', () => {
  assert.deepEqual(projectToIr(null), { files: [] });
  assert.deepEqual(projectToIr(undefined), { files: [] });
  assert.deepEqual(projectToIr({ files: 'nope' }), { files: [] });
  assert.deepEqual(projectToIr({ files: null }), { files: [] });
});

test('容错: 畸形文件项不抛异常且降级为空内容', () => {
  const ir = projectToIr({ files: [null, 42, 'x', { kind: 'class' }, { kind: 'main', workspaceJson: 'oops' }] });
  assert.equal(ir.files.length, 5);
  assert.deepEqual(ir.files[0], { kind: 'main', fileName: undefined, body: [] });
  assert.deepEqual(ir.files[3], { kind: 'class', name: 'Class', fileName: undefined, fields: [], methods: [] });
  assert.deepEqual(ir.files[4].body, []);
});

test('容错: workspaceJson.blocks.blocks 非数组 / 混入 null 视为空', () => {
  const bad = { kind: 'main', fileName: 'm', workspaceJson: { blocks: { blocks: { not: 'array' } } } };
  assert.deepEqual(projectToIr({ files: [bad] }).files[0].body, []);
  const mixed = { kind: 'main', workspaceJson: { blocks: { blocks: [null, 'x', { type: 'bf_main' }] } } };
  assert.deepEqual(projectToIr({ files: [mixed] }).files[0].body, []);
});

test('容错: generateCpp 对 null 工程返回空集合', () => {
  assert.deepEqual(generateCpp(null), []);
});

// ---------- 多语言生成器 (Java / Python / JavaScript / C#) ----------

import { generateJava } from '../src/generators/java.js';
import { generatePython } from '../src/generators/python.js';
import { generateJavaScript } from '../src/generators/javascript.js';
import { generateCSharp } from '../src/generators/csharp.js';

const numBlk = (v) => blk('bf_num', { NUM: v });
const varBlk = (n) => blk('bf_var', { NAME: n });

// 构造含 变量声明/print/if-else/while/for/算术表达式 的 main 工程
function mainProject() {
  const decl = blk('bf_declare', { TYPE: 'int', NAME: 'x' }, {
    VALUE: asBlock(blk('bf_arith', { OP: '+' }, {
      A: asBlock(numBlk(1)),
      B: asShadow(numBlk(2)),
    })),
  });
  const printX = blk('bf_print', { NEWLINE: true }, { VALUE: asBlock(varBlk('x')) });
  const ifElse = blk('bf_if_else', {}, {
    COND: asBlock(blk('bf_compare', { OP: '>=' }, {
      A: asBlock(numBlk(1)),
      B: asBlock(numBlk(2)),
    })),
    DO0: asBlock(blk('bf_print', { NEWLINE: true }, { VALUE: asShadow(blk('bf_str', { TEXT: 'big' })) })),
    ELSE: asBlock(blk('bf_print', { NEWLINE: true }, { VALUE: asShadow(blk('bf_str', { TEXT: 'small' })) })),
  });
  const whileLoop = blk('bf_while', {}, {
    COND: asShadow(blk('bf_bool', { VAL: 'FALSE' })),
    DO: asBlock(blk('bf_continue', {}, {})),
  });
  const forLoop = blk('bf_for', { VAR: 'i' }, {
    COUNT: asShadow(numBlk(3)),
    DO: asBlock(blk('bf_print', { NEWLINE: true }, { VALUE: asBlock(varBlk('i')) })),
  });
  decl.next = asBlock(printX);
  printX.next = asBlock(ifElse);
  ifElse.next = asBlock(whileLoop);
  whileLoop.next = asBlock(forLoop);
  const ws = { blocks: { blocks: [{ type: 'bf_main', inputs: { BODY: asBlock(decl) } }] } };
  return { files: [{ kind: 'main', fileName: 'main.bfmain.json', workspaceJson: ws }] };
}

// 构造含 字段 + 两个方法(成员访问 / 带参返回) 的 class 工程
function classProject() {
  const nameField = blk('bf_field', { TYPE: 'string', NAME: 'name' });
  nameField.next = asBlock(blk('bf_field', { TYPE: 'int', NAME: 'age' }));
  const bark = blk('bf_method', { RET: 'void', NAME: 'bark' }, {
    BODY: asBlock(blk('bf_print', { NEWLINE: true }, { VALUE: asBlock(blk('bf_member', { OBJ: 'this', NAME: 'name' })) })),
  });
  const area = blk('bf_method', { RET: 'double', NAME: 'area', PARAMS: 'double w, double h' }, {
    BODY: asBlock(blk('bf_return', {}, {
      VALUE: asBlock(blk('bf_arith', { OP: '*' }, { A: asBlock(varBlk('w')), B: asBlock(varBlk('h')) })),
    })),
  });
  bark.next = asBlock(area);
  const classBlk = blk('bf_class', { NAME: 'Dog' }, {
    FIELDS: asBlock(nameField),
    METHODS: asBlock(bark),
  });
  const ws = { blocks: { blocks: [classBlk] } };
  return { files: [{ kind: 'class', name: 'Dog', fileName: 'Dog.bfclass.json', workspaceJson: ws }] };
}

function genMainOf(generate, path) {
  return generate(mainProject()).find((f) => f.path === path).content;
}

function genClassOf(generate, path) {
  return generate(classProject()).find((f) => f.path === path).content;
}

// 变量声明 + 引用，用于验证关键字避让在声明与引用处一致
function keywordProject(name) {
  const decl = blk('bf_declare', { TYPE: 'int', NAME: name }, { VALUE: asShadow(numBlk(1)) });
  decl.next = asBlock(blk('bf_print', { NEWLINE: true }, { VALUE: asBlock(varBlk(name)) }));
  const ws = { blocks: { blocks: [{ type: 'bf_main', inputs: { BODY: asBlock(decl) } }] } };
  return { files: [{ kind: 'main', fileName: 'm.bfmain.json', workspaceJson: ws }] };
}

function escapeProject() {
  const body = blk('bf_print', { NEWLINE: true }, { VALUE: asShadow(blk('bf_str', { TEXT: 'a\tb\rc"d' })) });
  const ws = { blocks: { blocks: [{ type: 'bf_main', inputs: { BODY: asBlock(body) } }] } };
  return { files: [{ kind: 'main', fileName: 'm.bfmain.json', workspaceJson: ws }] };
}

test('多语言: 空工程返回 []', () => {
  for (const g of [generateJava, generatePython, generateJavaScript, generateCSharp]) {
    assert.deepEqual(g({ files: [] }), []);
  }
});

test('Java: main 变量声明/print/if/while/for/算术', () => {
  const main = genMainOf(generateJava, 'Main.java');
  assert.match(main, /public class Main/);
  assert.match(main, /public static void main\(String\[\] args\)/);
  assert.match(main, /int x = \(1 \+ 2\);/);
  assert.match(main, /System\.out\.println\(x\);/);
  assert.match(main, /if \(\(1 >= 2\)\) \{/);
  assert.match(main, /while \(false\) \{/);
  assert.match(main, /for \(int i = 0; i < 3; i\+\+\) \{/);
  assert.match(main, /System\.out\.println\(i\);/);
});

test('Python: main 变量声明/print/if/while/for/算术', () => {
  const main = genMainOf(generatePython, 'main.py');
  assert.match(main, /^x = \(1 \+ 2\)$/m);
  assert.match(main, /^print\(x\)$/m);
  assert.match(main, /^if \(1 >= 2\):$/m);
  assert.match(main, /^while False:$/m);
  assert.match(main, /^for i in range\(3\):$/m);
  assert.match(main, /^\s*print\(i\)$/m);
});

test('JavaScript: main 变量声明/print/if/while/for/算术', () => {
  const main = genMainOf(generateJavaScript, 'main.js');
  assert.match(main, /let x = \(1 \+ 2\);/);
  assert.match(main, /console\.log\(x\);/);
  assert.match(main, /if \(\(1 >= 2\)\) \{/);
  assert.match(main, /while \(false\) \{/);
  assert.match(main, /for \(let i = 0; i < 3; i\+\+\) \{/);
});

test('C#: main 变量声明/print/if/while/for/算术', () => {
  const main = genMainOf(generateCSharp, 'Program.cs');
  assert.match(main, /using System;/);
  assert.match(main, /class Program/);
  assert.match(main, /static void Main\(\)/);
  assert.match(main, /int x = \(1 \+ 2\);/);
  assert.match(main, /Console\.WriteLine\(x\);/);
  assert.match(main, /if \(\(1 >= 2\)\)/);
  assert.match(main, /while \(false\)/);
  assert.match(main, /for \(int i = 0; i < 3; i\+\+\)/);
});

test('Java: class 字段与方法体', () => {
  const c = genClassOf(generateJava, 'Dog.java');
  assert.match(c, /public class Dog \{/);
  assert.match(c, /public String name = "";/);
  assert.match(c, /public int age = 0;/);
  assert.match(c, /public void bark\(\) \{/);
  assert.match(c, /System\.out\.println\(this\.name\);/);
  assert.match(c, /public double area\(double w, double h\) \{/);
  assert.match(c, /return \(w \* h\);/);
});

test('Python: class 字段与方法体', () => {
  const c = genClassOf(generatePython, 'Dog.py');
  assert.match(c, /^class Dog:$/m);
  assert.match(c, /def __init__\(self\):/);
  assert.match(c, /self\.name = ""/);
  assert.match(c, /def bark\(self\):/);
  assert.match(c, /print\(self\.name\)/);
  assert.match(c, /def area\(self, w, h\):/);
  assert.match(c, /return \(w \* h\)/);
});

test('JavaScript: class 字段与方法体', () => {
  const c = genClassOf(generateJavaScript, 'Dog.js');
  assert.match(c, /class Dog \{/);
  assert.match(c, /constructor\(\) \{/);
  assert.match(c, /this\.name = "";/);
  assert.match(c, /bark\(\) \{/);
  assert.match(c, /console\.log\(this\.name\);/);
  assert.match(c, /area\(w, h\) \{/);
  assert.match(c, /return \(w \* h\);/);
});

test('C#: class 字段与方法体', () => {
  const c = genClassOf(generateCSharp, 'Dog.cs');
  assert.match(c, /public class Dog/);
  assert.match(c, /public string name = "";/);
  assert.match(c, /public int age = 0;/);
  assert.match(c, /public void bark\(\)/);
  assert.match(c, /Console\.WriteLine\(this\.name\);/);
  assert.match(c, /public double area\(double w, double h\)/);
  assert.match(c, /return \(w \* h\);/);
});

test('Java: 关键字 class 避让', () => {
  const c = generateJava(keywordProject('class')).find((f) => f.path === 'Main.java').content;
  assert.match(c, /int class_ = 1;/);
  assert.match(c, /System\.out\.println\(class_\);/);
});

test('Python: 关键字 def 避让', () => {
  const c = generatePython(keywordProject('def')).find((f) => f.path === 'main.py').content;
  assert.match(c, /^def_ = 1$/m);
  assert.match(c, /print\(def_\)/);
});

test('JavaScript: 关键字 let 避让', () => {
  const c = generateJavaScript(keywordProject('let')).find((f) => f.path === 'main.js').content;
  assert.match(c, /let let_ = 1;/);
  assert.match(c, /console\.log\(let_\);/);
});

test('C#: 关键字 class 避让', () => {
  const c = generateCSharp(keywordProject('class')).find((f) => f.path === 'Program.cs').content;
  assert.match(c, /int class_ = 1;/);
  assert.match(c, /Console\.WriteLine\(class_\);/);
});

test('多语言: 字符串转义含 \\t \\r 与引号', () => {
  const re = /"a\\tb\\rc\\"d"/;
  const targets = [
    [generateJava, 'Main.java'],
    [generatePython, 'main.py'],
    [generateJavaScript, 'main.js'],
    [generateCSharp, 'Program.cs'],
  ];
  for (const [g, path] of targets) {
    const content = g(escapeProject()).find((f) => f.path === path).content;
    assert.match(content, re);
  }
});
