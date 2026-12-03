# 07 · C# 宿主与双引擎

> 相关源码：[`Runtime/IVm.cs`](../JocherCard/Runtime/IVm.cs)、[`Runtime/Interpreter.cs`](../JocherCard/Runtime/Interpreter.cs)、[`Engine/VmEngine.cs`](../JocherCard/Engine/VmEngine.cs)、[`Engine/VmHost.cs`](../JocherCard/Engine/VmHost.cs)、[`Engine/EngineFactory.cs`](../JocherCard/Engine/EngineFactory.cs)

C# 侧只认识 `IVm` 这一组方法。默认实现 `VmEngine` 通过 Jint 运行 TypeScript 引擎；`Interpreter` 是纯 C# 回退实现。两者共享同一个 `RunState` 数据契约。

## 1. 统一接口 `IVm`

```csharp
public interface IVm
{
    RunState State { get; }
    bool IsRunning { get; }
    bool IsPaused { get; }
    bool SingleStep { get; set; }

    event Action<string>? Printed;

    void Load(Script? script);
    void Start();
    void Pause();
    void Resume();
    void Reset();
    void Tick(long nowMs);
    void StepOnce(long nowMs);
    void Stop();
}
```

`RunState`（[Interpreter.cs#L16](../JocherCard/Runtime/Interpreter.cs#L16)）是舞台与引擎之间唯一的数据契约：

| 字段 | 含义 |
|---|---|
| `X/Y/Dir` | 海龟位置与朝向（度） |
| `Pen/Color` | 是否落笔、画笔颜色名 |
| `Trail` | `List<TrailSegment>` 轨迹段（上限 4000） |
| `Leds` | `int[16]` LED 亮度（0–255） |
| `Vars/Arrays` | 变量与数组（C# 解释器使用；TS 引擎内部另有 Map） |
| `Output` | 控制台输出行（上限 800） |

> 注意：TS 引擎的变量存在 JS 侧 `Runtime.vars`，`VmEngine.State.Vars` 不会被填充；读取变量要走 `GetNumberVar/GetVarText`（自检即如此）。

## 2. `VmEngine`：Jint 宿主

### 2.1 初始化（[VmEngine.cs#L56](../JocherCard/Engine/VmEngine.cs#L56)）

```text
VmHost(new RunState())
Jint.Engine(opt => opt.LimitRecursion(1000).TimeoutInterval(2s).Strict(false))
读取嵌入资源 "JocherCard.Engine.engine.js" → Execute  ← 计时得 BootMs
SetValue("__host", _host)
Execute("var __engine = JCEngine.createEngine(__host);")
缓存 load/start/tick/stepOnce/stop/getVar/stats 等 JS 函数指针
```

- 嵌入资源在 `.csproj` 中声明：`<EmbeddedResource Include="Engine\engine.js" LogicalName="JocherCard.Engine.engine.js" />`。
- `LimitRecursion(1000)` 限制 JS 递归；`TimeoutInterval(2s)` 防止单次调用长时间占用。
- `Version => "ts-1.0.0"`，`BootMs` 用于状态栏与自检报告。

### 2.2 数据交换

- `Load(script)`：`Stop()` → `State.ResetAll()` → 用 `JsonNamingPolicy.CamelCase` 序列化 `Script` → `engine.load(json)`。
- 为什么 camelCase：TS `RawScript` 的字段是 `stacks/inputs/body/else/detached`，与 C# 的 PascalCase 属性需策略对齐。
- `Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping`：保证中文（如 `"四条边画完了"`）不被转义。
- 变量读取：`getVar(name)` 返回 JS 值，C# 侧判断 `IsNumber()` 后取数。

### 2.3 生命周期映射

| C# 方法 | JS 调用 | 说明 |
|---|---|---|
| `Load` | `load(json)` | 重建编译结果、清空变量 |
| `Start` | `start()` | 为每个 `main_entry` 起线程 |
| `Tick(nowMs)` | `tick(nowMs)` | 一帧；返回 false 表示结束并打印 `■ 程序结束` |
| `StepOnce` | `stepOnce(nowMs)` | 单步一个积木 |
| `Pause/Resume` | — | 只改 C# 的 `IsPaused`，`Tick` 提前返回 |
| `Stop/Reset` | `stop()` | `stopAll()` 清线程 |
| `Stats` | `stats()` | 返回 ticks/blocks/threads |

### 2.4 `Emit`

引擎自身的系统提示（开始/结束/警告）由 `VmEngine.Emit` 写入 `State.Output` 并触发 `Printed`；积木的 `print` 由 `VmHost.Emit` 处理。

## 3. `VmHost`：Host 回调的 C# 实现

TS 侧 `Host` 接口（[runtime.ts#L13](../engine/src/runtime.ts#L13)）要求 9 个方法；C# 实现刻意用 **camelCase 方法名**，因为 Jint 的 CLR 互操作按名字匹配：

| JS 调用 | C# 实现（[VmHost.cs](../JocherCard/Engine/VmHost.cs)） | 副作用 |
|---|---|---|
| `turtleForward(n)` | [L17](../JocherCard/Engine/VmHost.cs#L17) | 按 `Dir` 计算新坐标；落笔时追加 `TrailSegment`（>4000 移除最旧） |
| `turtleRight(deg)` | [L31](../JocherCard/Engine/VmHost.cs#L31) | `Dir += deg` |
| `turtleSetPen(down)` | [L33](../JocherCard/Engine/VmHost.cs#L33) | 更新 `Pen` |
| `turtleSetColor(color)` | [L35](../JocherCard/Engine/VmHost.cs#L35) | 空值回退 `"黑"` |
| `turtleClear()` | [L37](../JocherCard/Engine/VmHost.cs#L37) | 清空轨迹 |
| `ledWrite(pin, value)` | [L40](../JocherCard/Engine/VmHost.cs#L40) | `Leds[abs(pin)%16] = clamp(value,0,255)` |
| `print(text)` | [L47](../JocherCard/Engine/VmHost.cs#L47) | 追加 `Output`（>800 移除最旧）并触发 `Printed` |
| `warn(text)` | [L48](../JocherCard/Engine/VmHost.cs#L48) | 前缀 `[警告]` |
| `readLine()` | [L51](../JocherCard/Engine/VmHost.cs#L51) | 恒返回 `""` |

舞台几何与 `CodeGenerator` 的辅助 `Turtle.Forward` 使用同一公式，保证一致性。

## 4. `EngineFactory`：选择与回退

```csharp
pref = env JOCHE_CARD_ENGINE
if pref == "cs" → new Interpreter()
try → new VmEngine()
catch → Console.Error + new Interpreter()
```

[L10](../JocherCard/Engine/EngineFactory.cs#L10)。`Describe(vm)` 用于状态栏：

- `VmEngine` → `TS 引擎 ts-1.0.0（Jint · {BootMs}ms）`
- `Interpreter` → `C# 解释器`

## 5. `Interpreter`：纯 C# 回退实现

### 5.1 结构

- `Frame`：`Body` + `Index` + `Kind(Root/For/While/If/Else/Func)` + `Host`；`for` 额外有 `VarName/Cur/To`；函数有 `FuncName`。
- `_frames`：显式帧栈；`_funcs`：函数名 → 定义块；`_waitUntilMs/_waiting`：`delay` 等待。
- `StepBudgetPerTick = 400`：每帧最多执行 400 步，避免卡 UI。
- `Load` 时递归扫描 `Body/Else` 建立函数表；`Start` 把非浮动顶层链拼成 Root 帧。

### 5.2 执行（`Step` [L159](../JocherCard/Runtime/Interpreter.cs#L159)）

| 积木 | 行为 |
|---|---|
| `var_decl/set/add` | 写 `State.Vars` |
| `println/print` | `Emit(Stringify(...))` |
| `if/if_else` | 条件为真压入 `Body`，否则 `Else` |
| `for` | 写 `State.Vars[i]=from`；`from<to` 压入 `For` 帧 |
| `while` | 条件为真压入 `While` 帧 |
| `break` | 删除最近循环帧及其后所有帧 |
| `continue` | 保留循环帧、清空其后帧，并把循环帧 `Index` 置为末尾（触发回弹） |
| `array_*` | 列表存储，越界忽略 |
| `func_call` | 查表、`BindParams`、压入 `Func` 帧；深度上限 64 |
| `return` | 求值后删除到最近 `Func` 帧 |
| `delay_ms` | 设置 `_waitUntilMs`，`blocked=true`，本 tick 结束 |
| 硬件/绘图 | 直接改 `State`（LED/轨迹/输出） |

`PopFrame`（[L378](../JocherCard/Runtime/Interpreter.cs#L378)）实现循环回弹：

- `For`：`Cur += 1` 写回变量；`Cur < To` 则把帧重新压回；
- `While`：条件仍真则重新压回；
- `Func`：深度计数减一。

### 5.3 表达式

`Eval`（[L450](../JocherCard/Runtime/Interpreter.cs#L450)）递归求值所有值积木；`Truthy` 对数字/布尔/字符串做真值判定；`Num` 统一转 double。`Stringify` 用 `BS.NumText` 输出数字。

## 6. 两套引擎的差异

| 维度 | TS 引擎 | C# 解释器 |
|---|---|---|
| 每帧调度 | 时间预算 `0.75×帧长` + `MAX_PASSES=8` | 步数预算 400 |
| 循环语义 | 栈帧 + 回弹（scratch 风格） | 显式 Frame + 回弹 |
| warp/turbo | 支持（500ms） | 无 |
| 对象池 | `StackFrame` 复用 | 无（帧对象分配） |
| `delay` | `executionContext` 计时器 + yield | `_waitUntilMs` + `_waiting` |
| 变量存储 | JS `Map`（`runState.Vars` 不填） | `State.Vars` |
| 结束标志 | `Runtime.running == false` | `IsFinished` |
| 异步 | 预留 `PROMISE_WAIT` | 无 |
| 启动成本 | Jint 解析 32 KB 脚本（约数十 ms，`BootMs`） | 零 |

自检会用同一份 `Starter()` 跑两套引擎，比较轨迹段数、终点、朝向、`sides`，确保语义一致（见 [10-测试与自检](10-测试与自检.md)）。

## 7. 数据所有权小结

```text
VmEngine ──拥有──► VmHost ──拥有──► RunState
   │                                  ▲
   └── JS Runtime.vars（JS 侧）         │
                                      UI 只读
Interpreter ──────────拥有──────────────┘
```

- UI（`MainWindow`/`StageView`）只通过 `IVm.State` 读取，不直接调用引擎内部。
- 新增舞台效果时，必须同时扩展：`RunState` 字段 → `VmHost` 回调 → TS `Host` 接口 → `StageView` 渲染。
