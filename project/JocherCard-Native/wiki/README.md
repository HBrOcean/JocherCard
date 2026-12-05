# JocherCard · Code Wiki

> 面向维护者 / 二次开发者 / 面试复盘，系统性说明 JocherCard 的架构、模块职责、关键类与函数、依赖关系、运行方式与优化路线。

## 这是什么项目

JocherCard（积木代码工坊）是一个纯原生桌面应用：拖拽积木编写程序，实时生成可直接编译运行的 C# / C++ / Java / Arduino 源码，并用内置执行引擎在虚拟舞台演示。

| 层 | 技术 |
|---|---|
| UI | C# + Avalonia 11.3（Fluent 主题，全代码构建，无 XAML） |
| 领域模型 | C#（积木树 / 脚本 / 项目） |
| 代码生成 | C#（四目标语言，含辅助运行库） |
| 执行引擎（默认） | TypeScript（scratch-vm 风格），esbuild 打成单文件 IIFE，Jint 进程内执行 |
| 执行引擎（回退） | 纯 C# 解释器 |
| 测试 / CI | `--selftest` + Node 引擎单测 + GitHub Actions 三平台打包 |

不依赖浏览器、WebView、本地 HTTP 服务，也不要求用户安装 Node。

## 文档地图

| 序号 | 文档 | 内容 |
|---|---|---|
| 01 | [项目概览](01-项目概览.md) | 功能、技术栈、目录结构、快速运行 |
| 02 | [整体架构](02-整体架构.md) | 分层、双引擎、数据流、设计取舍 |
| 03 | [数据模型与积木系统](03-数据模型与积木系统.md) | Block/Script/Project、39 个积木、序列化格式 |
| 04 | [积木渲染与画布交互](04-积木渲染与画布交互.md) | 测量、布局、绘制、命中、吸附、拖拽 |
| 05 | [代码生成器](05-代码生成器.md) | 四语言生成管线、类型映射、逐块对照 |
| 06 | [执行引擎（TypeScript）](06-执行引擎-TypeScript.md) | 编译、Thread/StackFrame、Sequencer、原语、时序 |
| 07 | [C# 宿主与双引擎](07-CSharp宿主与双引擎.md) | Jint、VmEngine/VmHost/Interpreter、回退 |
| 08 | [界面与用户流程](08-界面与用户流程.md) | 四区布局、事件接线、文件与运行控制 |
| 09 | [构建、运行与部署](09-构建、运行与部署.md) | 依赖、命令、脚本、CI、打包、排错 |
| 10 | [测试与自检](10-测试与自检.md) | 四项自检、Node 单测、CI 门禁 |
| 11 | [优化建议](11-优化建议.md) | 53 步完整实施路线（8 阶段） |

## 架构速览

```mermaid
flowchart LR
    MW[MainWindow] --> BC[BlockCanvas] & PV[PaletteView] & CV[CodeView] & SV[StageView]
    BC --> M[Models/Blocks] & D[Blocks/BlockDefs]
    CG[CodeGenerator] --> M
    PV --> D
    MW --> CG
    MW --> VM[IVm] --> EF[EngineFactory]
    EF --> VME[VmEngine / Jint] -.回退.-> INT[Interpreter]
    VME --> JS[engine.js] -.同源.-> TS[engine/src/*.ts]
    VME -->|Host 回调| SV
```

## 代码规模

| 文件 | 行数 | 说明 |
|---|---|---|
| `Views/MainWindow.cs` | ~1117 | 界面 + 交互编排（最大文件） |
| `CodeGen/CodeGenerator.cs` | ~623 | 四语言生成 |
| `Runtime/Interpreter.cs` | ~569 | C# 回退解释器 |
| `Rendering/BlockRenderer.cs` | ~576 | 测量/布局/绘制/吸附 |
| `Rendering/BlockCanvas.cs` | ~525 | 自研画布交互 |
| `Blocks/BlockDefs.cs` | ~479 | 39 个积木定义 |
| `engine/src/primitives.ts` | ~302 | 39 个原语 |
| `engine/src/sequencer.ts` | ~187 | 调度器 |
| `engine/src/thread.ts` | ~184 | 线程与栈帧 |

## 约定

- 文档中的源码链接为仓库相对路径，请在仓库根目录阅读（本压缩包只含文档，不含源码）。
- 「积木 / block」是用户拖拽的节点；「原语 / primitive」是其在引擎中的执行函数。
- 数量以源码为准：`BlockDefs.Map` 实际注册 39 个积木，`primitives.ts` 同为 39 个原语（README 中的「45 个」为历史表述）。
