# 07 · C# 宿主与双引擎

> 源码：`Runtime/IVm.cs`、`Runtime/Interpreter.cs`、`Engine/VmEngine.cs`、`Engine/VmHost.cs`、`Engine/EngineFactory.cs`

C# 侧只认识 `IVm`。默认 `VmEngine` 通过 Jint 运行 TS 引擎；`Interpreter` 是纯 C# 回退。两者共享 `RunState`。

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

`RunState`（Interpreter.cs L16）：

| 字段 | 含义 |
|---|---|
| `X/Y/Dir` | 海龟位置与朝向（度） |
| `Pen/Color` | 落笔状态、颜色名 |
| `Trail` | 轨迹段（上限 4000） |
| `Leds` | `int[16]` 亮度 0–255 |
| `Vars/Arrays` | C# 解释器使用；TS 内部另有 Map |
| `Output` | 控制台行（上限 800） |

> TS 引擎变量在 JS 侧，`State.Vars` 不填充；读取走 `GetNumberVar/GetVarText`。

## 2. `VmEngine`：Jint 宿主

### 2.1 初始化（L56）

```text
VmHost(new RunState())
Jint.Engine(opt => opt.LimitRecursion(1000).TimeoutInterval(2s).Strict(false))
读取嵌入资源 "JocherCard.Engine.engine.js" → Execute（计时得 BootMs）
SetValue("__host", _host)
Execute("var __engine = JCEngine.createEngine(__host);")
缓存 load/start/tick/stepOnce/stop/getVar/stats 函数指针
```

- csproj 声明 `EmbeddedResource ... LogicalName="JocherCard.Engine.engine.js"`。
- `Version => "ts-1.0.0"`，`BootMs` 用于状态栏与自检。

### 2.2 数据交换

- `Load`：`Stop()` → `State.ResetAll()` → camelCase 序列化 `Script` → `engine.load(json)`。
- camelCase 对齐 TS `RawScript`；`UnsafeRelaxedJsonEscaping` 保证中文不转义。
- `getVar` 返回 JS 值，`IsNumber()` 后取数。

### 2.3 生命周期

| C# | JS | 说明 |
|---|---|---|
| `Load` | `load(json)` | 重建编译、清变量 |
| `Start` | `start()` | 起线程 |
| `Tick` | `tick(nowMs)` | 一帧；false 时打印 `■ 程序结束` |
| `StepOnce` | `stepOnce(nowMs)` | 单步 |
| `Pause/Resume` | — | 改 `IsPaused`，Tick 提前返回 |
| `Stop/Reset` | `stop()` | 清线程 |
| `Stats` | `stats()` | ticks/blocks/threads |

`Emit` 写 `State.Output` 并触发 `Printed`。

## 3. `VmHost`：Host 回调

TS `Host` 接口要求 9 个方法；C# 用 camelCase 方法名匹配 Jint 互操作。

| JS | C# 实现 | 副作用 |
|---|---|---|
| `turtleForward(n)` | L17 | 按 Dir 算新坐标；落笔追加轨迹（>4000 移除最旧） |
| `turtleRight(deg)` | L31 | `Dir += deg` |
| `turtleSetPen(down)` | L33 | 更新 Pen |
| `turtleSetColor(color)` | L35 | 空值回退 `"黑"` |
| `turtleClear()` | L37 | 清轨迹 |
| `ledWrite(pin,value)` | L40 | `Leds[abs(pin)%16]=clamp(value,0,255)` |
| `print(text)` | L47 | 追加 Output（>800 移除最旧）并触发 Printed |
| `warn(text)` | L48 | 前缀 `[警告]` |
| `readLine()` | L51 | 恒 `""` |

几何与 `CodeGenerator` 的 `Turtle.Forward` 一致。

## 4. `EngineFactory`

```csharp
pref = env JOCHE_CARD_ENGINE
if pref == "cs" → new Interpreter()
try → new VmEngine()
catch → Console.Error + new Interpreter()
```

`Describe(vm)`：`TS 引擎 ts-1.0.0（Jint · {BootMs}ms）` 或 `C# 解释器`。

## 5. `Interpreter`

### 5.1 结构

- `Frame`：`Body/Index/Kind(Root/For/While/If/Else/Func)/Host`；`for` 有 `VarName/Cur/To`；函数有 `FuncName`。
- `_frames` 显式栈；`_funcs` 函数表；`_waitUntilMs/_waiting` 处理 delay。
- `StepBudgetPerTick=400`。`Load` 扫描函数；`Start` 拼 Root 帧。

### 5.2 执行（L159）

| 积木 | 行为 |
|---|---|
| `var_*` | 写 `State.Vars` |
| `println/print` | Emit |
| `if/if_else` | 压 Body/Else |
| `for` | 写初值，`from<to` 压 For 帧 |
| `while` | 条件真压 While 帧 |
| `break` | 删除最近循环帧及其后 |
| `continue` | 保留循环帧、清后段、Index 置末尾 |
| `array_*` | 列表存储，越界忽略 |
| `func_call` | 绑参、压 Func 帧，深度 ≤64 |
| `return` | 求值后删除到最近 Func |
| `delay_ms` | 设置 `_waitUntilMs`，本 tick 结束 |
| 硬件/绘图 | 直接改 State |

`PopFrame`（L378）：For 递增写回并按条件重压；While 条件真重压；Func 深度减一。

### 5.3 表达式

`Eval`（L450）递归求值；`Truthy` 做真值判定；`Num` 统一 double；`Stringify` 用 `BS.NumText`。

## 6. 差异对照

| 维度 | TS | C# |
|---|---|---|
| 调度 | 时间预算 0.75×帧长 + 8 pass | 步数预算 400 |
| 循环 | 栈帧回弹 | 显式 Frame 回弹 |
| warp/turbo | 支持 | 无 |
| 对象池 | StackFrame 复用 | 无 |
| delay | executionContext 计时器 | `_waitUntilMs` |
| 变量 | JS Map | `State.Vars` |
| 结束 | `Runtime.running` | `IsFinished` |
| 启动 | Jint 解析脚本（BootMs） | 零 |

自检用同一 `Starter()` 交叉验证轨迹、终点、朝向、`sides`。

## 7. 数据所有权

```text
VmEngine ─► VmHost ─► RunState ◄─ UI 只读
   └─ JS Runtime.vars
Interpreter ─────────► RunState
```

新增舞台效果需同步：`RunState` 字段 → `VmHost` 回调 → TS `Host` → `StageView`。
