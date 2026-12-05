# 06 · 执行引擎（TypeScript）

> 源码目录：[`engine/src/`](../engine/src)　打包产物：[`engine/dist/engine.js`](../engine/dist/engine.js)、[`JocherCard/Engine/engine.js`](../JocherCard/Engine/engine.js)

执行引擎按 **scratch-vm** 的执行模型重写，目标是让「循环/等待/函数调用」的时序符合直觉，同时保持执行期零递归、低分配。整个引擎最终被 esbuild 打成单文件 IIFE（全局名 `JCEngine`），由 C# 的 Jint 在进程内加载。

## 1. 源码地图

| 文件 | 职责 | 关键导出 |
|---|---|---|
| [`ir.ts`](../engine/src/ir.ts) | 积木 IR 类型、表达式/帽子 opcode 集合 | `RawBlock`、`RawScript`、`CBlock`、`EXPR_OPCODES`、`HAT_OPCODES` |
| [`container.ts`](../engine/src/container.ts) | 树 → 扁平 id 指针表；函数定义收集 | `compile`、`BlockContainer`、`ProcedureDef` |
| [`thread.ts`](../engine/src/thread.ts) | 线程与栈帧、状态常量、对象池 | `Thread`、`StackFrame`、`STATUS_*` |
| [`sequencer.ts`](../engine/src/sequencer.ts) | 调度、时间预算、warp、循环回弹、分支/函数跳转 | `Sequencer` |
| [`execute.ts`](../engine/src/execute.ts) | 把块 + 表达式子树压平成 `_ops` 并执行 | `BlockCached`、`BlockUtility`、`execute` |
| [`primitives.ts`](../engine/src/primitives.ts) | 39 个 opcode 的执行语义 | `createPrimitives` |
| [`cast.ts`](../engine/src/cast.ts) | 宽松类型转换 | `toNumber`、`toString`、`toBoolean` |
| [`runtime.ts`](../engine/src/runtime.ts) | 引擎状态总控、Host 接口 | `Runtime`、`Host` |
| [`engine.ts`](../engine/src/engine.ts) | 对外门面（闭包，便于 Jint 调用） | `createEngine` |

## 2. 对外 API

`createEngine(host)` 返回 9 个方法（[engine.ts#L13](../engine/src/engine.ts#L13)）：

| 方法 | 作用 | C# 侧调用 |
|---|---|---|
| `load(json)` | 解析 C# 传来的积木树 JSON，编译并装载 | `VmEngine.Load` |
| `start()` | 为每个 `main_entry` 起线程（相当于点绿旗），返回线程数 | `VmEngine.Start` |
| `tick(nowMs)` | 驱动一帧；`true` 表示还在跑 | `VmEngine.Tick` |
| `stepOnce(nowMs)` | 本帧只执行一个积木 | `VmEngine.StepOnce` |
| `stop()` | 停止全部线程 | `VmEngine.Stop/Reset` |
| `getVar(name)` | 读取变量 | `GetNumberVar/GetVarText` |
| `getVarNames()` | 变量名列表 | （预留） |
| `stats()` | `{ticks, blocks, threads, vars, arrays}` | `VmEngine.Stats` |
| `activeBlockId()` | 当前执行块 id（UI 高亮用） | （预留，未接线） |

> 用闭包而非 class 是刻意的：Jint 跨语言调用时不需要正确绑定 `this`。

## 3. 编译：树 → 扁平 id 表

```mermaid
flowchart LR
    A["RawScript.stacks"] --> B["compileChain"]
    B --> C["compileBlock 递归"]
    C --> D["BlockMap: id → CBlock"]
    C --> E["CBlock.next / branch1 / branch2<br/>全是 id 指针"]
    D --> F["扫描 func_def → procedures"]
    A --> G["scripts: 每条链头 id"]
```

`compile`（[container.ts#L89](../engine/src/container.ts#L89)）：

1. 跳过 `detached` 的链（浮动块不执行）；
2. `compileChain` 把同一列表的相邻块用 `next` 串起来；
3. `compileBlock` 递归编译 `inputs`，并把 `body/else` 编成 `branch1/branch2`；
4. 扫描所有块，把 `func_def` 收进 `procedures`（名字、参数名、默认值、bodyId、blockId）。

`BlockContainer`（[L124](../engine/src/container.ts#L124)）提供 `getBlock/getNextBlock/getBranch/getProcedureDefinition/scriptsByOpcode`，与 scratch-vm 的 Blocks 类同构。

参数解析 `parseParams`（[L74](../engine/src/container.ts#L74)）：`"int a, double b"` → `["a","b"]`，默认值统一 `"0"`。

## 4. Thread / StackFrame

### 4.1 状态机

| 常量 | 值 | 含义 |
|---|---|---|
| `STATUS_RUNNING` | 0 | 可继续执行 |
| `STATUS_PROMISE_WAIT` | 1 | 等待 Promise（本引擎未使用，预留异步） |
| `STATUS_YIELD` | 2 | 让出本帧，下一帧继续 |
| `STATUS_YIELD_TICK` | 3 | 让出到下一 tick |
| `STATUS_DONE` | 4 | 线程结束 |

### 4.2 `Thread`（[thread.ts#L68](../engine/src/thread.ts#L68)）

- `stack: (string|null)[]`：当前执行路径的块 id 栈；
- `stackFrames: StackFrame[]`：与 `stack` 对应的帧（循环/函数上下文）；
- `pushStack/popStack/peekStack`、`peekStackFrame/peekParentStackFrame`；
- `goToNextBlock()`：用 `next` 指针前进；
- `stopThisScript()`：弹到最近的 `func_call` 为止（stop this script 语义）；
- `isRecursiveCall()`：向上 5 层内查同名函数调用；
- `pushReportedValue/initParams/pushParam/getParam`。

### 4.3 `StackFrame`（[L22](../engine/src/thread.ts#L22)）

- `isLoop`：这一帧是循环体；
- `isProcedure`：这一帧是函数体（`return` 的弹栈边界）；
- `warpMode`：warp（不按帧让出）；
- `params`：函数形参；
- `executionContext`：循环块自己的小仓库（`cur/to/timer/duration` 等）。

**对象池**：`StackFrame.create/release` 用 `freeList`（上限 256）复用，避免每层循环都 `new`。

## 5. 调度器 `Sequencer`

### 5.1 每帧预算

`stepThreads`（[sequencer.ts#L24](../engine/src/sequencer.ts#L24)）：

```text
WORK_TIME = 0.75 × currentStepTime   // currentStepTime = 1000/60 ≈ 16.7ms
while 线程非空 && active>0 && passes<8
      && wallNow()-start < WORK_TIME
      && (turbo || !redrawRequested)
      && !stopRequested && !halt:
    遍历所有线程 → stepThread
    压缩掉空栈/DONE 的线程
```

- `MAX_PASSES = 8`：防止宿主时钟不前进时死循环；
- `redrawRequested`：有绘制请求时提前让出，保证画面流畅；
- `stopRequested/halt`：停止/单步预算触发。

### 5.2 `stepThread`

执行当前块 → 记录 `blockGlowInFrame` → 处理状态：

- `YIELD`：重置为 `RUNNING`；warp 且未超过 `WARP_TIME(500ms)` 则**立刻重跑**，否则返回；
- `YIELD_TICK`：直接返回；
- 未发生跳转（`peekStack` 未变）→ `goToNextBlock()`；
- 当前栈空时连续弹栈；若遇到 `isLoop` 帧，**本帧到此为止**（除非 warp 超时），下一帧再回到循环块判断。

> 这就是「循环每帧最多转一圈」的来源：循环体执行完会回弹到循环块并让出。

### 5.3 分支与函数

- `stepToBranch(thread, branchNum, isLoop)`：取 `branch1/branch2`，标记当前帧 `isLoop`，压栈；
- `stepToProcedure(thread, name, args)`：查定义 → 压函数体 id → 新帧 `isProcedure=true`、写入 `params`；递归调用且非 warp 时 `YIELD`，避免一帧打爆栈。

## 6. 执行：扁平化 `execute`

### 6.1 `BlockCached`（[execute.ts#L13](../engine/src/execute.ts#L13)）

为每个 `CBlock` 构建一次执行缓存：

- `args`：静态 `fields + nums` 直接落入；
- `ops`：深度优先展开输入子表达式，**子表达式在前、本块最后**；
- 纯字面量（`num_lit/text_lit`）直接把值写进父参数，执行期不必再跑；
- `parentKey/parentValues`：子表达式结果写回父块的哪个 key。

缓存存放在 `WeakMap<CBlock, BlockCached>`，编译产物重建后自动回收。

### 6.2 `execute`（[L134](../engine/src/execute.ts#L134)）

```text
for op in ops:
    ret = primitive(op.args, util)
    if 非最后一项:
        把 ret 写回父参数；若线程状态 != RUNNING 立即返回
    else:
        若 PROMISE_WAIT 返回
        若 ret !== undefined 且在线程栈顶 → pushReportedValue(ret)
        单步预算 blockBudget--（<=0 → YIELD_TICK + halt）
```

执行期不递归、不分配闭包，只有固定 `args` 与 `ops` 复用。

### 6.3 `BlockUtility`（[L68](../engine/src/execute.ts#L68)）

原语可用的上下文：

| 成员 | 作用 |
|---|---|
| `target/runtime/thread` | 当前目标、运行时、线程 |
| `stackFrame` | 当前循环帧的 `executionContext`（懒初始化） |
| `yield()/yieldTick()` | 设置状态 |
| `startBranch(n, isLoop)` | 进入分支 |
| `startProcedure(name, args)` | 调用函数 |
| `stopThisScript()/stopAll()` | 停止当前脚本/全部 |
| `stackTimerNeedsInit/startStackTimer/stackTimerFinished/now` | `delay` 计时 |

## 7. 原语语义（39 个）

> 完整表见 [`primitives.ts`](../engine/src/primitives.ts)；这里按行为分类说明。

### 7.1 结构与变量

- `main_entry` / `func_def`：空操作（线程从 hat 起跑；函数体由 `stepToProcedure` 进入）。
- `var_decl`：`setVar(name, init ?? 0)`（不区分声明）。
- `var_set` / `var_add` / `var_get`。

### 7.2 输入输出

- `println` 与 `print` 在引擎里都调用 `host.print(text)`，**舞台侧每行一条输出**（不区分换行，见优化步骤 13）。
- `read_line` 返回 `host.readLine()`；当前 `VmHost.readLine()` 恒为 `""`（见优化步骤 12）。

### 7.3 条件 / 循环

| 原语 | 行为 |
|---|---|
| `if` | `cond` 为真 → `startBranch(1,false)` |
| `if_else` | 真 → branch1，假 → branch2 |
| `for` | 首次记录 `ctx.cur/ctx.to`；之后每轮 `cur+1`；`cur<to` 时写变量并 `startBranch(1,true)` |
| `while` | `cond` 为真 → `startBranch(1,true)` |
| `break` | 弹栈到最近的 `isLoop` 帧，跳到循环块 `next`，`yield` |
| `continue` | 弹到循环块本身（保留），`yield`；下一帧重新判断 |

### 7.4 运算

`arith`（`+ - * / %`，除零返回 0）、`cmp`（返回 1/0）、`logic`、`logic_not`、`math_fn`、`random_int`（`[min,max)`）、`cast_int`（`Math.trunc`）、`num_lit`、`text_lit`。

### 7.5 数组

`array_decl`（补 0 的 JS 数组）、`array_set`（越界忽略）、`array_get`（越界返回 0）、`array_len`。

### 7.6 函数

- `func_call`：把 `args` 文本按逗号切分；纯数字转 `Number`，否则按变量名取值；`startProcedure`。
- `return`：弹到最近的 `isProcedure` 帧（含），`pushReportedValue(value)`，`yield`。

### 7.7 硬件

`pin_mode`（打印）、`digital_write`（`host.ledWrite` + 打印）、`analog_write`（clamp 0–255 + 打印）、`delay_ms`（见下）。

### 7.8 绘图

`turtle_forward/right/pen/color/clear` 全部委托 `host`，并在需要重绘时 `runtime.requestRedraw()`。

## 8. 关键时序语义

### 8.1 `delay(ms)`：基于栈帧计时器，不忙等

```text
首次执行：stackTimerNeedsInit() → startStackTimer(ms) → yield
后续每帧：stackTimerFinished() ?
    否 → yield（本帧结束）
    是 → 本块完成，继续下一块
```

计时器存在当前循环帧的 `executionContext`，因此 `while + delay` 不会阻塞 UI，也不会在一帧里空转。

### 8.2 `for`：循环回弹

```mermaid
sequenceDiagram
    participant Seq as Sequencer
    participant For as for 原语
    participant Body as 循环体
    Note over Seq: 帧 A (isLoop=true)
    Seq->>For: 执行 for（初始化 cur/to）
    For->>Seq: startBranch(1,true) 压入 body
    Seq->>Body: 逐块执行
    Note over Seq: 帧 B 结束，弹出
    Note over Seq: 遇到帧 A.isLoop → 本帧 return
    Note over Seq: 下一帧：回到 for 块
    Seq->>For: cur++；cur<to?
    For->>Seq: 再次压入 body
```

因此一个 4 次的 `for` 至少跨 4 帧完成（除非 warp/turbo），这正是 Scratch 的观感。

### 8.3 单步

`tick` 中 `blockBudget = singleStepMode ? 1 : Infinity`，执行完一个命令块后预算归零 → `YIELD_TICK + halt`，本帧立即结束。C# 的「单步」按钮调用 `stepOnce`。

## 9. Runtime 总控

`Runtime`（[runtime.ts#L25](../engine/src/runtime.ts#L25)）：

| 状态 | 说明 |
|---|---|
| `container/target` | 编译结果与执行目标 |
| `threads` | 活跃线程 |
| `vars/arrays` | 变量与数组存储（`Map`） |
| `currentStepTime/currentMSecs` | 帧长与外部时钟 |
| `redrawRequested/turboMode/stopRequested` | 调度开关 |
| `blockBudget/singleStepMode/halt` | 单步支持 |
| `blocksExecuted/ticks` | 诊断计数 |

- `load(compiled)`：停线程、重建 `BlockContainer`、清空变量/数组/计数；
- `startScripts()`：为每个 `main_entry` 起线程；没有 hat 时退化执行所有顶层链；
- `step(nowMs)`：`currentMSecs=nowMs`，清 `redrawRequested`，`ticks++`，跑 `stepThreads`，复位 `halt/blockBudget`；
- `running`：`!stopRequested && 存在非空线程栈`；
- `wallNow()`：`Date.now()`（真实时间，仅用于预算，不能用外部 `nowMs`）。

## 10. 边界与已知限制

| 限制 | 说明 |
|---|---|
| 异步 | `STATUS_PROMISE_WAIT` 预留但无原语使用 |
| `readLine` | Host 恒返回空字符串，交互式输入不可用 |
| 返回值 | `func_call` 是语句块，`return` 的值未作为表达式回传，也无函数返回值积木 |
| 输出 | `print` 与 `println` 在舞台侧都按行输出，不保留「不换行」语义 |
| 数组 | 动态 JS 数组，越界静默；无类型约束 |
| 作用域 | 变量全局平铺，函数参数在帧内，但循环变量写回全局 |
| 诊断 | `activeBlockId()` 已提供但 UI 未消费，执行高亮尚未接线 |
| 时间单位 | `delay` 基于传入的 `nowMs`（C# Stopwatch），Jint 内不直接用系统时钟 |

这些点与 [优化建议](11-优化建议.md) 的步骤一一对应。
