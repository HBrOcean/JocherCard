using System;
using System.IO;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using JocherCard.Blocks;
using JocherCard.CodeGen;
using JocherCard.Models;
using JocherCard.Runtime;

namespace JocherCard.Diagnostics;

/// <summary>无界面自检：代码生成 / 双引擎对照执行 / 项目序列化，供 CI 与命令行排查使用。</summary>
public static class SelfTest
{
    public readonly record struct RunResult(int Trail, double X, double Y, double Dir, double Sides, bool Finished, int OutputLines);

    public static int Run(string outDir)
    {
        Directory.CreateDirectory(outDir);
        var script = SampleScripts.Starter();
        int problems = 0;

        Console.WriteLine("── 1. 代码生成 ──");
        foreach (TargetLanguage lang in Enum.GetValues<TargetLanguage>())
        {
            var code = CodeGenerator.Generate(script, lang, "Main");
            var path = Path.Combine(outDir, "gen_" + lang + lang.Ext());
            File.WriteAllText(path, code);
            Console.WriteLine($"  {lang,-8} {lang.Ext(),-7} {code.Length,6} 字节  →  {Path.GetFileName(path)}");
            if (code.Length < 200) { Console.WriteLine("     ✗ 生成代码过短"); problems++; }
            var musts = lang switch
            {
                TargetLanguage.CSharp => new[] { "Console.WriteLine", "static void Main", "Turtle" },
                TargetLanguage.Cpp => new[] { "std::cout", "int main", "Turtle" },
                TargetLanguage.Java => new[] { "System.out.println", "public static void main", "Turtle" },
                TargetLanguage.Arduino => new[] { "Serial.println", "void setup", "Turtle" },
                _ => Array.Empty<string>()
            };
            foreach (var must in musts)
                if (!code.Contains(must)) { Console.WriteLine($"     ✗ 缺少 {must}"); problems++; }
        }

        Console.WriteLine("── 2. 双引擎对照执行示例（正方形）──");
        var csharp = new Interpreter();
        var tsEngine = new Engine.VmEngine();
        Console.WriteLine($"  TS 引擎脚本 {EngineScriptKb():0.#} KB，Jint 启动 {tsEngine.BootMs:F0} ms");

        var r1 = RunEngine(csharp, script);
        var r2 = RunEngine(tsEngine, script);
        Report("C# 解释器", r1);
        Report("TS 引擎  ", r2);

        var stats = tsEngine.Stats();
        Console.WriteLine($"  TS 引擎统计：ticks={stats.Ticks}  执行积木={stats.Blocks}  剩余线程={stats.Threads}");

        if (r1.Trail != r2.Trail) { Console.WriteLine("     ✗ 两引擎轨迹段数不一致"); problems++; }
        if (Math.Abs(r1.X - r2.X) > 0.01 || Math.Abs(r1.Y - r2.Y) > 0.01)
        { Console.WriteLine($"     ✗ 终点不一致 ({r1.X:0.##},{r1.Y:0.##}) vs ({r2.X:0.##},{r2.Y:0.##})"); problems++; }
        if (Math.Abs(r1.Dir - r2.Dir) > 0.01)
        { Console.WriteLine($"     ✗ 朝向不一致 {r1.Dir:0.##} vs {r2.Dir:0.##}"); problems++; }
        if (Math.Abs(r1.Sides - r2.Sides) > 1e-6)
        { Console.WriteLine($"     ✗ 变量 sides 不一致 {r1.Sides} vs {r2.Sides}"); problems++; }
        if (r1.Trail < 4) { Console.WriteLine("     ✗ 轨迹太少"); problems++; }
        if (!r1.Finished || !r2.Finished) { Console.WriteLine("     ✗ 有引擎未正常结束"); problems++; }

        Console.WriteLine("── 3. 时序语义（Arduino Blink：while + delay 500ms）──");
        var blink = SampleScripts.Blink();
        var blinkVm = new Engine.VmEngine();
        blinkVm.Load(blink);
        blinkVm.Start();
        long bt = 0;
        int toggles = 0, lastLed = -1;
        for (int i = 0; i < 200; i++)
        {
            blinkVm.Tick(bt);
            bt += 16;
            int v = blinkVm.State.Leds[13];
            if (lastLed >= 0 && v != lastLed) toggles++;
            lastLed = v;
            if (!blinkVm.IsRunning) break;
        }
        var bs = blinkVm.Stats();
        Console.WriteLine($"  2.6 秒内 LED 翻转 {toggles} 次（期望 4~6），ticks={bs.Ticks}，执行积木={bs.Blocks}");
        if (toggles < 4 || toggles > 7) { Console.WriteLine("     ✗ delay 时序不符合预期（stackTimer 可能失效）"); problems++; }

        Console.WriteLine("── 4. 项目序列化往返 ──");
        var p = Project.CreateDefault();
        var json = JsonSerializer.Serialize(p, new JsonSerializerOptions { WriteIndented = false });
        var back = JsonSerializer.Deserialize<Project>(json);
        int blocks0 = p.Files[0].Script.AllBlocks().Count();
        int blocks1 = back?.Files[0].Script.AllBlocks().Count() ?? -1;
        Console.WriteLine($"  JSON {json.Length} 字节，积木 {blocks0} → {blocks1}");
        if (blocks0 != blocks1) { Console.WriteLine("     ✗ 序列化不一致"); problems++; }

        Console.WriteLine(problems == 0 ? "✔ 自检全部通过" : $"✗ 自检发现 {problems} 个问题");
        return problems == 0 ? 0 : 1;
    }

    private static double EngineScriptKb()
    {
        var asm = System.Reflection.Assembly.GetExecutingAssembly();
        using var s = asm.GetManifestResourceStream("JocherCard.Engine.engine.js");
        return s == null ? 0 : s.Length / 1024.0;
    }

    private static RunResult RunEngine(IVm vm, Script script)
    {
        vm.Load(script);
        vm.Start();
        long t = 0;
        int guard = 0;
        while (vm.IsRunning && guard++ < 2000) { vm.Tick(t); t += 16; }

        var st = vm.State;
        double sides = vm switch
        {
            Engine.VmEngine e => e.GetNumberVar("sides"),
            Interpreter i => ToDouble(i.State.Vars.GetValueOrDefault("sides")),
            _ => 0
        };
        bool finished = vm switch
        {
            Interpreter i => i.IsFinished,
            _ => !vm.IsRunning
        };
        return new RunResult(st.Trail.Count, st.X, st.Y, st.Dir, sides, finished, st.Output.Count);
    }

    private static void Report(string label, RunResult r)
    {
        Console.WriteLine($"  {label}: 轨迹={r.Trail,2} 段  终点=({r.X:0.##},{r.Y:0.##})  朝向={r.Dir:0.##}°  sides={r.Sides}  结束={r.Finished}  输出={r.OutputLines} 行");
    }

    private static double ToDouble(object? o) => o switch
    {
        double d => d,
        int i => i,
        float f => f,
        string s => double.TryParse(s, out var v) ? v : 0,
        _ => 0
    };
}
