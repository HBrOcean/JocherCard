# JocherCard

JocherCard 积木代码工坊：基于 Blockly 的可视化积木编程编辑器，配套 Java 21 后端，可将积木工程生成为 C++ / Java / Python / JavaScript / C# 源码。主项目位于 `jochercard/`。

## 导出

在编辑器右侧「生成的代码」栏顶部的语言下拉中选择目标语言，点击「导出源码到工作区」（或 `Ctrl+E`），文件会写入工作区 `export/<语言>/` 目录：

| 语言 | 目录 | 产物 |
|---|---|---|
| C++ | `export/cpp/` | `<类名>.h` / `<类名>.cpp` / `main.cpp` |
| Java | `export/java/` | `Main.java` / `<类名>.java` |
| Python | `export/python/` | `main.py` / `<类名>.py` |
| JavaScript | `export/javascript/` | `main.js` / `<类名>.js` |
| C# | `export/csharp/` | `Program.cs` / `<类名>.cs` |

## 构建

依赖：JDK 21（`javac` / `jar`）、Node.js 20+（仅用于前端打包）。

Windows（`jochercard/` 目录）：

```bat
build.bat            :: 前端 + jar + exe 便携版
build.bat nopkg      :: 只构建 jar
build.ps1            :: PowerShell 等价脚本
```

Linux / macOS（`jochercard/` 目录）：

```bash
cd frontend && npm ci && cd ..
./build.sh
```

产物：`jochercard/target/jochercard.jar`。

## 测试

```bash
cd jochercard/frontend
node --test test/generator.test.mjs test/history.test.mjs test/config.test.mjs
```

生成 C++ 样例源码（用于语法检查）：

```bash
node test/emit-cpp.mjs /tmp/bfgen
```

## CI

GitHub Actions 工作流见 `.github/workflows/build.yml`，包含两个 job：

- `build`：npm 安装（`npm ci`）→ esbuild 打包 → `javac --release 21` → 复制前端产物 → 打包 jar → 运行生成器测试 → 上传 `jochercard.jar` 制品。
- `compile-check`：用样例工程生成 C++ 源码，并以 `g++ -std=c++17 -fsyntax-only` 做语法检查；任一环节失败即 job 失败。
