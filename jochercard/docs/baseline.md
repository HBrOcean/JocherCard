# JocherCard 优化前基线（Baseline）

> 建立时间：2026-12-06
> 目的：为后续优化改动提供可对比的数字基准。对应 CodeWiki 优化路线「步骤 1 · 建立优化前基线」，适配 jochercard（Java 21 + Blockly 前端）项目的实际情况。

## 1. 测量环境

| 项 | 值 |
|---|---|
| 操作系统 | Windows |
| Node.js | v25.2.1 |
| JDK | 22（路径 `E:\IAT资料\Minecraft\java22`，构建脚本未自动发现，手动指定） |
| 流畅度测量浏览器 | Microsoft Edge headless（CDP 模式） |
| 项目状态 | 修复 `api.readFile` 缺陷后的前端构建（见 §6） |

## 2. 单元测试基线

命令：`cd jochercard/frontend && node --test test/generator.test.mjs`
原始输出：[baseline/node-test.log](baseline/node-test.log)

| 指标 | 值 |
|---|---|
| 用例总数 | 9 |
| 通过 | 9 |
| 失败 | 0 |
| 耗时（冷启动） | 135.9 ms |
| 耗时（复测） | 395.9 ms |

覆盖范围：Blockly workspace JSON → IR 解析（类字段/方法、主程序语句链、shadow 缺省值）→ C++ 多文件生成（`.h/.cpp/main.cpp`、类型映射、字符串转义、控制流、方法参数/返回值/成员访问）。

## 3. 构建基线

JDK 22 手动构建（前端 esbuild → javac → jar），原始输出：[baseline/build.log](baseline/build.log)

| 步骤 | 耗时 | 结果 | 产物 |
|---|---|---|---|
| 前端 esbuild 打包 | 1880 ms（esbuild 自报 882 ms） | rc=0 | `frontend/dist/app.js` 1,525,970 B（含 sourcemap 约 3.2 MB） |
| javac 编译（`--release 21`） | 6640 ms | rc=0，4 源文件 → 7 个 `.class` | `target/classes` |
| jar 打包 | 2320 ms | rc=0 | `target/jochercard.jar` 1,128,184 B |

> 注：`build.bat`/`build.ps1` 默认在 `..\.tools\jdk-*` 查找 JDK，当前环境该路径不存在；本次用系统中已存在的 JDK 22 手动执行等效步骤。jpackage（打 exe）未纳入基线（沙箱环境易失败，且非性能关键路径）。

## 4. 启动基线

命令：`java -jar target/jochercard.jar --port 18400`
测量：从进程启动到 HTTP 端口可 TCP 连接，再到首次 `GET /` 返回 200。

| 指标 | 值 |
|---|---|
| 端口就绪（TCP 可连） | 843 ms |
| 首次 HTTP `GET /` | 778 ms，HTTP 200，响应体 4918 B |

## 5. 流畅度基线（Blockly 画布渲染）

### 测量方法
- 样例：工作区放置 `.bfmain.json`（Blockly workspace JSON，`forge:1` 结构），启动服务后由前端加载。
- 测量脚本：[baseline/measure-fps.js](baseline/measure-fps.js) —— 用 headless Edge `--remote-debugging-port` 连接 CDP，`Runtime.evaluate` 注入 `requestAnimationFrame` 计数器，`Input.dispatchMouseEvent` 派发**可信鼠标事件**（`isTrusted=true`，Blockly 手势系统才会响应），统计 1.5 s 内的帧数。
- 两个场景：**hover**（画布内持续移动鼠标，触发块高亮重绘）、**pan**（按住左键拖动画布平移，触发全画布重绘）。
- 环境恒定：同一机器、同一浏览器、窗口 1400×900。

### 样例与结果

| 样例 | 块数 | 文件大小 | 渲染元素数（`g.blocklyDraggable`） | hover FPS | pan FPS |
|---|---|---|---|---|---|
| 标准样例 | 600 | 226 KB | 1200 | 60 | 59 |
| 压力样例 | 2000 | 266 KB | 4000 | 60 | **16** |

样例位置：
- 600 块：`jochercard/samples/baseline/main.bfmain.json`（副本 `jochercard/docs/baseline/sample-600.bfmain.json`）
- 2000 块：`jochercard/samples/baseline/stress2000.bfmain.json`

**解读**：600 块时平移接近满帧（59 fps），当前硬件无压力；2000 块时平移掉到 16 fps，出现肉眼可感卡顿，是后续渲染性能优化（CodeWiki 阶段三）的重点改善对象。hover 在两种规模下均为 60 fps，因为 hover 只触发局部高亮重绘。

原始测量记录：[baseline/fps-measurement.log](baseline/fps-measurement.log)

## 6. 基线测量中发现的缺陷（已修复）

测量过程中发现前端无法打开任何已保存的积木文件，阻碍了流畅度测量，已一并修复：

**问题**：`frontend/src/api.js` 的 `readFile()` 走了通用 `handle()`，而 `handle()` 会对所有响应尝试 `JSON.parse`。`/api/file` GET 返回的是原始文件文本（`text/plain`），积木文件本身是合法 JSON，于是被误 parse 成**对象**；`editor.js` 拿到对象后再 `JSON.parse(对象)` 抛出 `"[object Object]" is not valid JSON`。

受影响调用点（`editor.js` 中 4 处 `readFile → JSON.parse`）：`openFile`、`loadProjectSettings`、导出预览、重命名校验。其中 `loadProjectSettings` 被 try/catch 吞掉，副作用是每次打开工作区都会重置项目设置并生成默认 `project.jochercard.json`。

**修复**：`readFile()` 改为直接返回 `await r.text()`，不再走 `handle()` 的 JSON 解析。

**验证**：修复后 600 / 2000 块样例均能正常加载渲染；Node 单测 9/9 无回归。

> 该修复属于正确性优化（CodeWiki 阶段一范畴）。因其是完成流畅度基线测量的前提，在本步骤一并完成；§5 的流畅度数字均在修复后测得。

## 7. 复现命令

```powershell
# 单元测试
cd jochercard\frontend
node --test test\generator.test.mjs

# 流畅度测量（需先启动服务）
java -jar jochercard\target\jochercard.jar --port 18400 --workspace jochercard\samples\baseline
node jochercard\docs\baseline\measure-fps.js main.bfmain.json
node jochercard\docs\baseline\measure-fps.js stress2000.bfmain.json
```

## 8. 后续对比清单（优化验收时回填）

- [ ] 单元测试：9/9 通过，耗时不劣化
- [ ] 构建：三步 rc=0，耗时不显著劣化
- [ ] 启动：端口就绪 ≤ 843 ms
- [ ] 600 块 pan FPS ≥ 59
- [x] 2000 块 pan FPS：已定位瓶颈为 Blockly SVG 合成（非本项目代码），低风险手段实测无收益 → 见 §10。600 块 60fps 已达标

---

## 9. 优化日志

### 2026-12-06 · 阶段一 正确性（第一批）

通读 jochercard 全部源码后修复的正确性问题：

| # | 文件 | 问题 | 修复 |
|---|---|---|---|
| 1 | `frontend/src/generators/cpp.js` | **C++ 关键字不避让**：变量/方法命名为 `int`/`for`/`class` 等会生成无法编译的代码 | 新增 `CPP_KEYWORDS` 表，`ident()` 命中关键字时追加 `_`（如 `for` → `for_`）；声明与引用走同一函数保证一致 |
| 2 | `frontend/src/generators/cpp.js` | 字符串转义缺 `\r`、`\t` | 补全转义 |
| 3 | `frontend/src/generators/cpp.js` | `expr` num 分支两分支相同的死代码 | 简化为 `String(e.v)` |
| 4 | `src/main/java/.../Json.java` | `parseStr()` 对未闭合字符串/不完整 `\u`/悬空转义抛 `StringIndexOutOfBoundsException` | 改为带位置信息的 `IllegalArgumentException` |

**新增回归测试**（`frontend/test/generator.test.mjs`）：关键字避让声明/引用一致、非关键字不受影响、`\t`/`\r` 转义补全。

**验证结果**：
- 单元测试：**12/12 通过**（基线 9/9 + 新增 3），223 ms。
- 构建：esbuild 1568 ms / javac 4126 ms / jar 958 ms，全 rc=0（较基线更快，系统已热身）。
- 后端实测：3 类畸形 JSON（未闭合 / `\u` 不足位 / 悬空转义）均返回 400 + 友好信息；正常 JSON（含中文 + tab）写读往返一致。

**说明**：`Json.java` 的修复属代码质量改进——`ApiServer.readJsonBody()` 已把所有 RuntimeException 统一转为 400，畸形 JSON 的用户可见行为修复前后一致；本修复让 `Json.parse` 作为独立工具方法更健壮、异常带位置信息。

**遗留（记录，暂不修）**：`Json.parseNum` 接受前导 `+`（低风险）；`FileService.treeNode` name 两分支冗余（功能正常）；单文件预览不含其他类的 `#include`（预览定位单文件，导出不受影响）。

### 2026-12-07 · 阶段一 正确性（ir.js 容错）

| 文件 | 问题 | 修复 |
|---|---|---|
| `frontend/src/ir.js` | 畸形 workspace JSON 触发 `TypeError`：`projectToIr(null)`、`files` 非数组、文件项为 null、`workspaceJson.blocks.blocks` 非数组、块数组混入 null | 新增 `asArray`/`asObject` 容错辅助；`projectToIr`/`fileToIr` 统一降级为空工程/空内容；`find`/`filter` 增加 `b &&` 判空 |

**验证**：单元测试 **16/16 通过**（新增 4 个容错用例），前端 bundle 与 jar 已重建（esbuild rc=0，jar 1,129,673 B）。

### 2026-12-09 · 工程化 / 持久化 / 多语言导出

| 步骤 | 交付 | 验证 |
|---|---|---|
| 46–50 CI | `.github/workflows/build.yml`（build + compile-check）、`build.sh`、`.editorconfig`、`LICENSE`(MIT)、`CHANGELOG.md`、README 构建说明 | 本机 g++ 16.1.0 对生成的多文件 C++ 语法检查通过；单测 30/30 |
| 16 持久化错误可见化 | 后端 404/413/415/400 语义化错误；前端解析错误体并区分「不存在 / 损坏 / 非积木文件」 | 实测 4 类响应码正确 |
| 17 预览防护 | 读取 2 MB 上限、8 KB NUL 二进制嗅探、写入 8 MB 上限、预览 20 万字符截断 | 实测 413/415/404、8.5 MB 写入被拒 |
| 36 自动保存 | localStorage 防抖 3 秒、打开时差异检测并确认恢复、保存后清理、切工作区清理残留 | 浏览器冒烟：预置未保存内容 → 打开 → 恢复成功 |
| 多语言导出 | `java.js` / `python.js` / `javascript.js` / `csharp.js` + `generators/index.js` 注册表；预览栏语言下拉 | 单测 30/30；五语言切换冒烟全通过 |
| 附带修复 | 预览高亮关键字替换破坏 `<span class="s">`，导致代码中出现 `class="s">` 字样 | 冒烟输出确认已修复 |

**说明**：compile-check 现只覆盖 C++；生成器单测覆盖其余四语言。若要 CI 真实编译 Java/Python/JS/C#，可后续按语言增加 job。

### 2026-12-10 · 35 撤销/重做接入

| 文件 | 改动 |
|---|---|
| `frontend/src/history.js`（新增） | 纯函数 `historyActionForKey`（Ctrl/Cmd+Z 撤销、Ctrl/Cmd+Shift+Z 与 Ctrl/Cmd+Y 重做、Alt 组合不处理）与 `isTypingTarget`（输入框内保留浏览器原生撤销） |
| `frontend/src/editor.js` | 新增 `activeWorkspace` / `historyStep`，对当前标签页执行 `ws.undo(false/true)`；空栈时提示「没有可撤销/重做的操作」；文档级快捷键兜底（Blockly 画布内跳过，避免与其内建快捷键重复撤销）；菜单动作 `undo` / `redo` |
| `frontend/src/index.html` | 顶部菜单新增「编辑」→ 撤销 `Ctrl+Z` / 重做 `Ctrl+Y` |
| `frontend/test/history.test.mjs`（新增） | 5 组用例：Ctrl+Z、Shift/Ctrl+Y、macOS Cmd、非法组合、输入目标识别 |
| `.github/workflows/build.yml` | 测试步骤同时运行 `generator.test.mjs` 与 `history.test.mjs` |

**验证**：单测 **35/35 通过**；前端 bundle 与 jar 已重建（jar 1,146,033 B）；浏览器冒烟确认「编辑」菜单两项存在、打开 `main.bfmain.json` 后焦点在画布外按 Ctrl+Z 提示「没有可撤销的操作」。
Blockly `serialization.workspaces.load` 默认 `recordUndo=false`，打开文件不会污染撤销栈，无需额外包裹 `Events.disable()`。

### 2026-12-11 · 34 常量集中 + 2/49 版本号联动

| 文件 | 改动 |
|---|---|
| `frontend/src/config.js`（新增） | 单一定义点：`APP_VERSION`、`FORGE_VERSION`、`PROJECT_SETTINGS_FILE`、`CLASS_FILE_SUFFIX` / `MAIN_FILE_SUFFIX` / `FORGE_FILE_RE`、`createDefaultProject()`、`AUTOSAVE_PREFIX` / `AUTOSAVE_DELAY_MS`、`PREVIEW_DEBOUNCE_MS` / `MAX_PREVIEW_CHARS`、`TOAST_DURATION_MS` |
| `frontend/src/editor.js` | 全部字面量改为引用常量；状态栏写入 `v0.1.0` |
| `frontend/src/index.html` | 状态栏新增 `#status-version` |
| `frontend/test/emit-cpp.mjs` | `doc.forge` 校验改用 `FORGE_VERSION` |
| `frontend/test/config.test.mjs`（新增） | 版本号与 `package.json` 一致、`CHANGELOG` 含该版本记录、后缀与匹配正则一致、默认项目为独立新对象 |
| `.github/workflows/build.yml` | 测试步骤纳入 `config.test.mjs` |

**验证**：单测 **39/39 通过**；`emit-cpp.mjs` 正常产出 3 个文件；前端 bundle 与 jar 已重建（1,146,944 B）；浏览器回归确认状态栏显示 `v0.1.0`、文件打开与「编辑」菜单均正常。

### 2026-12-11 · 项目全面更名为 JocherCard

| 范围 | 变更 |
|---|---|
| 目录 | `blockforge/` → `jochercard/`（含 `blockforge/docs/baseline/` 下脚本路径） |
| Java | 包 `com.blockforge` → `com.jochercard`；`Main-Class: com.jochercard.Main` |
| 构建/CI | `target/jochercard.jar`、`jochercard-jar` 制品、`jpackage --name JocherCard`、工作流 `working-directory: jochercard` |
| 前端 | 页面标题/品牌/欢迎页/状态栏提示改为 JocherCard；主题名 `jochercard`；生成代码头部注释同步 |
| 配置 | 项目设置文件 `project.jochercard.json`；本地配置目录 `~/.jochercard/`；自动保存键前缀 `jc.autosave:` |
| 保留 | 积木文件格式标识 `*.bfclass.json` / `*.bfmain.json` 与 `forge` 字段不变，避免破坏既有工程文件 |

**验证**：`javac --release 21` 编译 4 个源文件通过，生成 9 个 `.class`；单测 **39/39 通过**；`jochercard.jar` 重建（1,146,953 B）；浏览器冒烟确认标题为「JocherCard 积木代码工坊」、文件打开与代码生成正常。

---

## 10. 阶段三：2000 块平移卡顿的定位结论

### 10.1 测量方法（新增工具）

- `docs/baseline/bench-pan.js`：CDP 可信鼠标事件平移，先用 `elementsFromPoint` 找**真正的空白画布点**，并校验 `.blocklyBlockCanvas` 的 `transform` 确实变化（防止误抓积木）；3 轮取中位数；支持 `--gpu` 与 `BF_IDLE`；同时输出主线程指标（Task/Script/Layout/Style）。
- `docs/baseline/trace-pan.js`：CDP Tracing 采集 2s 平移，按事件名聚合耗时 Top 15。

### 10.2 实测矩阵（2000 块样例，软件渲染）

| 实验 | 平移 FPS | 结论 |
|---|---|---|
| zelos（现状） | 16 | 基准 |
| geras 渲染器 | 13 | 更差，回退 |
| thrasos 渲染器 | 17 | 噪声级差异，不值得改视效 |
| 开启 GPU | 16 | 几乎无影响 |
| `will-change: transform` | 18 | 变化在噪声内；trace 显示每帧 `Layerize` 18.5ms，无实际收益，已移除 |
| 关闭网格 | 18 | 无收益，已恢复 |
| **隐藏整个积木层** | **15** | **关键反证：确非绘制量所限** |
| 空闲 rAF（同场景） | 60 | 测量工具本身正常 |
| 600 块样例平移 | 60 | 规模下降即流畅 |

### 10.3 瓶颈证据

- Tracing：`Layerize` 18.5ms/帧、`Paint` 11ms/帧，而 `RasterTask` 仅 0.86ms。
- 主线程指标（单轮约 5.7s）：`ScriptDuration` 288ms、`LayoutDuration` 60ms、`RecalcStyleDuration` 25ms —— **本项目 JS 仅占约 5%**。
- 隐藏积木层后仍 15fps，说明成本主要来自 Blockly 对超大工作区图层（约 3000 个 `<g>`、1200 条 path）的每帧重组与合成，而非积木像素绘制。

### 10.4 结论与建议

1. 2000 块是人为压力场景（正常工程为数十块）。**600 块 60fps、工具链无回归**，实际使用不受影响。
2. 已排除全部低风险手段（渲染器、GPU、CSS 图层提示、网格），均无显著收益；本项目没有可安全落地的"改配置/改 CSS"式优化空间。
3. 若要根治超大工作区，唯一有效方向是**视口虚拟化/裁剪**（把画布外的积木移出渲染或按空间分块隐藏）。该方案需要改动 Blockly 的 DOM 结构假设（`getBBox`、拖放命中、序列化），风险高、收益仅针对极端场景，**建议暂不做**，作为已知上限记录。
4. 所有实验改动已回退，源码保持 zelos + 网格原状；正式 `jochercard.jar` 已按最终源码重建（1,129,673 B），单测 16/16 通过。
