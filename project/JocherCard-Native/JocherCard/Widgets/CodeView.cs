using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text.RegularExpressions;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Media;
using JocherCard.Theme;

namespace JocherCard.Widgets;

/// <summary>只读代码视图：行号 + 轻量语法高亮（自绘，不依赖第三方控件）。</summary>
public sealed class CodeView : Control
{
    private const double LineH = 19.6;
    private const double FontSize = 13.0;
    private const double GutterW = 58;

    private static readonly Typeface Face =
        new(new FontFamily(Palette.MonoStack), FontStyle.Normal, FontWeight.Normal);

    private static readonly HashSet<string> Keywords = new(StringComparer.Ordinal)
    {
        "using", "namespace", "class", "struct", "static", "void", "int", "double", "float", "bool",
        "boolean", "string", "String", "char", "long", "var", "const", "public", "private", "protected",
        "if", "else", "for", "while", "do", "break", "continue", "return", "new", "true", "false",
        "null", "nullptr", "this", "try", "catch", "import", "package", "final", "throw", "switch",
        "case", "default", "include", "define", "sizeof", "auto", "unsigned", "setup", "loop"
    };

    private static readonly Regex TokenRx = new(
        @"(//[^\n]*)|(""(?:\\.|[^""\\])*"")|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)|(\s+)|(.)",
        RegexOptions.Compiled);

    private sealed class Span
    {
        public string Text = "";
        public uint Color;
        public bool Italic;
    }

    private readonly List<List<Span>> _lines = new();
    private readonly Dictionary<string, FormattedText> _cache = new();
    private string _text = "";

    public CodeView()
    {
        ClipToBounds = true;
    }

    public string Text
    {
        get => _text;
        set
        {
            if (_text == value) return;
            _text = value ?? "";
            Rebuild();
            InvalidateMeasure();
            InvalidateVisual();
        }
    }

    private void Rebuild()
    {
        _lines.Clear();
        var rows = _text.Replace("\r\n", "\n").Split('\n');
        foreach (var row in rows)
        {
            var spans = new List<Span>();
            foreach (Match m in TokenRx.Matches(row))
            {
                var s = m.Value;
                if (s.Length == 0) continue;

                uint color;
                bool italic = false;

                if (m.Groups[1].Success) { color = 0xFF6A7A8C; italic = true; }          // 注释
                else if (m.Groups[2].Success) color = 0xFF9CD3A8;                        // 字符串
                else if (m.Groups[3].Success) color = 0xFFF2A06B;                        // 数字
                else if (m.Groups[4].Success)
                {
                    if (Keywords.Contains(s)) color = 0xFFC89BF0;                        // 关键字
                    else if (s.Length > 0 && char.IsUpper(s[0]) && s.Length > 1) color = 0xFF8FC6F5; // 类型/类名
                    else color = 0xFFD7DEE8;                                             // 标识符
                }
                else color = 0xFF8A94A6;                                                 // 符号

                spans.Add(new Span { Text = s, Color = color, Italic = italic });
            }
            _lines.Add(spans);
        }
        if (_cache.Count > 3000) _cache.Clear();
    }

    private FormattedText? Measure(string text, uint color, bool italic)
    {
        var key = text + "|" + color + "|" + italic;
        if (_cache.TryGetValue(key, out var ft)) return ft;
        try
        {
            ft = new FormattedText(text, CultureInfo.CurrentCulture, FlowDirection.LeftToRight,
                italic ? new Typeface(new FontFamily(Palette.MonoStack), FontStyle.Italic, FontWeight.Normal) : Face,
                FontSize, new SolidColorBrush(Color.FromUInt32(color)));
        }
        catch
        {
            return null;
        }
        _cache[key] = ft;
        return ft;
    }

    protected override Size MeasureOverride(Size availableSize)
    {
        double maxW = 420;
        foreach (var line in _lines)
        {
            double w = 0;
            foreach (var sp in line)
            {
                var ft = Measure(sp.Text, sp.Color, sp.Italic);
                if (ft != null) w += ft.WidthIncludingTrailingWhitespace;
            }
            if (w > maxW) maxW = w;
        }
        return new Size(maxW + GutterW + 18, _lines.Count * LineH + 14);
    }

    public override void Render(DrawingContext ctx)
    {
        ctx.FillRectangle(new SolidColorBrush(Color.Parse("#1B1F27")), new Rect(Bounds.Size));

        // 行号栏底色
        ctx.FillRectangle(new SolidColorBrush(Color.Parse("#171B22")),
            new Rect(0, 0, GutterW, Bounds.Height));

        for (int i = 0; i < _lines.Count; i++)
        {
            double y = i * LineH + 7;
            if (y > Bounds.Height + LineH) break;

            var num = new FormattedText((i + 1).ToString(), CultureInfo.CurrentCulture,
                FlowDirection.LeftToRight, Face, 11, new SolidColorBrush(Color.Parse("#4A5464")));
            ctx.DrawText(num, new Point(GutterW - 16 - num.Width, y + 0.6));

            double x = GutterW + 12;
            foreach (var sp in _lines[i])
            {
                var ft = Measure(sp.Text, sp.Color, sp.Italic);
                if (ft == null) continue;
                ctx.DrawText(ft, new Point(x, y));
                x += ft.WidthIncludingTrailingWhitespace;
            }
        }
    }
}
