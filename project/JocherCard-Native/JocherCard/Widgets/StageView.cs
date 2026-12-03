using System;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Media;
using JocherCard.Runtime;
using JocherCard.Theme;

namespace JocherCard.Widgets;

/// <summary>效果展示区：虚拟舞台，实时渲染解释器的角色与轨迹。</summary>
public sealed class StageView : Control
{
    public const double WorldW = 440;
    public const double WorldH = 350;

    private IVm? _vm;

    public StageView()
    {
        ClipToBounds = true;
        Focusable = false;
    }

    public IVm? Interpreter
    {
        get => _vm;
        set { _vm = value; InvalidateVisual(); }
    }

    public override void Render(DrawingContext ctx)
    {
        var b = Bounds;
        var bg = new Rect(0, 0, b.Width, b.Height);
        ctx.FillRectangle(Palette.PanelAlt, bg);

        double scale = Math.Min((b.Width - 24) / WorldW, (b.Height - 24) / WorldH);
        if (scale <= 0) return;
        double cx = b.Width / 2, cy = b.Height / 2;

        Point ToScreen(double x, double y) => new(cx + x * scale, cy - y * scale);

        DrawGrid(ctx, scale, cx, cy);

        if (_vm == null) return;
        var st = _vm.State;

        // 轨迹
        foreach (var seg in st.Trail)
        {
            var p1 = ToScreen(seg.X1, seg.Y1);
            var p2 = ToScreen(seg.X2, seg.Y2);
            var pen = new Pen(new SolidColorBrush(ColorOf(seg.Color)), Math.Max(1.6, 2.4 * scale), lineCap: PenLineCap.Round);
            ctx.DrawLine(pen, p1, p2);
        }

        // 角色
        var pos = ToScreen(st.X, st.Y);
        double rad = st.Dir * Math.PI / 180.0;
        using (ctx.PushTransform(Matrix.CreateRotation(rad) * Matrix.CreateTranslation(pos.X, pos.Y)))
        {
            var tri = new StreamGeometry();
            using (var c = tri.Open())
            {
                c.BeginFigure(new Point(0, -15), true);
                c.LineTo(new Point(-10.5, 11));
                c.LineTo(new Point(0, 6));
                c.LineTo(new Point(10.5, 11));
                c.EndFigure(true);
            }
            ctx.DrawGeometry(new SolidColorBrush(Color.Parse("#E8703A")),
                new Pen(new SolidColorBrush(Color.Parse("#B04E1F")), 1.5), tri);
        }
        ctx.DrawEllipse(null, new Pen(new SolidColorBrush(Color.FromArgb(70, 232, 112, 58)), 1),
            pos, 18, 18);

        DrawLeds(ctx, st, b);
        DrawReadout(ctx, st, b);
    }

    private static void DrawGrid(DrawingContext ctx, double scale, double cx, double cy)
    {
        var faint = new Pen(new SolidColorBrush(Color.FromArgb(16, 90, 100, 115)), 1);
        var axis = new Pen(new SolidColorBrush(Color.FromArgb(46, 90, 100, 115)), 1.2);

        for (double x = -WorldW / 2; x <= WorldW / 2; x += 40)
        {
            var sx = cx + x * scale;
            ctx.DrawLine(faint, new Point(sx, cy - WorldH / 2 * scale), new Point(sx, cy + WorldH / 2 * scale));
        }
        for (double y = -WorldH / 2; y <= WorldH / 2; y += 40)
        {
            var sy = cy - y * scale;
            ctx.DrawLine(faint, new Point(cx - WorldW / 2 * scale, sy), new Point(cx + WorldW / 2 * scale, sy));
        }

        ctx.DrawLine(axis, new Point(cx, cy - WorldH / 2 * scale), new Point(cx, cy + WorldH / 2 * scale));
        ctx.DrawLine(axis, new Point(cx - WorldW / 2 * scale, cy), new Point(cx + WorldW / 2 * scale, cy));
    }

    private static void DrawLeds(DrawingContext ctx, RunState st, Rect b)
    {
        double x = b.Width - 8 - st.Leds.Length * 20;
        double y = b.Height - 34;
        for (int i = 0; i < st.Leds.Length; i++)
        {
            int v = Math.Clamp(st.Leds[i], 0, 255);
            var col = Color.FromArgb((byte)Math.Max(28, v), 31, 169, 122);
            var r = new Rect(x + i * 20, y, 14, 14);
            ctx.DrawRectangle(new SolidColorBrush(col),
                new Pen(new SolidColorBrush(Color.FromArgb(90, 40, 60, 55)), 1), r, 4, 4);
        }
    }

    private static void DrawReadout(DrawingContext ctx, RunState st, Rect b)
    {
        var ft = BS2.Text($"x {st.X:0.#}   y {st.Y:0.#}   朝向 {st.Dir:0.#}°");
        ctx.DrawText(ft, new Point(12, b.Height - 30));

        var dot = st.Pen ? Color.Parse("#E8703A") : Color.Parse("#B9BEC6");
        ctx.DrawEllipse(new SolidColorBrush(dot), null, new Point(12 + ft.Width + 16, b.Height - 30 + ft.Height / 2), 5, 5);
    }

    public static Color ColorOf(string name) => name switch
    {
        "红" => Color.Parse("#E0433A"),
        "橙" => Color.Parse("#E8883A"),
        "蓝" => Color.Parse("#2F6BE4"),
        "绿" => Color.Parse("#1FA97A"),
        "紫" => Color.Parse("#8B5CF6"),
        "黑" => Color.Parse("#2B2F36"),
        _ => Color.Parse("#2F6BE4")
    };

    /// <summary>舞台上的小字排版（与积木渲染解耦）。</summary>
    private static class BS2
    {
        private static readonly Typeface Face = new(new FontFamily(Palette.MonoStack), FontStyle.Normal, FontWeight.Normal);
        private static readonly System.Collections.Generic.Dictionary<string, FormattedText> Cache = new();

        public static FormattedText Text(string s, double size = 11.5)
        {
            var key = s + size;
            if (Cache.TryGetValue(key, out var ft)) return ft;
            ft = new FormattedText(s, System.Globalization.CultureInfo.CurrentCulture,
                FlowDirection.LeftToRight, Face, size, new SolidColorBrush(Color.Parse("#7C8088")));
            if (Cache.Count > 500) Cache.Clear();
            Cache[key] = ft;
            return ft;
        }
    }
}
