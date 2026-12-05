# JocherCard · Code Wiki

> 本套文档面向**维护者 / 二次开发者 / 面试复盘**，系统性说明 JocherCard 的项目架构、模块职责、关键类与函数、依赖关系、运行方式以及可落地的优化项。

## 这是什么项目

JocherCard（积木代码工坊）是一个**纯原生桌面应用**：用户拖拽积木编写程序，应用实时生成**可直接编译运行的 C# / C++ / Java / Arduino 源码**，同时用内置执行引擎在虚拟舞台上演示效果。

技术底座：

| 层 | 技术 |
|---|---|
| UI | C# + Avalonia 11.3（Fluent 主题，全部界面用代码构建，无 XAML） |
| 领域模型 | C#（积木树 / 脚本 / 项目） |
| 代码生成 | C#（四目标语言，含辅助运行库） |
| 执行引擎（默认） | TypeScript（scratch-vm 风格），esbuild 打成单文件 IIFE，由 **Jint** 在进程内执行 |
| 执行引擎（回退） | 纯 C# 解释器 |
| 测试 / CI | 内置 `--selftest` + Node 引擎单测 + GitHub Actions 三平台打包 |

不依赖浏览器、WebView、本地 HTTP 服务，也不需要用户安装 Node。

## 文档地图

按「先总后分、先静态后动态」的顺序阅读：

| 序号 | 文档 | 内容 |
|---|---|---|
| 01 | [项目概览](01-项目概览.md) | 功能、技术栈、目录结构、快速跑起来 |
| 02 | [整体架构](02-整体架构.md) | 分层、双引擎、数据流、依赖方向、关键设计取舍 |
| 03 | [数据模型与积木系统](03-数据模型与积木系统.md) | `Block/Script/Project`、39 个积木定义、序列化格式 |
| 04 | [积木渲染与画布交互](04-积木渲染与画布交互.md) | 测量、布局、几何、绘制、命中测试、吸附、拖拽 |
| 05 | [代码生成器](05-代码生成器.md) | 四语言生成管线、类型映射、辅助库、逐块对照表 |
| 06 | [执行引擎（TypeScript）](06-执行引擎-TypeScript.md) | 编译、扁平执行、Thread/StackFrame、Sequencer、原语、时序语义 |
| 07 | [C# 宿主与双引擎](07-CSharp宿主与双引擎.md) | Jint 嵌入、`VmEngine`/`VmHost`/`Interpreter`、接口与回退 |
| 08 | [界面与用户流程](08-界面与用户流程.md) | 四区布局、事件接线、打开/保存/导出、运行控制、持久化 |
| 09 | [构建、运行与部署](09-构建、运行与部署.md) | 依赖、命令、脚本、CI、打包、常见问题 |
| 10 | [测试与自检](10-测试与自检.md) | 四项自检、Node 单测、CI 门禁、如何扩展 |
| 11 | [优化建议](11-优化建议.md) | 53 步完整实施路线：分 8 阶段，含位置/改法/验证/依赖与风险 |

## 架构一图速览

```mermaid
flowchart LR
    subgraph UI["表现层 C# / Avalonia"]
        MW[MainWindow]
        BC[BlockCanvas]
        PV[PaletteView]
        CV[CodeView]
        SV[StageView]
    end

    subgraph DOMAIN["领域层"]
        M[Models/Blocks]
        D[Blocks/BlockDefs]
        SS[Blocks/SampleScripts]
    end

    subgraph SERVICE["服务层"]
        CG[CodeGen/CodeGenerator]
        VM[Runtime/IVm]
        EF[Engine/EngineFactory]
    end

    subgraph ENG["执行引擎"]
        VME[Engine/VmEngine<br/>Jint 宿主]
        JS[Engine/engine.js<br/>TS 引擎打包产物]
        TS[engine/src/*.ts<br/>Runtime/Sequencer/Thread/Execute/Primitives]
        INT[Runtime/Interpreter<br/>C# 回退解释器]
    end

    MW --> BC & PV & CV & SV
    BC --> D & M
    CG --> M
    PV --> D
    VM --> EF
    EF --> VME
    EF -.回退.-> INT
    VME -->|EmbeddedResource| JS
    JS -.同源代码.-> TS
    VME -->|Host 回调| SV
    MW --> CG
    MW --> VM
```

## 代码规模（便于定位）

| 文件 | 行数级别 | 说明 |
|---|---|---|
| `JocherCard/Views/MainWindow.cs` | ~1117 | 界面骨架 + 全部交互编排（最大文件） |
| `JocherCard/CodeGen/CodeGenerator.cs` | ~623 | 四语言代码生成 |
| `JocherCard/Runtime/Interpreter.cs` | ~569 | C# 回退解释器 |
| `JocherCard/Rendering/BlockRenderer.cs` | ~576 | 测量/布局/绘制/吸附 |
| `JocherCard/Rendering/BlockCanvas.cs` | ~525 | 自研画布交互 |
| `JocherCard/Blocks/BlockDefs.cs` | ~479 | 39 个积木定义 |
| `engine/src/primitives.ts` | ~302 | 39 个原语执行语义 |
| `engine/src/sequencer.ts` | ~187 | 调度器 |
| `engine/src/thread.ts` | ~184 | 线程与栈帧 |

## 约定

- 文档中的源码链接均指向仓库相对路径（如 [`Models/Blocks.cs`](../JocherCard/Models/Blocks.cs)），请在仓库根目录下阅读。
- 「积木 / block」指用户拖拽的节点；「原语 / primitive」指该节点在引擎中的执行函数。
- 目标语言写作 C# / C++ / Java / Arduino；代码中枚举为 `TargetLanguage`。
- 文中的数量以源码为准：`BlockDefs.Map` 实际注册 **39** 个积木，`primitives.ts` 同样为 **39** 个原语（仓库 README 文案中的「45 个」为历史表述，详见 [优化建议](11-优化建议.md)）。
