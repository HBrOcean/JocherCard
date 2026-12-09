// BlockForge 生成器统一入口 — 语言注册表 + 按语言再导出生成函数。

import { generators as cppGenerators, generateCpp } from './cpp.js';
import { generateJava } from './java.js';
import { generatePython } from './python.js';
import { generateJavaScript } from './javascript.js';
import { generateCSharp } from './csharp.js';

export { generateCpp, generateJava, generatePython, generateJavaScript, generateCSharp };

export const generators = {
  cpp: cppGenerators.cpp,
  java: {
    id: 'java', label: 'Java', extensions: ['.java'],
    statusLabel: '目标语言：Java (.java)', exportDir: 'export/java', generate: generateJava,
  },
  python: {
    id: 'python', label: 'Python', extensions: ['.py'],
    statusLabel: '目标语言：Python (.py)', exportDir: 'export/python', generate: generatePython,
  },
  javascript: {
    id: 'javascript', label: 'JavaScript', extensions: ['.js'],
    statusLabel: '目标语言：JavaScript (.js)', exportDir: 'export/javascript', generate: generateJavaScript,
  },
  csharp: {
    id: 'csharp', label: 'C#', extensions: ['.cs'],
    statusLabel: '目标语言：C# (.cs)', exportDir: 'export/csharp', generate: generateCSharp,
  },
};

export function getGenerator(id) {
  return generators[id] || generators.cpp;
}
