# JocherCard · 积木代码工坊

用积木写程序，导出成**真的能编译运行的** C# / C++ / Java / Arduino 源码。

纯原生桌面应用（C# + Avalonia），不依赖浏览器、不依赖本地服务器、不依赖 WebView。

- **.NET 11 可用**：装了 .NET 11 SDK 自动用 `net11.0` 编译；只有 .NET 8 也能编译（同一套代码，零配置切换）
- **真的能打开文件**：打开项目（`.jcproj`）、打开磁盘文件夹并在文件区浏览/预览源码、另存为到任意位置
- **积木说编程语言的话**：`println()` `var_decl` `for` `while` `array` `func_def` `pinMode()` `Turtle.forward()`，不是把 Scratch 的"移动 10 步"换个皮

![界面](docs/界面-运行效果.png)

## 四区界面

| 区域 | 说明 |
|---|---|
| **① 文件区**（左，可折叠） | 项目文件（每个文件独立选 C# / C++ / Java / Arduino）+ **工作区文件夹**：打开磁盘目录后直接列出源码文件，点一下只读预览 |
| **② 积木区**（中） | 左侧「积木库」带搜索框，按 10 个分类浏览；右侧自研画布：拖拽、吸附、嵌套、右键菜单 |
| **③ 代码预览**（右上） | 自绘代码视图（行号 + 语法高亮），积木一改立刻重新生成 |
| **④ 效果展示**（右下） | 内置解释器执行积木：`Turtle.forward()` 在舞台画线、`println()` 进控制台、`digitalWrite()` 点亮 LED；支持运行 / 暂停 / 单步 / 重置 |

## 积木清单（45 个，按语言术语命名）

| 分类 | 积木 |
|---|---|
| 程序结构 | `Main()` 入口、`return 值` |
| 变量 | `int x = 0` 声明、`x = 值`、`x += n`、读取变量 |
| 输入输出 | `println(...)`、`print(...)`、`readLine()` |
| 条件 | `if (...)`、`if / else`、`a == b`、`a && b`、`!a` |
| 循环 | `for i = a 到 b`、`while (...)`、`break`、`continue` |
| 运算 | 数字、`"文本"`、`a + b`（含 `- * / %`）、`Math.Floor/Abs/Sqrt…`、`Random(a,b)`、`(int)值` |
| 数组 | `int[] a = new[n]`、`a[i] = 值`、`a[i]`、`a.Length` |
| 函数 | `void f(参数) { }`、调用 `f()` |
| 硬件 | `pinMode(...)`、`digitalWrite(...)`、`analogWrite(...)`、`delay(ms)` |
| 绘图 | `forward(n)`、`right(deg)`、`pen(down/up)`、`color(...)`、`clear()` |

## 同一份积木，四种语言

| 积木 | C# | C++ | Java | Arduino |
|---|---|---|---|---|
| `println(x)` | `Console.WriteLine(x);` | `std::cout << x << std::endl;` | `System.out.println(x);` | `Serial.println(x);` |
| `for i = 0 到 4` | `for (int i = 0; i < 4; i++)` | 同 | 同 | 同 |
| `int x = 0` | `int x = 0;` | `int x = 0;` | `int x = 0;` | 提到全局 |
| `int[] a = new[n]` | `int[] a = new int[n];` | `int a[n] = {0};` | `int[] a = new int[n];` | 全局数组 |
| `a.Length` | `a.Length` | `sizeof(a)/sizeof(a[0])` | `a.length` | 同 C++ |
| `Random(1,6)` | `Random.Shared.Next(1,6)` | `RandRange(1,6)` | `RandRange(1,6)` | `random(1,6)` |
| `pinMode(13,OUTPUT)` | 硬件模拟打印 | 同 | 同 | `pinMode(13, OUTPUT);` |
| `forward(80)` | `Turtle.Forward(80);` | `Turtle::Forward(80);` | `Turtle.Forward(80);` | `Turtle::Forward(80);` |

导出的文件都带一组与舞台一致的辅助库（`Turtle` 命名空间/类、`RandRange`、`ReadLine`、`SimIO`），所以**编译出来的程序跑出来的结果，和效果展示区看到的一致**。

## 打开文件是真的打开

- **打开项目**：顶栏「打开项目」→ 选 `.jcproj`（或任意导出的项目 json），整套文件和积木树还原
- **另存为**：存到任意路径，文件名即项目名
- **打开文件夹**：顶栏「打开文件夹」→ 设为工作区，左栏列出该目录下 `.cs/.cpp/.h/.java/.ino/.md…`，点击即在代码区只读预览（带高亮）
- **导出源码**：选目录写出全部文件；若已设置工作区，导出就在那个目录里

## 执行引擎：TypeScript 内核 + C# 宿主

「效果展示区」跑的不是简单解释器，而是一套按 [scratch-vm](https://github.com/scratchfoundation/scratch-editor/tree/develop/packages/scratch-vm) 执行模型重写的运行时：

| scratch-vm | 本项目 |
|---|---|
| `Runtime._step()` 每帧 60Hz 驱动 | `Runtime.step(nowMs)`，由 C# 的 `DispatcherTimer` 驱动 |
| `Sequencer.stepThreads()` 时间预算 0.75×帧长 | 同，另加 `MAX_PASSES=8` 防死循环 |
| `Thread` + `StackFrame`（`isLoop` / `warpMode` / `params` / `executionContext`） | 1:1 移植，含 stackFrame 对象池 |
| 五种线程状态（RUNNING / PROMISE_WAIT / YIELD / YIELD_TICK / DONE） | 同（promise 位留给将来的异步积木） |
| 循环体跑完「回弹」到循环块，下一帧再判断 | 同 —— 这就是「循环每帧最多转一圈」的由来 |
| `execute.js` 把表达式子树压平成 `_ops` 序列，参数写回固定 `args` | 同，执行期零递归、零分配 |
| warp 模式 500ms 内不 yield | 同 |
| `Blocks.getBranch()` / `getNextBlock()` id 指针表 | 同，编译期把积木树拍平 |

**怎么分工的**

```
engine/src/*.ts        ← 执行语义全在这里（约 1400 行 TS）
   ├── ir.ts           积木 IR（与 C# 的 Block 类字段一一对应）
   ├── container.ts    树 → 扁平 id 表（next / branch1 / branch2）
   ├── thread.ts       Thread / StackFrame / 状态机
   ├── sequencer.ts    调度器（预算、warp、循环回弹、函数调用）
   ├── execute.ts      扁平 ops + BlockCached + BlockUtility
   ├── primitives.ts   39 个 opcode 的执行语义
   └── engine.ts       对外 9 个方法（load/start/tick/stepOnce/stop/getVar/…）

JocherCard/Engine/
   ├── engine.js       esbuild 打包产物（IIFE，32 KB，作为嵌入资源随 exe 分发）
   ├── VmEngine.cs     Jint 宿主：加载引擎、驱动 tick、取变量/统计
   ├── VmHost.cs       Host 接口的 C# 实现（海龟笔迹、LED、控制台）
   └── EngineFactory.cs 引擎选择（默认 TS，失败回退 C# 解释器）
```

引擎在**进程内**由 [Jint](https://github.com/sebastienros/jint) 执行 —— 不需要 Node、不需要浏览器、不需要本地 HTTP 服务。

**两套引擎并存**：`Runtime/Interpreter.cs` 是早期纯 C# 解释器，保留作为回退与对照。`--selftest` 会让两套引擎跑同一份积木，比对轨迹段数、终点、朝向与变量值是否完全一致。

设置环境变量 `JOCHE_CARD_ENGINE=cs` 可强制走 C# 解释器。

### 修改引擎

只有改执行语义时才需要 Node：

```bash
cd engine
npm install          # 首次
npm run build        # = node build.mjs，产出 dist/engine.js
node test/run.mjs    # 不装 .NET 也能验引擎（模拟 Host 跑正方形）
```

然后把 `dist/engine.js` 复制到 `JocherCard/Engine/engine.js`（`npm run build` 已自动包含这一步）。

**只想编译应用、不改引擎的人不需要 Node** —— `engine.js` 已在仓库里。

## 构建

需要 .NET SDK **8.0 或 11.0**（11 优先）。

```bash
cd JocherCard
dotnet run
```

一键脚本（仓库根）：

| 脚本 | 作用 |
|---|---|
| `build.bat` | 编译 → 跑无界面自检 → 打包自包含单文件 exe → 生成 zip |
| `build.bat quick` | 只编译 + 自检 |
| `push.bat "提交信息"` | `git add -A` → `commit` → `push` |

## GitHub 云打包

`.github/workflows/build.yml`：

- 每次 push / PR：Windows runner 上 restore → build → `--selftest`，红了就是代码有问题
- 每次 push：矩阵打出 **win-x64 / win-arm64 / linux-x64** 三个自包含 zip，在 Actions → Artifacts 下载
- 推 `v*` tag：自动建 Release 并挂上三个 zip

```
git tag v1.0.0
git push origin v1.0.0
```

## 自检（无界面）

```bash
dotnet run -- --selftest out
```

验证四件事：

1. 四种语言的代码生成（含关键字断言）
2. **双引擎对照**：C# 解释器 与 TS 引擎 跑同一份积木，轨迹段数 / 终点 / 朝向 / 变量 `sides` 必须完全一致
3. 时序语义：`while + delay 500ms` 的 Blink 程序在 2.6 秒内 LED 应翻转 4~6 次（验证 stackTimer 没变成忙等）
4. 项目序列化往返

## 快捷键

`Ctrl+S` 保存 · `Ctrl+E` 导出源码 · `F5` 运行 · `Delete` 删除选中积木 · 右键积木断开/复制/删除 · 滚轮平移画布

## 目录结构

```
JocherCard/
├── Program.cs / App.cs          入口与应用
├── Theme/Palette.cs             配色与字体
├── Models/Blocks.cs             积木树 / 脚本 / 项目
├── Blocks/BlockDefs.cs          45 个积木的定义表
├── Rendering/
│   ├── BlockRenderer.cs         测量 / 布局 / 形状 / 绘制 / 吸附
│   └── BlockCanvas.cs           自研画布交互
├── CodeGen/CodeGenerator.cs     四语言生成（含辅助库）
├── Runtime/
│   ├── IVm.cs                   执行引擎统一接口
│   └── Interpreter.cs           C# 内置解释器（回退 / 对照）
├── Engine/
│   ├── engine.js                TS 引擎打包产物（嵌入资源）
│   ├── VmEngine.cs              Jint 宿主
│   ├── VmHost.cs                舞台/LED/控制台 回调实现
│   └── EngineFactory.cs         引擎选择与回退
├── Widgets/                     积木库 / 代码视图 / 舞台 / 输入框
├── Views/MainWindow.cs          四区界面、打开保存、运行控制
└── Diagnostics/SelfTest.cs      无界面自检

engine/                          TypeScript 引擎源码（改执行语义才需要）
├── src/                         见上文「执行引擎」一节
├── build.mjs                    esbuild 打包 + 复制到 JocherCard/Engine/
└── test/run.mjs                 Node 环境下的引擎单测
```

## 数据位置

默认 `%AppData%\JocherCard\project.json`（Linux/macOS：`~/.config/JocherCard/project.json`），关窗口自动保存；也可以随时「另存为」到自己的目录。
