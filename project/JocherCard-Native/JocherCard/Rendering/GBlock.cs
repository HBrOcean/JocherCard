using System;
using System.Collections.Generic;
using System.Globalization;
using Avalonia;
using Avalonia.Media;
using JocherCard.Blocks;
using JocherCard.Models;
using JocherCard.Theme;

namespace JocherCard.Rendering;

/// <summary>布局后的一块积木的几何信息。</summary>
public sealed class GBlock
{
    public Block B = null!;
    public Rect Rect;                 // 整块外框
    public double W, H;
    public GBlock? Parent;            // 结构父块（值块的宿主 / 体的父块）
    public string ParentSlot = "";    // "body" / "else" / "input:xxx" / "stack"
    public List<Block> Owner = new(); // 所在的语句 list（语句块有效）
    public int OwnerIndex;

    public List<GBlock> BodyG = new();
    public List<GBlock> ElseG = new();
    public Dictionary<string, GBlock> InputG = new();
    public Dictionary<string, Rect> FieldRects = new();     // key -> 矩形
    public Dictionary<string, Rect> InputRects = new();     // key -> 空槽矩形
    public List<SegDraw> Segs = new();                      // 需要绘制的文字/字段
    public Geometry? Shape;                                 // 缓存的轮廓几何

    /// <summary>体的起始插入点（C 型块用）。</summary>
    public Point BodyStart => new(Rect.X + BS.Indent, Rect.Y + BS.HeaderH);
    public Point ElseStart => new(Rect.X + BS.Indent, Rect.Y + BS.HeaderH + BodyHeight + BS.ElseH);
    public double BodyHeight { get; set; }
    public double ElseHeight { get; set; }

    public Point TopConn => new(Rect.X + BS.NotchX, Rect.Y + 1);
    public Point BottomConn => new(Rect.X + BS.NotchX, Rect.Bottom - 1);

    public IEnumerable<GBlock> Everything()
    {
        yield return this;
        foreach (var c in BodyG) foreach (var x in c.Everything()) yield return x;
        foreach (var c in ElseG) foreach (var x in c.Everything()) yield return x;
        foreach (var c in InputG.Values) foreach (var x in c.Everything()) yield return x;
    }
}

public static class BS
{
    public const double HeaderH = 42;
    public const double ValueH = 34;
    public const double PadX = 13;
    public const double NotchX = 19;    // 凹口中心（相对块左）
    public const double NotchW = 26;
    public const double NotchD = 8;
    public const double Radius = 12.5;
    public const double Indent = 18;    // C 型左臂宽度
    public const double TailH = 17;     // C 型底条
    public const double ElseH = 28;     // else 分隔条
    public const double FontSize = 13.5;

    public static readonly Typeface Face = new(
        new FontFamily(Palette.FontStack), FontStyle.Normal, FontWeight.Medium);

    private static readonly Dictionary<string, FormattedText> MeasureCache = new();

    public static FormattedText Text(string s, double size = FontSize, IBrush? brush = null)
    {
        var key = s + "|" + size;
        if (!MeasureCache.TryGetValue(key, out var ft))
        {
            ft = new FormattedText(s ?? "", CultureInfo.CurrentCulture, FlowDirection.LeftToRight,
                Face, size, Brushes.Black);
            if (MeasureCache.Count > 4000) MeasureCache.Clear();
            MeasureCache[key] = ft;
        }
        return ft;
    }

    public static double TW(string s, double size = FontSize) => Text(s, size).WidthIncludingTrailingWhitespace;

    public static string NumText(double v)
    {
        if (Math.Abs(v - Math.Round(v)) < 1e-9) return ((long)Math.Round(v)).ToString();
        return v.ToString("0.##", CultureInfo.InvariantCulture);
    }

    public static IBrush BrushOf(string cat) => new SolidColorBrush(Color.Parse(Categories.ColorOf(cat)));

    public static Color ColorOf(string cat) => Color.Parse(Categories.ColorOf(cat));

    /// <summary>积木底部投影色（比主色暗一档），用于边框。</summary>
    public static Color Darken(Color c, double k = 0.78)
        => Color.FromRgb((byte)Math.Clamp(c.R * k, 0, 255), (byte)Math.Clamp(c.G * k, 0, 255), (byte)Math.Clamp(c.B * k, 0, 255));

    /// <summary>提亮（用于顶部渐变与高光）。</summary>
    public static Color Lighten(Color c, double k = 1.15)
        => Color.FromRgb((byte)Math.Clamp(c.R * k + 12, 0, 255), (byte)Math.Clamp(c.G * k + 12, 0, 255), (byte)Math.Clamp(c.B * k + 12, 0, 255));

    private static readonly Dictionary<string, IBrush> FillCache = new();
    private static readonly Dictionary<string, (IBrush fill, Pen edge)> StyleCache = new();

    /// <summary>积木的渐变填充 + 描边（按分类缓存）。</summary>
    public static (IBrush fill, Pen edge) StyleOf(string cat)
    {
        if (StyleCache.TryGetValue(cat, out var st)) return st;
        var c = ColorOf(cat);
        var g = new LinearGradientBrush
        {
            StartPoint = new RelativePoint(0, 0, RelativeUnit.Relative),
            EndPoint = new RelativePoint(0, 1, RelativeUnit.Relative),
            GradientStops =
            {
                new GradientStop(Lighten(c, 1.10), 0),
                new GradientStop(c, 0.42),
                new GradientStop(Darken(c, 0.90), 1)
            }
        };
        var pen = new Pen(new SolidColorBrush(Darken(c, 0.72)), 1.1);
        st = (g, pen);
        StyleCache[cat] = st;
        return st;
    }
}

public enum SegRole { Label, Num, Text, Drop, EmptySlot, Value }

public sealed class SegDraw
{
    public Rect Rect;
    public string Text = "";
    public SegRole Role;
    public string Key = "";
}
