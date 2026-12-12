# 06 · 执行引擎（TypeScript）

> 源码：`engine/src/`；产物：`engine/dist/engine.js`、`JocherCard/Engine/engine.js`

引擎按 scratch-vm 模型实现，目标是循环/等待/函数调用时序符合直觉，执行期零递归、低分配。esbuild 打成单文件 IIFE（全局 `JCEngine`），由 Jint 加载。

## 1. 源码地图

| 文件 | 职责 | 关键导出 |
|---|---|---|
| `ir.ts` | IR 类型、hat/expr opcode 集合 | `RawBlock/RawScript/CBlock/EXPR_OPCODES/HAT_OPCODES` |
| `container.ts` | 树 → 扁平 id 表；函数收集 | `compile/BlockContainer/ProcedureDef` |
| `thread.ts` | 线程、栈帧、状态、对象池 | `Thread/StackFrame/STATUS_*` |
| `sequencer.ts` | 调度、预算、warp、回弹、跳转 | `Sequencer` |
| `execute.ts` | 扁平 ops 执行 | `BlockCached/BlockUtility/execute` |
| `primitives.ts` | 39 个 opcode 语义 | `createPrimitives` |
| `cast.ts` | 宽松转换 | `toNumber/toString/toBoolean` |
| `runtime.ts` | 状态总控、Host 接口 | `Runtime/Host` |
| `engine.ts` | 对外门面 | `createEngine` |

## 2. 对外 API

`createEngine(host)` 返回 9 个方法：

| 方法 | 作用 | C# 调用 |
|---|---|---|
| `load(json)` | 解析积木树，编译装载 | `VmEngine.Load` |
| `start()` | 为每个 `main_entry` 起线程 | `Start` |
| `tick(nowMs)` | 驱动一帧，返回是否还在跑 | `Tick` |
| `stepOnce(nowMs)` | 本帧只执行一个积木 | `StepOnce` |
| `stop()` | 停止全部线程 | `Stop/Reset` |
| `getVar(name)` | 读变量 | `GetNumberVar/GetVarText` |
| `getVarNames()` | 变量名列表 | 预留 |
| `stats()` | ticks/blocks/threads/vars/arrays | `Stats` |
| `activeBlockId()` | 当前执行块 id | 预留未接线 |

闭包实现是为了 Jint 调用时无需绑定 `this`。

## 3. 编译

```mermaid
flowchart LR
    A[RawScript.stacks] --> B[compileChain]
    B --> C[compileBlock 递归]
    C --> D[BlockMap id→CBlock]
    C --> E[next/branch1/branch2 均为 id]
    D --> F[扫描 func_def → procedures]
```

`compile`：跳过 `detached` 链 → 相邻块用 `next` 串起 → 递归编译 `inputs` 并把 `body/else` 编为 `branch1/branch2` → 收集 `func_def`。

`BlockContainer` 提供 `getBlock/getNextBlock/getBranch/getProcedureDefinition/scriptsByOpcode`。`parseParams` 把 `"int a, double b"` 解析为 `["a","b"]`，默认值 `"0"`。

## 4. Thread / StackFrame

### 4.1 状态

| 常量 | 值 | 含义 |
|---|---|---|
| `STATUS_RUNNING` | 0 | 可继续 |
| `STATUS_PROMISE_WAIT` | 1 | 等待 Promise（预留） |
| `STATUS_YIELD` | 2 | 让出本帧 |
| `STATUS_YIELD_TICK` | 3 | 让出到下一 tick |
| `STATUS_DONE` | 4 | 结束 |

### 4.2 `Thread`（L68）

- `stack: (string|null)[]` 与 `stackFrames: StackFrame[]` 同步；
- `pushStack/popStack/peekStack/peekStackFrame/peekParentStackFrame`；
- `goToNextBlock()` 沿 `next` 前进；
- `stopThisScript()` 弹到最近 `func_call`；
- `isRecursiveCall()` 查 5 层内同名调用；
- `pushReportedValue/initParams/pushParam/getParam`。

### 4.3 `StackFrame`（L22）

`isLoop`、`isProcedure`、`warpMode`、`params`、`executionContext`（循环的 `cur/to/timer` 等）。通过 `freeList`（上限 256）对象池复用。

## 5. 调度器 `Sequencer`

### 5.1 每帧预算

```text
WORK_TIME = 0.75 × currentStepTime   // 1000/60 ≈ 16.7ms
while 有线程 && active>0 && passes<8
      && wallNow()-start < WORK_TIME
      && (turbo || !redrawRequested)
      && !stopRequested && !halt:
    遍历线程 stepThread；压缩空栈/DONE 线程
```

`MAX_PASSES=8` 防宿主时钟不前进时死循环；`redrawRequested` 提前让出保证画面。

### 5.2 `stepThread`

- `YIELD` → `RUNNING`；warp 且未超 `WARP_TIME(500ms)` 立刻重跑，否则返回；
- `YIELD_TICK` → 返回；
- 未跳转 → `goToNextBlock()`；
- 栈空连续弹栈，遇到 `isLoop` 帧本帧结束（除非 warp 超时）。

这就是「循环每帧最多转一圈」。

### 5.3 分支与函数

- `stepToBranch(branchNum, isLoop)`：取 `branch1/2`，标记当前帧 `isLoop`，压栈；
- `stepToProcedure(name, args)`：查定义，压函数体，新帧 `isProcedure`、写 `params`；递归且非 warp 时 `YIELD`。

## 6. 执行

### 6.1 `BlockCached`（L13）

- `args`：静态字段与 nums；
- `ops`：深度优先展开输入，子表达式在前、本块最后；
- 字面量直接写父参数；
- `parentKey/parentValues` 决定结果回写位置。

缓存存于 `WeakMap<CBlock, BlockCached>`，编译产物重建后自动回收。

### 6.2 `execute`（L134）

```text
for op in ops:
    ret = primitive(op.args, util)
    非最后一项：回写父参数；线程状态非 RUNNING 立即返回
    最后一项：PROMISE_WAIT 返回；ret 有值且栈顶则 pushReportedValue
              单步预算递减，<=0 → YIELD_TICK + halt
```

### 6.3 `BlockUtility`（L68）

提供 `target/runtime/thread`、`stackFrame`、`yield/yieldTick`、`startBranch/startProcedure`、`stopThisScript/stopAll`、`stackTimerNeedsInit/startStackTimer/stackTimerFinished/now`。

## 7. 原语（39）

- 结构：`main_entry/func_def` 空操作；`var_decl/set/add/get`。
- I/O：`println` 与 `print` 都调用 `host.print`（按行，见优化步骤 13）；`read_line` 返回 `host.readLine()`（恒空，见步骤 12）。
- 条件/循环：`if`、`if_else`、`for`（`cur<to` 压 body）、`while`、`break`（弹到最近 loop 并跳 next）、`continue`（弹到 loop 再 yield）。
- 运算：`arith`（除零返回 0）、`cmp`、`logic`、`logic_not`、`math_fn`、`random_int`（`[min,max)`）、`cast_int`、字面量。
- 数组：`array_decl/set/get/len`（越界静默）。
- 函数：`func_call` 按逗号切参（数字或变量名）；`return` 弹到 `isProcedure` 并 `pushReportedValue`。
- 硬件：`pin_mode/digital_write/analog_write/delay_ms`。
- 绘图：全部委托 host，需要时 `requestRedraw`。

## 8. 关键时序

### 8.1 `delay` 不忙等

```text
首次：stackTimerNeedsInit → startStackTimer(ms) → yield
之后：stackTimerFinished? 否 → yield；是 → 继续下一块
```

计时器存于当前循环帧 `executionContext`，`while + delay` 不阻塞 UI。

### 8.2 `for` 回弹

```mermaid
sequenceDiagram
    participant Seq as Sequencer
    participant For as for
    participant Body as 循环体
    Seq->>For: 初始化 cur/to
    For->>Seq: startBranch(1,true)
    Seq->>Body: 逐块执行
    Note over Seq: body 帧结束；遇 isLoop 帧 → 本帧 return
    Note over Seq: 下一帧回到 for
    Seq->>For: cur++；cur<to? 再压 body
```

4 次循环至少跨 4 帧，符合 Scratch 观感。

### 8.3 单步

`blockBudget = singleStepMode ? 1 : Infinity`，执行完一个命令块即 `YIELD_TICK + halt`。

## 9. Runtime

`Runtime` 持有 `container/target/threads/vars/arrays/currentMSecs/redrawRequested/turboMode/stopRequested/blockBudget/singleStepMode/halt/blocksExecuted/ticks`。

- `load` 停线程、重建容器、清变量与计数；
- `startScripts` 为每个 `main_entry` 起线程，无 hat 时执行全部顶层链；
- `step` 更新时钟与计数、跑调度、复位 halt/budget；
- `running = !stopRequested && 存在非空栈`；
- `wallNow()` 用 `Date.now()`，仅用于预算。

## 10. 已知限制

| 限制 | 说明 |
|---|---|
| 异步 | `PROMISE_WAIT` 未使用 |
| readLine | 恒空 |
| 返回值 | `func_call` 无返回值 |
| 输出 | `print/println` 舞台都按行 |
| 数组 | 动态 JS 数组，越界静默 |
| 作用域 | 变量全局平铺 |
| 诊断 | `activeBlockId` 未接线 |
| 时钟 | `delay` 依赖传入 `nowMs` |

对应优化步骤见 [11-优化建议](11-优化建议.md)。
