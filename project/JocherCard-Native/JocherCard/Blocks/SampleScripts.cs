using System.Collections.Generic;
using JocherCard.Models;

namespace JocherCard.Blocks;

public static class SampleScripts
{
    public static Block New(string type)
    {
        var b = BlockDefs.Create(type);
        b.Category = BlockDefs.Of(type).Category;
        return b;
    }

    /// <summary>默认示例：for 循环画一个正方形，顺便演示变量。</summary>
    public static Script Starter()
    {
        var s = new Script();

        var main = New("main_entry");

        var decl = New("var_decl");
        decl.SetText("type", "int");
        decl.SetText("name", "sides");
        decl.Inputs["init"] = Num(0);

        var pen = New("turtle_pen");
        pen.SetText("state", "down");

        var loop = New("for");
        loop.SetText("i", "i");
        loop.Inputs["from"] = Num(0);
        loop.Inputs["to"] = Num(4);

        var fwd = New("turtle_forward");
        fwd.Inputs["n"] = Num(80);

        var right = New("turtle_right");
        right.Inputs["deg"] = Num(90);

        var inc = New("var_add");
        inc.SetText("name", "sides");
        inc.Inputs["value"] = Num(1);

        loop.Body.Add(fwd);
        loop.Body.Add(right);
        loop.Body.Add(inc);

        var pr = New("println");
        pr.Inputs["value"] = Text("四条边画完了");

        s.Stacks.Add(new List<Block> { main, decl, pen, loop, pr });
        return s;
    }

    /// <summary>第二个示例：Arduino 闪烁 LED。</summary>
    public static Script Blink()
    {
        var s = new Script();
        var main = New("main_entry");

        var pin = New("pin_mode");
        pin.Inputs["pin"] = Num(13);
        pin.SetText("mode", "OUTPUT");

        var loop = New("while");
        loop.Inputs["cond"] = Bool(true);

        var hi = New("digital_write");
        hi.Inputs["pin"] = Num(13);
        hi.SetText("val", "HIGH");

        var d1 = New("delay_ms");
        d1.Inputs["ms"] = Num(500);

        var lo = New("digital_write");
        lo.Inputs["pin"] = Num(13);
        lo.SetText("val", "LOW");

        var d2 = New("delay_ms");
        d2.Inputs["ms"] = Num(500);

        loop.Body.Add(hi);
        loop.Body.Add(d1);
        loop.Body.Add(lo);
        loop.Body.Add(d2);

        s.Stacks.Add(new List<Block> { main, pin, loop });
        return s;
    }

    public static Block Num(double v)
    {
        var b = New("num_lit");
        b.SetNum("v", v);
        return b;
    }

    public static Block Text(string t)
    {
        var b = New("text_lit");
        b.SetText("v", t);
        return b;
    }

    public static Block Bool(bool t)
    {
        // 条件积木：a == b 形式最直观，这里用 1 == 1 表示恒真
        var b = New("cmp");
        b.SetText("op", "==");
        b.Inputs["a"] = Num(1);
        b.Inputs["b"] = Num(1);
        return b;
    }
}
