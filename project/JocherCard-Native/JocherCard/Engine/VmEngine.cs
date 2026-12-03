using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using JocherCard.Models;
using JocherCard.Runtime;
using Jint;
using Jint.Native;
using Jint.Native.Function;
using Jint.Native.Object;

namespace JocherCard.Engine;

/// <summary>
/// TypeScript 执行引擎的 C# 宿主。
/// 引擎本体（engine/dist/engine.js）以嵌入资源随程序分发，
/// 由 Jint 在进程内执行 —— 不需要 Node、不需要浏览器、不需要本地服务。
/// </summary>
public sealed class VmEngine : IVm, IDisposable
{
    private static readonly JsonSerializerOptions JsonOpt = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    private readonly Jint.Engine _js;
    private readonly VmHost _host;
    private ObjectInstance? _api;
    private Function? _fnTick;
    private Function? _fnStepOnce;
    private Function? _fnLoad;
    private Function? _fnStart;
    private Function? _fnStop;
    private Function? _fnGetVar;
    private Function? _fnStats;

    public VmHost Host => _host;
    public RunState State => _host.State;
    public bool IsRunning => _running;
    public bool IsPaused { get; private set; }
    public bool SingleStep { get; set; }
    public event Action<string>? Printed
    {
        add => _host.Printed += value;
        remove => _host.Printed -= value;
    }

    private bool _running;

    public VmEngine()
    {
        _host = new VmHost(new RunState());

        _js = new Jint.Engine(opt => opt
            .LimitRecursion(1000)
            .TimeoutInterval(TimeSpan.FromSeconds(2))
            .Strict(false));

        var script = LoadEmbedded("JocherCard.Engine.engine.js");
        var sw = Stopwatch.StartNew();
        _js.Execute(script);
        BootMs = sw.Elapsed.TotalMilliseconds;

        _js.SetValue("__host", _host);
        _js.Execute("var __engine = JCEngine.createEngine(__host);");
        _api = _js.GetValue("__engine").AsObject();

        _fnLoad = _api.Get("load") as Function;
        _fnStart = _api.Get("start") as Function;
        _fnTick = _api.Get("tick") as Function;
        _fnStepOnce = _api.Get("stepOnce") as Function;
        _fnStop = _api.Get("stop") as Function;
        _fnGetVar = _api.Get("getVar") as Function;
        _fnStats = _api.Get("stats") as Function;
    }

    /// <summary>引擎脚本加载耗时（ms），用于自检里报一下</summary>
    public double BootMs { get; }

    public string Version => "ts-1.0.0";

    private static string LoadEmbedded(string name)
    {
        var asm = Assembly.GetExecutingAssembly();
        using var s = asm.GetManifestResourceStream(name)
                      ?? throw new InvalidOperationException($"缺少嵌入资源 {name}");
        using var r = new StreamReader(s);
        return r.ReadToEnd();
    }

    // ────────────────────────── 生命周期 ──────────────────────────

    public void Load(Script? script)
    {
        Stop();
        State.ResetAll();
        if (script == null) return;

        var json = JsonSerializer.Serialize(script, JsonOpt);
        _fnLoad!.Call(_api, new[] { JsValue.FromObject(_js, json) });
    }

    public void Start()
    {
        State.ResetAll();
        Stop();
        _fnStart!.Call(_api);
        _running = true;
        IsPaused = false;
        Emit("▶ 开始运行（TS 引擎）");
    }

    public void Stop()
    {
        _running = false;
        IsPaused = false;
        try { _fnStop?.Call(_api); } catch { /* 引擎未初始化 */ }
    }

    public void Reset()
    {
        Stop();
        State.ResetAll();
    }

    public void Pause()
    {
        if (_running) IsPaused = true;
    }

    public void Resume()
    {
        if (_running) IsPaused = false;
    }

    public void Tick(long nowMs)
    {
        if (!_running || IsPaused) return;
        bool running = _fnTick!.Call(_api, new JsValue[] { nowMs }).AsBoolean();
        if (!running)
        {
            _running = false;
            Emit("■ 程序结束");
        }
    }

    public void StepOnce(long nowMs)
    {
        if (!_running) return;
        bool running = _fnStepOnce!.Call(_api, new JsValue[] { nowMs }).AsBoolean();
        if (!running)
        {
            _running = false;
            Emit("■ 程序结束");
        }
    }

    // ────────────────────────── 查询 ──────────────────────────

    public double GetNumberVar(string name)
    {
        var v = _fnGetVar!.Call(_api, new JsValue[] { name });
        return v.IsNumber() ? v.AsNumber() : 0;
    }

    public string GetVarText(string name)
    {
        var v = _fnGetVar!.Call(_api, new JsValue[] { name });
        return v.IsNumber() ? v.AsNumber().ToString("0.####") : v.ToString();
    }

    public (long Ticks, long Blocks, long Threads) Stats()
    {
        var o = _fnStats!.Call(_api).AsObject();
        long Get(string k) => (long)o.Get(k).AsNumber();
        return (Get("ticks"), Get("blocks"), Get("threads"));
    }

    private void Emit(string s)
    {
        State.Output.Add(s);
        if (State.Output.Count > 800) State.Output.RemoveAt(0);
        _host.raisePrinted(s);
    }

    public void Dispose() { }
}
