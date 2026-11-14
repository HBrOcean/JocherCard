// BlockForge 生成器单元测试 — node --test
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
