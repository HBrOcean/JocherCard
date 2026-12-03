using System;
using System.Collections.Generic;
using System.Linq;
using JocherCard.Models;

namespace JocherCard.Blocks;

public enum BlockKind { Hat, Statement, CBlock, Value }

public enum SegKind { Label, Num, Text, Drop, Input }

public sealed class Segment
{
    public SegKind Kind { get; init; }
    public string Text { get; init; } = "";
    /// <summary>字段名（Num/Text/Drop），或输入槽名（Input）。</summary>
    public string Key { get; init; } = "";
    public double Default { get; init; }
    public string DefaultText { get; init; } = "";
    public string[] Options { get; init; } = Array.Empty<string>();

    public static Segment Label(string t) => new() { Kind = SegKind.Label, Text = t };
    public static Segment Num(string key, double def) => new() { Kind = SegKind.Num, Key = key, Default = def };
    public static Segment TextSlot(string key, string def) => new() { Kind = SegKind.Text, Key = key, DefaultText = def };
    public static Segment Drop(string key, string def, string[] opts) => new() { Kind = SegKind.Drop, Key = key, DefaultText = def, Options = opts };
    public static Segment Input(string key) => new() { Kind = SegKind.Input, Key = key };
}

public sealed class BlockDef
{
    public string Type { get; init; } = "";
    public BlockKind Kind { get; init; }
    public string Category { get; init; } = "loop";
    public Segment[] Segments { get; init; } = Array.Empty<Segment>();
    public bool HasElse { get; init; }
    /// <summary>调色板上的一句术语说明（悬停提示）。</summary>
    public string Hint { get; init; } = "";
    /// <summary>调色板显示名。</summary>
    public string Label { get; init; } = "";
}

public static class Categories
{
    public static readonly (string Key, string Name, string Color)[] All =
    {
        ("structure", "程序结构", "#7C5CE0"),
        ("var",       "变量",     "#E8A33D"),
        ("io",        "输入输出", "#10B981"),
        ("cond",      "条件",     "#EF5350"),
        ("loop",      "循环",     "#FB8C42"),
        ("math",      "运算",     "#3B82F6"),
        ("array",     "数组",     "#06B6D4"),
        ("func",      "函数",     "#8B5CF6"),
        ("hw",        "硬件",     "#64748B"),
        ("turtle",    "绘图",     "#EC4899"),
    };

    public static string ColorOf(string cat)
        => All.FirstOrDefault(c => c.Key == cat).Color ?? "#8A8F98";

    public static string NameOf(string cat)
        => All.FirstOrDefault(c => c.Key == cat).Name ?? cat;
}

public static class BlockDefs
{
    public static readonly Dictionary<string, BlockDef> Map = new();

    private static void Add(BlockDef d) => Map[d.Type] = d;

    static BlockDefs()
    {
        // ══════ 程序结构 ══════
        Add(new BlockDef
        {
            Type = "main_entry", Kind = BlockKind.Hat, Category = "structure", Label = "Main()",
            Hint = "程序入口：C#/Java 的 Main，C++ 的 int main，Arduino 的 setup",
            Segments = new[] { Segment.Label("程序入口 Main()") }
        });

        Add(new BlockDef
        {
            Type = "return", Kind = BlockKind.Statement, Category = "structure", Label = "return 值",
            Hint = "从函数返回一个值",
            Segments = new[] { Segment.Label("return"), Segment.Input("value") }
        });

        // ══════ 变量 ══════
        Add(new BlockDef
        {
            Type = "var_decl", Kind = BlockKind.Statement, Category = "var", Label = "int x = 0",
            Hint = "声明并初始化变量",
            Segments = new[]
            {
                Segment.Drop("type", "int", new[] { "int", "double", "string", "bool" }),
                Segment.TextSlot("name", "x"),
                Segment.Label("="),
                Segment.Input("init")
            }
        });

        Add(new BlockDef
        {
            Type = "var_set", Kind = BlockKind.Statement, Category = "var", Label = "x = 值",
            Hint = "给变量赋值",
            Segments = new[] { Segment.TextSlot("name", "x"), Segment.Label("="), Segment.Input("value") }
        });

        Add(new BlockDef
        {
            Type = "var_add", Kind = BlockKind.Statement, Category = "var", Label = "x += 1",
            Hint = "变量自增（x += n）",
            Segments = new[] { Segment.TextSlot("name", "x"), Segment.Label("+="), Segment.Input("value") }
        });

        Add(new BlockDef
        {
            Type = "var_get", Kind = BlockKind.Value, Category = "var", Label = "变量值",
            Hint = "读取变量的值",
            Segments = new[] { Segment.TextSlot("name", "x") }
        });

        // ══════ 输入输出 ══════
        Add(new BlockDef
        {
            Type = "println", Kind = BlockKind.Statement, Category = "io", Label = "println(...)",
            Hint = "Console.WriteLine / std::cout / System.out.println / Serial.println",
            Segments = new[] { Segment.Label("println"), Segment.Input("value") }
        });

        Add(new BlockDef
        {
            Type = "print", Kind = BlockKind.Statement, Category = "io", Label = "print(...)",
            Hint = "不换行输出",
            Segments = new[] { Segment.Label("print"), Segment.Input("value") }
        });

        Add(new BlockDef
        {
            Type = "read_line", Kind = BlockKind.Value, Category = "io", Label = "读一行",
            Hint = "Console.ReadLine / getline / Scanner.nextLine",
            Segments = new[] { Segment.Label("readLine()") }
        });

        // ══════ 条件 ══════
        Add(new BlockDef
        {
            Type = "if", Kind = BlockKind.CBlock, Category = "cond", Label = "if (...)",
            Hint = "条件成立时执行",
            Segments = new[] { Segment.Label("if"), Segment.Input("cond") }
        });

        Add(new BlockDef
        {
            Type = "if_else", Kind = BlockKind.CBlock, Category = "cond", Label = "if / else", HasElse = true,
            Hint = "条件成立 else 分支",
            Segments = new[] { Segment.Label("if"), Segment.Input("cond") }
        });

        Add(new BlockDef
        {
            Type = "cmp", Kind = BlockKind.Value, Category = "cond", Label = "a == b",
            Hint = "比较两个值，返回 bool",
            Segments = new[]
            {
                Segment.Input("a"),
                Segment.Drop("op", "==", new[] { "==", "!=", ">", "<", ">=", "<=" }),
                Segment.Input("b")
            }
        });

        Add(new BlockDef
        {
            Type = "logic", Kind = BlockKind.Value, Category = "cond", Label = "a && b",
            Hint = "逻辑与 / 或 / 非",
            Segments = new[]
            {
                Segment.Input("a"),
                Segment.Drop("op", "&&", new[] { "&&", "||" }),
                Segment.Input("b")
            }
        });

        Add(new BlockDef
        {
            Type = "logic_not", Kind = BlockKind.Value, Category = "cond", Label = "!a",
            Hint = "逻辑取反",
            Segments = new[] { Segment.Label("!"), Segment.Input("a") }
        });

        // ══════ 循环 ══════
        Add(new BlockDef
        {
            Type = "for", Kind = BlockKind.CBlock, Category = "loop", Label = "for (...)",
            Hint = "for (int i = a; i < b; i++)",
            Segments = new[]
            {
                Segment.Label("for"),
                Segment.TextSlot("i", "i"),
                Segment.Label("="),
                Segment.Input("from"),
                Segment.Label("到"),
                Segment.Input("to")
            }
        });

        Add(new BlockDef
        {
            Type = "while", Kind = BlockKind.CBlock, Category = "loop", Label = "while (...)",
            Hint = "条件成立时反复执行",
            Segments = new[] { Segment.Label("while"), Segment.Input("cond") }
        });

        Add(new BlockDef
        {
            Type = "break", Kind = BlockKind.Statement, Category = "loop", Label = "break",
            Hint = "跳出最近的一层循环", Segments = new[] { Segment.Label("break") }
        });

        Add(new BlockDef
        {
            Type = "continue", Kind = BlockKind.Statement, Category = "loop", Label = "continue",
            Hint = "跳过本轮剩余部分，进入下一轮", Segments = new[] { Segment.Label("continue") }
        });

        // ══════ 运算 ══════
        Add(new BlockDef
        {
            Type = "num_lit", Kind = BlockKind.Value, Category = "math", Label = "数字",
            Segments = new[] { Segment.Num("v", 0) }
        });

        Add(new BlockDef
        {
            Type = "text_lit", Kind = BlockKind.Value, Category = "math", Label = "\"文本\"",
            Segments = new[] { Segment.TextSlot("v", "hello") }
        });

        Add(new BlockDef
        {
            Type = "arith", Kind = BlockKind.Value, Category = "math", Label = "a + b",
            Hint = "四则运算与取余",
            Segments = new[]
            {
                Segment.Input("a"),
                Segment.Drop("op", "+", new[] { "+", "-", "*", "/", "%" }),
                Segment.Input("b")
            }
        });

        Add(new BlockDef
        {
            Type = "math_fn", Kind = BlockKind.Value, Category = "math", Label = "Math.xxx()",
            Hint = "Math.Floor / Abs / Sqrt / Pow 等",
            Segments = new[]
            {
                Segment.Drop("fn", "Floor", new[] { "Floor", "Ceiling", "Round", "Abs", "Sqrt" }),
                Segment.Label("("),
                Segment.Input("a"),
                Segment.Label(")")
            }
        });

        Add(new BlockDef
        {
            Type = "random_int", Kind = BlockKind.Value, Category = "math", Label = "随机整数",
            Hint = "Random.Next / rand() / Math.random",
            Segments = new[]
            {
                Segment.Label("Random"),
                Segment.Label("("),
                Segment.Input("min"),
                Segment.Label(","),
                Segment.Input("max"),
                Segment.Label(")")
            }
        });

        Add(new BlockDef
        {
            Type = "cast_int", Kind = BlockKind.Value, Category = "math", Label = "(int)值",
            Hint = "强制转换为整数",
            Segments = new[] { Segment.Label("(int)"), Segment.Input("a") }
        });

        // ══════ 数组 ══════
        Add(new BlockDef
        {
            Type = "array_decl", Kind = BlockKind.Statement, Category = "array", Label = "int[] a = new[n]",
            Hint = "声明数组并分配长度",
            Segments = new[]
            {
                Segment.Drop("type", "int", new[] { "int", "double", "string" }),
                Segment.Label("[]"),
                Segment.TextSlot("name", "arr"),
                Segment.Label("="),
                Segment.Input("size")
            }
        });

        Add(new BlockDef
        {
            Type = "array_set", Kind = BlockKind.Statement, Category = "array", Label = "a[i] = 值",
            Hint = "给数组元素赋值",
            Segments = new[]
            {
                Segment.TextSlot("name", "arr"),
                Segment.Label("["),
                Segment.Input("index"),
                Segment.Label("] ="),
                Segment.Input("value")
            }
        });

        Add(new BlockDef
        {
            Type = "array_get", Kind = BlockKind.Value, Category = "array", Label = "a[i]",
            Hint = "读取数组元素",
            Segments = new[]
            {
                Segment.TextSlot("name", "arr"),
                Segment.Label("["),
                Segment.Input("index"),
                Segment.Label("]")
            }
        });

        Add(new BlockDef
        {
            Type = "array_len", Kind = BlockKind.Value, Category = "array", Label = "a.Length",
            Hint = "数组长度：Array.Length / arr.length",
            Segments = new[] { Segment.TextSlot("name", "arr"), Segment.Label(".Length") }
        });

        // ══════ 函数 ══════
        Add(new BlockDef
        {
            Type = "func_def", Kind = BlockKind.CBlock, Category = "func", Label = "void f() { }",
            Hint = "定义一个函数（参数写成 int a, double b）",
            Segments = new[]
            {
                Segment.Drop("ret", "void", new[] { "void", "int", "double", "string", "bool" }),
                Segment.TextSlot("name", "myFunc"),
                Segment.Label("("),
                Segment.TextSlot("params", ""),
                Segment.Label(")")
            }
        });

        Add(new BlockDef
        {
            Type = "func_call", Kind = BlockKind.Statement, Category = "func", Label = "f()",
            Hint = "调用一个函数",
            Segments = new[]
            {
                Segment.TextSlot("name", "myFunc"),
                Segment.Label("("),
                Segment.TextSlot("args", ""),
                Segment.Label(")")
            }
        });

        // ══════ 硬件（Arduino） ══════
        Add(new BlockDef
        {
            Type = "pin_mode", Kind = BlockKind.Statement, Category = "hw", Label = "pinMode(...)",
            Hint = "设置引脚模式（仅 Arduino 生效，其它语言生成注释）",
            Segments = new[]
            {
                Segment.Label("pinMode"),
                Segment.Label("("),
                Segment.Input("pin"),
                Segment.Label(","),
                Segment.Drop("mode", "OUTPUT", new[] { "OUTPUT", "INPUT", "INPUT_PULLUP" }),
                Segment.Label(")")
            }
        });

        Add(new BlockDef
        {
            Type = "digital_write", Kind = BlockKind.Statement, Category = "hw", Label = "digitalWrite(...)",
            Hint = "输出高低电平",
            Segments = new[]
            {
                Segment.Label("digitalWrite"),
                Segment.Label("("),
                Segment.Input("pin"),
                Segment.Label(","),
                Segment.Drop("val", "HIGH", new[] { "HIGH", "LOW" }),
                Segment.Label(")")
            }
        });

        Add(new BlockDef
        {
            Type = "analog_write", Kind = BlockKind.Statement, Category = "hw", Label = "analogWrite(...)",
            Hint = "输出 PWM（0~255）",
            Segments = new[]
            {
                Segment.Label("analogWrite"),
                Segment.Label("("),
                Segment.Input("pin"),
                Segment.Label(","),
                Segment.Input("value"),
                Segment.Label(")")
            }
        });

        Add(new BlockDef
        {
            Type = "delay_ms", Kind = BlockKind.Statement, Category = "hw", Label = "delay(ms)",
            Hint = "延时：delay / Thread.Sleep / sleep_for",
            Segments = new[] { Segment.Label("delay"), Segment.Label("("), Segment.Input("ms"), Segment.Label(")") }
        });

        // ══════ 绘图（效果展示） ══════
        Add(new BlockDef
        {
            Type = "turtle_forward", Kind = BlockKind.Statement, Category = "turtle", Label = "forward(n)",
            Hint = "画笔向前移动 n 个单位（舞台演示）",
            Segments = new[] { Segment.Label("forward"), Segment.Label("("), Segment.Input("n"), Segment.Label(")") }
        });

        Add(new BlockDef
        {
            Type = "turtle_right", Kind = BlockKind.Statement, Category = "turtle", Label = "right(deg)",
            Hint = "顺时针旋转 deg 度",
            Segments = new[] { Segment.Label("right"), Segment.Label("("), Segment.Input("deg"), Segment.Label(")") }
        });

        Add(new BlockDef
        {
            Type = "turtle_pen", Kind = BlockKind.Statement, Category = "turtle", Label = "pen(down|up)",
            Hint = "落笔 / 抬笔",
            Segments = new[] { Segment.Label("pen"), Segment.Label("("), Segment.Drop("state", "down", new[] { "down", "up" }), Segment.Label(")") }
        });

        Add(new BlockDef
        {
            Type = "turtle_color", Kind = BlockKind.Statement, Category = "turtle", Label = "color(颜色)",
            Hint = "设置画笔颜色",
            Segments = new[]
            {
                Segment.Label("color"),
                Segment.Label("("),
                Segment.Drop("color", "蓝", new[] { "红", "橙", "蓝", "绿", "紫", "黑" }),
                Segment.Label(")")
            }
        });

        Add(new BlockDef
        {
            Type = "turtle_clear", Kind = BlockKind.Statement, Category = "turtle", Label = "clear()",
            Hint = "清空舞台轨迹",
            Segments = new[] { Segment.Label("clear()") }
        });
    }

    public static BlockDef Of(string type)
        => Map.TryGetValue(type, out var d) ? d : new BlockDef { Type = type, Kind = BlockKind.Statement, Category = "loop" };

    public static Block Create(string type)
    {
        var def = Of(type);
        var b = new Block { Type = type };
        foreach (var s in def.Segments)
        {
            switch (s.Kind)
            {
                case SegKind.Num: b.Nums[s.Key] = s.Default; break;
                case SegKind.Text: b.Texts[s.Key] = s.DefaultText; break;
                case SegKind.Drop: b.Texts[s.Key] = s.DefaultText; break;
            }
        }
        // 新积木默认带一点占位输入，避免空槽太干
        if (type == "var_decl") b.Inputs["init"] = Create("num_lit");
        return b;
    }
}
