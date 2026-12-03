using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Serialization;
using JocherCard.Blocks;

namespace JocherCard.Models;

public enum TargetLanguage { CSharp, Cpp, Java, Arduino }

public static class LangInfo
{
    public static string Ext(this TargetLanguage l) => l switch
    {
        TargetLanguage.CSharp => ".cs",
        TargetLanguage.Cpp => ".cpp",
        TargetLanguage.Java => ".java",
        TargetLanguage.Arduino => ".ino",
        _ => ".txt"
    };

    public static string Display(this TargetLanguage l) => l switch
    {
        TargetLanguage.CSharp => "C#",
        TargetLanguage.Cpp => "C++",
        TargetLanguage.Java => "Java",
        TargetLanguage.Arduino => "Arduino",
        _ => "?"
    };

    public static string Badge(this TargetLanguage l) => l switch
    {
        TargetLanguage.CSharp => "#7C3AED",
        TargetLanguage.Cpp => "#2563EB",
        TargetLanguage.Java => "#DC2626",
        TargetLanguage.Arduino => "#0E9F6E",
        _ => "#888"
    };

    /// <summary>把文件名转成合法的标识符（类名 / 单元名）。</summary>
    public static string Unit(string name)
    {
        var ok = new string(name.Where(c => char.IsLetterOrDigit(c) || c == '_').ToArray());
        if (ok.Length == 0) ok = "Main";
        if (char.IsDigit(ok[0])) ok = "N" + ok;
        return char.ToUpperInvariant(ok[0]) + ok[1..];
    }
}

/// <summary>一个积木节点。语句块之间靠所在的 List 顺序表示"下一个"。</summary>
public sealed class Block
{
    public string Id { get; set; } = NewId();
    public string Type { get; set; } = "";
    public Dictionary<string, double> Nums { get; set; } = new();
    public Dictionary<string, string> Texts { get; set; } = new();
    public Dictionary<string, Block> Inputs { get; set; } = new();
    public List<Block> Body { get; set; } = new();
    public List<Block> Else { get; set; } = new();

    /// <summary>是否处于"未连接到任何链"的浮动状态。</summary>
    public bool Detached { get; set; }

    public double X { get; set; }
    public double Y { get; set; }

    [JsonIgnore] public string Category { get; set; } = "control";

    public static string NewId() => Guid.NewGuid().ToString("N")[..8];

    public double Num(string key, double def = 0)
        => Nums.TryGetValue(key, out var v) ? v : def;

    public string Text(string key, string def = "")
        => Texts.TryGetValue(key, out var v) ? v : def;

    public double SetNum(string key, double v) { Nums[key] = v; return v; }
    public string SetText(string key, string v) { Texts[key] = v; return v; }

    public Block Clone()
    {
        var b = new Block
        {
            Id = NewId(),
            Type = Type,
            Detached = Detached,
            X = X,
            Y = Y,
            Nums = new Dictionary<string, double>(Nums),
            Texts = new Dictionary<string, string>(Texts),
        };
        foreach (var (k, v) in Inputs) b.Inputs[k] = v.Clone();
        foreach (var c in Body) b.Body.Add(c.Clone());
        foreach (var c in Else) b.Else.Add(c.Clone());
        return b;
    }

    /// <summary>本块直接持有、且会参与布局的子块（值输入）。</summary>
    public IEnumerable<Block> ValueChildren => Inputs.Values;
}

/// <summary>一个文件对应的一段积木脚本（可有多条互相独立的链）。</summary>
public sealed class Script
{
    /// <summary>顶层链集合。每条链是首尾相连的语句序列。浮动块也放在这里（首块 Detached=true）。</summary>
    public List<List<Block>> Stacks { get; set; } = new();

    public IEnumerable<Block> AllBlocks()
    {
        foreach (var stack in Stacks)
            foreach (var b in stack)
                foreach (var x in Walk(b))
                    yield return x;
    }

    public static IEnumerable<Block> Walk(Block root)
    {
        yield return root;
        foreach (var v in root.Inputs.Values)
            foreach (var c in Walk(v)) yield return c;
        foreach (var c in root.Body)
            foreach (var x in Walk(c)) yield return x;
        foreach (var c in root.Else)
            foreach (var x in Walk(c)) yield return x;
    }

    public List<Block> AddStack(Block head)
    {
        var list = new List<Block> { head };
        Stacks.Add(list);
        return list;
    }

    public bool IsEmpty => Stacks.Count == 0 || Stacks.All(s => s.Count == 0);

    public void RemoveEmptyStacks() => Stacks.RemoveAll(s => s.Count == 0);
}

public sealed class ProjectFile
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8];
    public string Name { get; set; } = "main";
    public TargetLanguage Lang { get; set; } = TargetLanguage.CSharp;
    public Script Script { get; set; } = new();

    public string UnitName => LangInfo.Unit(Name);

    /// <summary>导出文件名。Java 要求公共类名与文件名一致，这里统一对齐。</summary>
    public string FileName => Lang == TargetLanguage.Java ? UnitName + Lang.Ext() : Name + Lang.Ext();
}

public sealed class Project
{
    public string Name { get; set; } = "未命名项目";
    public List<ProjectFile> Files { get; set; } = new();
    public int SelectedIndex { get; set; }

    [JsonIgnore] public string? RootPath { get; set; }

    public ProjectFile? Selected =>
        SelectedIndex >= 0 && SelectedIndex < Files.Count ? Files[SelectedIndex] : null;

    public static Project CreateDefault()
    {
        var p = new Project();
        p.Files.Add(new ProjectFile { Name = "main", Lang = TargetLanguage.CSharp, Script = SampleScripts.Starter() });
        return p;
    }
}
