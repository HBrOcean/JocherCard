using System;
using System.Collections.Generic;
using System.Linq;
using JocherCard.Blocks;
using JocherCard.Models;
using JocherCard.Rendering;

namespace JocherCard.Runtime;

public sealed class TrailSegment
{
    public double X1, Y1, X2, Y2;
    public string Color = "黑";
}

public sealed class RunState
{
    public double X, Y, Dir;
    public bool Pen = true;
    public string Color = "黑";
    public readonly List<TrailSegment> Trail = new();
    public readonly int[] Leds = new int[16];
    public readonly Dictionary<string, object> Vars = new();
    public readonly Dictionary<string, List<object>> Arrays = new();
    public readonly List<string> Output = new();

    public void ResetAll()
    {
        X = 0; Y = 0; Dir = 0; Pen = true; Color = "黑";
        Trail.Clear();
        Array.Clear(Leds, 0, Leds.Length);
        Vars.Clear();
        Arrays.Clear();
        Output.Clear();
    }
}

/// <summary>积木解释器：把积木按与生成代码一致的语义执行，驱动效果展示区。</summary>
public sealed class Interpreter : IVm
{
    private enum FKind { Root, For, While, If, Else, Func }

    private sealed class Frame
    {
        public List<Block> Body = new();
        public int Index;
        public FKind Kind;
        public Block? Host;
        // for
        public string VarName = "";
        public double Cur, To;
        // func
        public string FuncName = "";
    }

    private readonly List<Frame> _frames = new();
    private readonly Dictionary<string, Block> _funcs = new();
    private Script? _script;
    private long _waitUntilMs;
    private bool _waiting;
    private object? _returnValue;
    private int _depthGuard;

    public RunState State { get; } = new();
    public bool IsRunning { get; private set; }
    public bool IsPaused { get; private set; }
    public bool IsFinished { get; private set; }
    public bool SingleStep { get; set; }
    public int StepBudgetPerTick { get; set; } = 400;

    public event Action<string>? Printed;

    public void Load(Script? script)
    {
        _script = script;
        Stop();
        _funcs.Clear();
        if (script == null) return;

        void Scan(List<Block> bs)
        {
            foreach (var b in bs)
            {
                if (b.Type == "func_def") _funcs[b.Text("name", "myFunc")] = b;
                Scan(b.Body);
                Scan(b.Else);
            }
        }
        foreach (var st in script.Stacks) Scan(st);
    }

    public void Stop()
    {
        _frames.Clear();
        _waiting = false;
        IsRunning = false;
        IsPaused = false;
        IsFinished = false;
        _returnValue = null;
        _depthGuard = 0;
    }

    public void Reset()
    {
        Stop();
        State.ResetAll();
    }

    public void Start()
    {
        Reset();
        if (_script == null) return;

        var body = new List<Block>();
        foreach (var st in _script.Stacks)
        {
            if (st.Count == 0 || st[0].Detached) continue;
            body.AddRange(st);
        }

        if (body.Count == 0) { IsFinished = true; return; }

        _frames.Add(new Frame { Body = body, Kind = FKind.Root, Index = 0 });
        IsRunning = true;
        IsPaused = false;
        IsFinished = false;
        Emit("▶ 开始运行");
    }

    public void Pause() { if (IsRunning) IsPaused = true; }
    public void Resume() { if (IsRunning) IsPaused = false; }

    public void StepOnce(long nowMs)
    {
        if (!IsRunning) return;
        if (_waiting) { if (nowMs < _waitUntilMs) return; _waiting = false; }
        Step(nowMs, out _);
    }

    public void Tick(long nowMs)
    {
        if (!IsRunning || IsPaused) return;
        if (_waiting)
        {
            if (nowMs < _waitUntilMs) return;
            _waiting = false;
        }

        int budget = SingleStep ? 1 : StepBudgetPerTick;
        while (budget-- > 0)
        {
            if (!Step(nowMs, out bool blocked) || blocked) return;
            if (SingleStep) return;
        }
    }

    // ────────────────────────── 执行 ──────────────────────────

    private bool Step(long nowMs, out bool blocked)
    {
        blocked = false;
        if (_frames.Count == 0) { Finish(); return false; }

        var f = _frames[^1];

        if (f.Index >= f.Body.Count)
        {
            PopFrame(f);
            if (_frames.Count == 0) { Finish(); return false; }
            return true;
        }

        var b = f.Body[f.Index];
        f.Index++;

        switch (b.Type)
        {
            case "main_entry":
                return true;

            case "var_decl":
            {
                var name = b.Text("name", "x");
                State.Vars[name] = Eval(b.Inputs.GetValueOrDefault("init"));
                return true;
            }

            case "var_set":
                State.Vars[b.Text("name", "x")] = Eval(b.Inputs.GetValueOrDefault("value"));
                return true;

            case "var_add":
            {
                var n = b.Text("name", "x");
                State.Vars.TryGetValue(n, out var cur);
                State.Vars[n] = Num(cur) + Num(Eval(b.Inputs.GetValueOrDefault("value")));
                return true;
            }

            case "println":
            case "print":
                Emit(Stringify(b.Inputs.GetValueOrDefault("value")));
                return true;

            case "if":
                if (Truthy(b.Inputs.GetValueOrDefault("cond")) && b.Body.Count > 0)
                    _frames.Add(new Frame { Body = b.Body, Kind = FKind.If, Host = b });
                return true;

            case "if_else":
            {
                bool ok = Truthy(b.Inputs.GetValueOrDefault("cond"));
                var list = ok ? b.Body : b.Else;
                if (list.Count > 0)
                    _frames.Add(new Frame { Body = list, Kind = ok ? FKind.If : FKind.Else, Host = b });
                return true;
            }

            case "for":
            {
                var name = b.Text("i", "i");
                double from = Num(Eval(b.Inputs.GetValueOrDefault("from")));
                double to = Num(Eval(b.Inputs.GetValueOrDefault("to")));
                State.Vars[name] = from;
                if (from < to && b.Body.Count > 0)
                    _frames.Add(new Frame
                    {
                        Body = b.Body, Kind = FKind.For, Host = b,
                        VarName = name, Cur = from, To = to
                    });
                return true;
            }

            case "while":
                if (Truthy(b.Inputs.GetValueOrDefault("cond")) && b.Body.Count > 0)
                    _frames.Add(new Frame { Body = b.Body, Kind = FKind.While, Host = b });
                return true;

            case "break":
            {
                int idx = FindLoop();
                if (idx >= 0) _frames.RemoveRange(idx, _frames.Count - idx);
                return true;
            }

            case "continue":
            {
                int idx = FindLoop();
                if (idx >= 0)
                {
                    _frames.RemoveRange(idx + 1, _frames.Count - idx - 1);
                    _frames[idx].Index = _frames[idx].Body.Count;
                }
                return true;
            }

            case "array_decl":
            {
                var n = b.Text("name", "arr");
                int size = (int)Math.Max(0, Num(Eval(b.Inputs.GetValueOrDefault("size"))));
                State.Arrays[n] = Enumerable.Repeat<object>(0.0, size).ToList();
                return true;
            }

            case "array_set":
            {
                var n = b.Text("name", "arr");
                int i = (int)Num(Eval(b.Inputs.GetValueOrDefault("index")));
                if (State.Arrays.TryGetValue(n, out var list) && i >= 0 && i < list.Count)
                    list[i] = Eval(b.Inputs.GetValueOrDefault("value"));
                return true;
            }

            case "func_call":
            {
                var name = b.Text("name", "myFunc");
                if (_funcs.TryGetValue(name, out var def) && _depthGuard < 64)
                {
                    BindParams(def.Text("params", ""), b.Text("args", ""));
                    _frames.Add(new Frame { Body = def.Body, Kind = FKind.Func, Host = def, FuncName = name });
                    _depthGuard++;
                }
                else
                {
                    Emit($"[警告] 找不到函数 {name}()");
                }
                return true;
            }

            case "return":
            {
                _returnValue = Eval(b.Inputs.GetValueOrDefault("value"));
                int idx = FindFunc();
                if (idx >= 0) _frames.RemoveRange(idx, _frames.Count - idx);
                return true;
            }

            case "pin_mode":
                Emit($"  pinMode({Num(Eval(b.Inputs.GetValueOrDefault("pin"))):0}, {b.Text("mode", "OUTPUT")})");
                return true;

            case "digital_write":
            {
                int pin = (int)Num(Eval(b.Inputs.GetValueOrDefault("pin")));
                bool high = b.Text("val", "HIGH") == "HIGH";
                int i = Math.Abs(pin) % State.Leds.Length;
                State.Leds[i] = high ? 255 : 0;
                Emit($"  digitalWrite({pin}, {(high ? "HIGH" : "LOW")})");
                return true;
            }

            case "analog_write":
            {
                int pin = (int)Num(Eval(b.Inputs.GetValueOrDefault("pin")));
                int v = (int)Math.Clamp(Num(Eval(b.Inputs.GetValueOrDefault("value"))), 0, 255);
                State.Leds[Math.Abs(pin) % State.Leds.Length] = v;
                Emit($"  analogWrite({pin}, {v})");
                return true;
            }

            case "delay_ms":
            {
                double ms = Math.Max(0, Num(Eval(b.Inputs.GetValueOrDefault("ms"))));
                if (ms > 0) { _waitUntilMs = nowMs + (long)ms; _waiting = true; blocked = true; }
                return true;
            }

            case "turtle_forward":
            {
                double n = Num(Eval(b.Inputs.GetValueOrDefault("n")));
                double rad = State.Dir * Math.PI / 180.0;
                double nx = State.X + Math.Sin(rad) * n;
                double ny = State.Y + Math.Cos(rad) * n;
                if (State.Pen)
                {
                    State.Trail.Add(new TrailSegment { X1 = State.X, Y1 = State.Y, X2 = nx, Y2 = ny, Color = State.Color });
                    if (State.Trail.Count > 4000) State.Trail.RemoveAt(0);
                }
                State.X = nx; State.Y = ny;
                return true;
            }

            case "turtle_right":
                State.Dir += Num(Eval(b.Inputs.GetValueOrDefault("deg")));
                return true;

            case "turtle_pen":
                State.Pen = b.Text("state", "down") == "down";
                return true;

            case "turtle_color":
                State.Color = b.Text("color", "蓝");
                return true;

            case "turtle_clear":
                State.Trail.Clear();
                return true;

            default:
                return true;
        }
    }

    private void BindParams(string paramText, string argText)
    {
        var ps = paramText.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        var args = argText.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        for (int i = 0; i < ps.Length; i++)
        {
            var p = ps[i];
            var parts = p.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            var varName = parts.Length > 1 ? parts[^1] : p;
            object val = i < args.Length && double.TryParse(args[i], out var d) ? d : 0.0;
            State.Vars[varName] = val;
        }
    }

    private void PopFrame(Frame f)
    {
        _frames.RemoveAt(_frames.Count - 1);

        switch (f.Kind)
        {
            case FKind.For:
                f.Cur += 1;
                State.Vars[f.VarName] = f.Cur;
                if (f.Cur < f.To)
                {
                    f.Index = 0;
                    _frames.Add(f);
                }
                break;

            case FKind.While:
                if (Truthy(f.Host!.Inputs.GetValueOrDefault("cond")))
                {
                    f.Index = 0;
                    _frames.Add(f);
                }
                break;

            case FKind.Func:
                _depthGuard = Math.Max(0, _depthGuard - 1);
                break;
        }
    }

    private int FindLoop()
    {
        for (int i = _frames.Count - 1; i >= 0; i--)
            if (_frames[i].Kind is FKind.For or FKind.While) return i;
        return -1;
    }

    private int FindFunc()
    {
        for (int i = _frames.Count - 1; i >= 0; i--)
            if (_frames[i].Kind == FKind.Func) return i;
        return -1;
    }

    private void Finish()
    {
        IsRunning = false;
        IsFinished = true;
        Emit("■ 程序结束");
    }

    private void Emit(string s)
    {
        State.Output.Add(s);
        if (State.Output.Count > 800) State.Output.RemoveAt(0);
        Printed?.Invoke(s);
    }

    // ────────────────────────── 表达式 ──────────────────────────

    private bool Truthy(Block? b)
    {
        var v = Eval(b);
        return v switch
        {
            double d => Math.Abs(d) > 1e-9,
            bool bo => bo,
            string s => s.Length > 0,
            _ => false
        };
    }

    private object Eval(Block? b)
    {
        if (b == null) return 0.0;

        switch (b.Type)
        {
            case "num_lit": return b.Num("v");
            case "text_lit": return b.Text("v", "");
            case "var_get":
                State.Vars.TryGetValue(b.Text("name", "x"), out var cv);
                return cv ?? 0.0;

            case "arith":
            {
                var a = Num(Eval(b.Inputs.GetValueOrDefault("a")));
                var c = Num(Eval(b.Inputs.GetValueOrDefault("b")));
                return b.Text("op", "+") switch
                {
                    "+" => a + c,
                    "-" => a - c,
                    "*" => a * c,
                    "/" => Math.Abs(c) < 1e-12 ? 0.0 : a / c,
                    "%" => Math.Abs(c) < 1e-12 ? 0.0 : a % c,
                    _ => 0.0
                };
            }

            case "cmp":
            {
                var a = Num(Eval(b.Inputs.GetValueOrDefault("a")));
                var c = Num(Eval(b.Inputs.GetValueOrDefault("b")));
                return b.Text("op", "==") switch
                {
                    "==" => a == c ? 1.0 : 0.0,
                    "!=" => a != c ? 1.0 : 0.0,
                    ">" => a > c ? 1.0 : 0.0,
                    "<" => a < c ? 1.0 : 0.0,
                    ">=" => a >= c ? 1.0 : 0.0,
                    "<=" => a <= c ? 1.0 : 0.0,
                    _ => 0.0
                };
            }

            case "logic":
            {
                var op = b.Text("op", "&&");
                bool l = Truthy(b.Inputs.GetValueOrDefault("a"));
                bool r = Truthy(b.Inputs.GetValueOrDefault("b"));
                return (op == "&&" ? (l && r) : (l || r)) ? 1.0 : 0.0;
            }

            case "logic_not":
                return Truthy(b.Inputs.GetValueOrDefault("a")) ? 0.0 : 1.0;

            case "math_fn":
            {
                var x = Num(Eval(b.Inputs.GetValueOrDefault("a")));
                return b.Text("fn", "Floor") switch
                {
                    "Floor" => Math.Floor(x),
                    "Ceiling" => Math.Ceiling(x),
                    "Round" => Math.Round(x),
                    "Abs" => Math.Abs(x),
                    "Sqrt" => x < 0 ? 0 : Math.Sqrt(x),
                    _ => x
                };
            }

            case "random_int":
            {
                int a = (int)Num(Eval(b.Inputs.GetValueOrDefault("min")));
                int c = (int)Num(Eval(b.Inputs.GetValueOrDefault("max")));
                if (c <= a) return (double)a;
                return (double)Random.Shared.Next(a, c);
            }

            case "cast_int":
                return Math.Truncate(Num(Eval(b.Inputs.GetValueOrDefault("a"))));

            case "array_get":
            {
                var n = b.Text("name", "arr");
                int i = (int)Num(Eval(b.Inputs.GetValueOrDefault("index")));
                if (State.Arrays.TryGetValue(n, out var list) && i >= 0 && i < list.Count) return list[i];
                return 0.0;
            }

            case "array_len":
            {
                var n = b.Text("name", "arr");
                return State.Arrays.TryGetValue(n, out var list) ? (double)list.Count : 0.0;
            }

            case "read_line":
                return "";

            default:
                return 0.0;
        }
    }

    private static double Num(object? o) => o switch
    {
        double d => d,
        int i => i,
        string s => double.TryParse(s, out var v) ? v : 0,
        bool b => b ? 1 : 0,
        _ => 0
    };

    private string Stringify(Block? b)
    {
        var v = Eval(b);
        return v switch
        {
            double d => BS.NumText(d),
            _ => v?.ToString() ?? ""
        };
    }
}
