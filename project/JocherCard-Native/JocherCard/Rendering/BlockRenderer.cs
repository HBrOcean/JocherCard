using System;
using System.Collections.Generic;
using System.Linq;
using Avalonia;
using Avalonia.Media;
using JocherCard.Blocks;
using JocherCard.Models;
using JocherCard.Rendering;
using JocherCard.Theme;

namespace JocherCard.Rendering;

/// <summary>积木的测量、布局、绘制、命中测试与吸附计算。</summary>
public sealed class BlockRenderer
{
    private readonly Dictionary<string, Size> _measureCache = new();

    public const double StackStartX = 70;
    public const double StackStartY = 46;

    public void Invalidate() => _measureCache.Clear();

    // ────────────────────────────── 测量 ──────────────────────────────

    public Size Measure(Block b)
    {
        if (_measureCache.TryGetValue(b.Id, out var cached)) return cached;

        var def = BlockDefs.Of(b.Type);
        double w = BS.PadX * 2;
        double h;

        if (def.Kind == BlockKind.Value)
        {
            foreach (var seg in def.Segments) w += SegWidth(b, seg) + 4;
            h = BS.ValueH;
        }
        else
        {
            foreach (var seg in def.Segments) w += SegWidth(b, seg) + 4;
            if (def.Kind == BlockKind.CBlock)
            {
                double bodyH = Math.Max(StackHeight(b.Body), 46);
                h = BS.HeaderH + bodyH + BS.TailH;
                if (def.HasElse)
                {
                    double elseH = Math.Max(StackHeight(b.Else), 46);
                    h += BS.ElseH + elseH;
                    w = Math.Max(w, BS.Indent + MaxStackWidth(b.Else) + 6);
                }
                w = Math.Max(w, BS.Indent + MaxStackWidth(b.Body) + 6);
            }
            else h = BS.HeaderH;
        }

        var size = new Size(Math.Ceiling(w) + 1, Math.Ceiling(h));
        _measureCache[b.Id] = size;
        return size;
    }

    private double StackHeight(List<Block> list)
    {
        double h = 0;
        foreach (var b in list) h += Measure(b).Height;
        return h;
    }

    private double MaxStackWidth(List<Block> list)
    {
        double w = 0;
        foreach (var b in list) w = Math.Max(w, Measure(b).Width);
        return w;
    }

    private double SegWidth(Block b, Segment seg)
    {
        switch (seg.Kind)
        {
            case SegKind.Label:
                return BS.TW(seg.Text);
            case SegKind.Num:
                return Math.Max(34, BS.TW(BS.NumText(b.Num(seg.Key))) + 20);
            case SegKind.Text:
                return Math.Max(44, BS.TW(b.Text(seg.Key, seg.DefaultText)) + 20);
            case SegKind.Drop:
                return Math.Max(46, BS.TW(b.Text(seg.Key, seg.DefaultText)) + 32);
            case SegKind.Input:
                return b.Inputs.TryGetValue(seg.Key, out var child)
                    ? Measure(child).Width + 10
                    : 40;
            default: return 0;
        }
    }

    public GBlock PlaceSingle(Block b, double x, double y, List<GBlock> all)
        => PlaceBlock(b, x, y, new List<Block>(), -1, null, "stack", all);

    // ────────────────────────────── 布局 ──────────────────────────────

    public GBlock? Build(Script script, List<GBlock> all)
    {
        all.Clear();
        GBlock? first = null;
        double cursorY = StackStartY;

        foreach (var stack in script.Stacks)
        {
            if (stack.Count == 0) continue;

            double x, y;
            if (stack[0].Detached)
            {
                x = stack[0].X;
                y = stack[0].Y;
            }
            else
            {
                x = StackStartX;
                y = cursorY;
                double hh = 0;
                foreach (var b in stack) hh += Measure(b).Height;
                cursorY += hh + 26;
            }

            var g = PlaceStack(stack, x, y, null, "stack", all);
            first ??= g;
        }
        return first;
    }

    private GBlock? PlaceStack(List<Block> stack, double x, double y, GBlock? parent, string slot, List<GBlock> all)
    {
        GBlock? first = null;
        double cy = y;
        for (int i = 0; i < stack.Count; i++)
        {
            var g = PlaceBlock(stack[i], x, cy, stack, i, parent, slot, all);
            first ??= g;
            cy += g.H;
        }
        return first;
    }

    private GBlock PlaceBlock(Block b, double x, double y, List<Block> owner, int idx,
        GBlock? parent, string slot, List<GBlock> all)
    {
        var def = BlockDefs.Of(b.Type);
        var size = Measure(b);
        var g = new GBlock
        {
            B = b,
            W = size.Width,
            H = size.Height,
            Parent = parent,
            ParentSlot = slot,
            Owner = owner,
            OwnerIndex = idx,
            Rect = new Rect(x, y, size.Width, size.Height)
        };
        if (def.Kind == BlockKind.CBlock)
        {
            g.BodyHeight = Math.Max(StackHeight(b.Body), 46);
            g.ElseHeight = def.HasElse ? Math.Max(StackHeight(b.Else), 46) : 0;
        }
        all.Add(g);

        double cx = x + BS.PadX;
        foreach (var seg in def.Segments)
        {
            double sw = SegWidth(b, seg);
            var segRect = new Rect(cx, y, sw, BS.HeaderH);

            switch (seg.Kind)
            {
                case SegKind.Label:
                    g.Segs.Add(new SegDraw { Rect = segRect, Text = seg.Text, Role = SegRole.Label });
                    break;

                case SegKind.Num:
                    g.FieldRects[seg.Key] = new Rect(cx, y + (BS.HeaderH - 25) / 2, sw, 25);
                    g.Segs.Add(new SegDraw
                    {
                        Rect = segRect, Text = BS.NumText(b.Num(seg.Key)), Role = SegRole.Num, Key = seg.Key
                    });
                    break;

                case SegKind.Text:
                case SegKind.Drop:
                    g.FieldRects[seg.Key] = new Rect(cx, y + (BS.HeaderH - 25) / 2, sw, 25);
                    g.Segs.Add(new SegDraw
                    {
                        Rect = segRect, Text = b.Text(seg.Key, seg.DefaultText),
                        Role = seg.Kind == SegKind.Text ? SegRole.Text : SegRole.Drop, Key = seg.Key
                    });
                    break;

                case SegKind.Input:
                    if (b.Inputs.TryGetValue(seg.Key, out var child) && child != null)
                    {
                        var cs = Measure(child);
                        var cg = PlaceBlock(child, cx + 5, y + (BS.HeaderH - cs.Height) / 2,
                            new List<Block>(), -1, g, "input:" + seg.Key, all);
                        g.InputG[seg.Key] = cg;
                    }
                    else
                    {
                        var slotRect = new Rect(cx + 3, y + (BS.HeaderH - 20) / 2, 34, 20);
                        g.InputRects[seg.Key] = slotRect;
                        g.Segs.Add(new SegDraw { Rect = slotRect, Role = SegRole.EmptySlot, Key = seg.Key });
                    }
                    break;
            }

            cx += sw + 4;
        }

        if (def.Kind == BlockKind.CBlock)
        {
            PlaceStack(b.Body, x + BS.Indent, y + BS.HeaderH, g, "body", all);
            if (def.HasElse)
                PlaceStack(b.Else, x + BS.Indent, y + BS.HeaderH + g.BodyHeight + BS.ElseH, g, "else", all);
        }

        return g;
    }

    // ────────────────────────────── 形状 ──────────────────────────────

    public static Geometry BuildShape(GBlock g)
    {
        if (g.Shape != null) return g.Shape;
        var def = BlockDefs.Of(g.B.Type);
        g.Shape = def.Kind switch
        {
            BlockKind.Value => ValueShape(g.Rect),
            BlockKind.CBlock => CShape(g, def.HasElse),
            _ => StmtShape(g.Rect)
        };
        return g.Shape;
    }

    private static void TopEdge(StreamGeometryContext c, double x, double y, double w, bool notch)
    {
        double r = BS.Radius;
        double nx1 = x + BS.NotchX - BS.NotchW / 2;
        double nx2 = nx1 + BS.NotchW;
        double d = BS.NotchD;

        c.BeginFigure(new Point(x + r, y), true);
        if (notch && w > nx2 - x + 14)
        {
            c.LineTo(new Point(nx1 - 3, y));
            c.QuadraticBezierTo(new Point(nx1, y), new Point(nx1 + 0.5, y + d));
            c.LineTo(new Point(nx1 + 3, y + d));
            c.LineTo(new Point(nx2 - 3, y + d));
            c.QuadraticBezierTo(new Point(nx2, y + d), new Point(nx2 + 0.5, y));
            c.LineTo(new Point(nx2 + 3, y));
        }
        c.LineTo(new Point(x + w - r, y));
        c.QuadraticBezierTo(new Point(x + w, y), new Point(x + w, y + r));
    }

    /// <summary>底边凸舌（从右向左经过底边时向下凸出，正好嵌进下一块的顶部凹口）。</summary>
    private static void TabEdge(StreamGeometryContext c, double x, double yBottom)
    {
        double nx1 = x + BS.NotchX - BS.NotchW / 2;
        double nx2 = nx1 + BS.NotchW;
        double d = BS.NotchD;
        c.LineTo(new Point(nx2 - 2, yBottom));
        c.QuadraticBezierTo(new Point(nx2 - 0.5, yBottom), new Point(nx2 - 1, yBottom + d));
        c.LineTo(new Point(nx1 + 1, yBottom + d));
        c.QuadraticBezierTo(new Point(nx1 + 0.5, yBottom), new Point(nx1 + 2, yBottom));
    }

    private static Geometry StmtShape(Rect r)
    {
        var sg = new StreamGeometry();
        using (var c = sg.Open())
        {
            double x = r.X, y = r.Y, w = r.Width, h = r.Height, rad = BS.Radius;
            TopEdge(c, x, y, w, true);
            c.LineTo(new Point(x + w, y + h - rad));
            c.QuadraticBezierTo(new Point(x + w, y + h), new Point(x + w - rad, y + h));
            TabEdge(c, x, y + h);
            c.LineTo(new Point(x + rad, y + h));
            c.QuadraticBezierTo(new Point(x, y + h), new Point(x, y + h - rad));
            c.LineTo(new Point(x, y + rad));
            c.QuadraticBezierTo(new Point(x, y), new Point(x + rad, y));
            c.EndFigure(true);
        }
        return sg;
    }

    private static Geometry ValueShape(Rect r)
    {
        var sg = new StreamGeometry();
        using (var c = sg.Open())
        {
            double x = r.X, y = r.Y, w = r.Width, h = r.Height, rad = 9;
            c.BeginFigure(new Point(x + rad, y), true);
            c.LineTo(new Point(x + w - rad, y));
            c.QuadraticBezierTo(new Point(x + w, y), new Point(x + w, y + rad));
            c.LineTo(new Point(x + w, y + h - rad));
            c.QuadraticBezierTo(new Point(x + w, y + h), new Point(x + w - rad, y + h));
            c.LineTo(new Point(x + rad, y + h));
            c.QuadraticBezierTo(new Point(x, y + h), new Point(x, y + h - rad));
            c.LineTo(new Point(x, y + rad));
            c.QuadraticBezierTo(new Point(x, y), new Point(x + rad, y));
            c.EndFigure(true);
        }
        return sg;
    }

    private static Geometry CShape(GBlock g, bool hasElse)
    {
        var sg = new StreamGeometry();
        using (var c = sg.Open())
        {
            double x = g.Rect.X, y = g.Rect.Y, w = g.W, h = g.H, rad = BS.Radius;
            double indent = BS.Indent;

            TopEdge(c, x, y, w, true);

            // 头右侧 → 头下沿
            c.LineTo(new Point(x + w, y + BS.HeaderH));
            c.LineTo(new Point(x + indent, y + BS.HeaderH));

            if (hasElse)
            {
                double y2 = y + BS.HeaderH + g.BodyHeight;
                c.LineTo(new Point(x + indent, y2));
                c.LineTo(new Point(x + w, y2));
                double y3 = y2 + BS.ElseH;
                c.LineTo(new Point(x + w, y3));
                c.LineTo(new Point(x + indent, y3));
            }

            double yTail = y + h - BS.TailH;
            c.LineTo(new Point(x + indent, yTail));
            c.LineTo(new Point(x + w, yTail));
            c.LineTo(new Point(x + w, y + h - rad));
            c.QuadraticBezierTo(new Point(x + w, y + h), new Point(x + w - rad, y + h));
            TabEdge(c, x, y + h);
            c.LineTo(new Point(x + rad, y + h));
            c.QuadraticBezierTo(new Point(x, y + h), new Point(x, y + h - rad));
            c.LineTo(new Point(x, y + rad));
            c.QuadraticBezierTo(new Point(x, y), new Point(x + rad, y));
            c.EndFigure(true);
        }
        return sg;
    }

    // ────────────────────────────── 绘制 ──────────────────────────────

    public string? HoverId;

    public void Draw(DrawingContext ctx, IEnumerable<GBlock> blocks, GBlock? dragging, Point dragDelta)
    {
        foreach (var g in blocks)
        {
            bool isDrag = ReferenceEquals(g, dragging);
            if (isDrag)
            {
                using (ctx.PushTransform(Matrix.CreateTranslation(dragDelta.X, dragDelta.Y)))
                    DrawOne(ctx, g, 0.92, true);
            }
            else DrawOne(ctx, g, 1.0, g.B.Id == HoverId);
        }
    }

    private void DrawOne(DrawingContext ctx, GBlock g, double opacity, bool hover)
    {
        var def = BlockDefs.Of(g.B.Type);
        var (fill, edge) = BS.StyleOf(def.Category);
        var shape = BuildShape(g);
        var r = g.Rect;

        using (ctx.PushOpacity(opacity))
        {
            // 柔和投影（两层，模拟轻微离面感）
            using (ctx.PushTransform(Matrix.CreateTranslation(0.6, 2.2)))
                ctx.DrawGeometry(new SolidColorBrush(Color.FromArgb(30, 24, 28, 40)), null, shape);
            using (ctx.PushTransform(Matrix.CreateTranslation(0.2, 1.0)))
                ctx.DrawGeometry(new SolidColorBrush(Color.FromArgb(24, 24, 28, 40)), null, shape);

            var pen = hover ? new Pen(new SolidColorBrush(Color.FromArgb(210, 255, 255, 255)), 1.8) : edge;
            ctx.DrawGeometry(fill, pen, shape);

            // 顶部高光细线
            var hl = new StreamGeometry();
            using (var c = hl.Open())
            {
                double pad = def.Kind == BlockKind.Value ? 8 : BS.Radius;
                c.BeginFigure(new Point(r.X + pad, r.Y + 1.4), false);
                c.LineTo(new Point(r.Right - pad, r.Y + 1.4));
                c.EndFigure(false);
            }
            ctx.DrawGeometry(null, new Pen(new SolidColorBrush(Color.FromArgb(85, 255, 255, 255)), 1.5), hl);

            foreach (var seg in g.Segs) DrawSegment(ctx, g, seg, def);
        }
    }

    private void DrawSegment(DrawingContext ctx, GBlock g, SegDraw seg, BlockDef def)
    {
        switch (seg.Role)
        {
            case SegRole.Label:
            {
                var ft = BS.Text(seg.Text);
                ft.SetForegroundBrush(new SolidColorBrush(Color.FromArgb(245, 255, 255, 255)));
                ctx.DrawText(ft, new Point(seg.Rect.X, seg.Rect.Y + (BS.HeaderH - ft.Height) / 2));
                break;
            }

            case SegRole.Num:
            case SegRole.Text:
            case SegRole.Drop:
            {
                var r = new Rect(seg.Rect.X, seg.Rect.Y + (BS.HeaderH - 25) / 2, seg.Rect.Width, 25);
                // 白底 + 顶部深色细线，模拟凹槽
                ctx.DrawRectangle(new SolidColorBrush(Color.FromArgb(236, 255, 255, 255)),
                    new Pen(new SolidColorBrush(Color.FromArgb(80, 40, 46, 60)), 1), r, 7, 7);
                ctx.DrawLine(new Pen(new SolidColorBrush(Color.FromArgb(38, 30, 36, 50)), 1),
                    new Point(r.X + 4, r.Y + 1.5), new Point(r.Right - 4, r.Y + 1.5));

                bool isDrop = seg.Role == SegRole.Drop;
                double textW = Math.Min(BS.TW(seg.Text), r.Width - (isDrop ? 22 : 10));
                double tx = isDrop
                    ? r.X + 6 + Math.Max(0, (r.Width - 22 - textW) / 2)
                    : r.X + (r.Width - textW) / 2;

                var ft = BS.Text(seg.Text);
                ft.SetForegroundBrush(new SolidColorBrush(Color.Parse("#3A3D45")));
                ctx.DrawText(ft, new Point(tx, r.Y + (r.Height - ft.Height) / 2));

                if (isDrop)
                {
                    var tri = new StreamGeometry();
                    using (var c = tri.Open())
                    {
                        double ax = r.Right - 15, ay = r.Y + 10;
                        c.BeginFigure(new Point(ax, ay), true);
                        c.LineTo(new Point(ax + 8, ay));
                        c.LineTo(new Point(ax + 4, ay + 5));
                        c.EndFigure(true);
                    }
                    ctx.DrawGeometry(new SolidColorBrush(Color.Parse("#7B8087")), null, tri);
                }

                if (seg.Role != SegRole.Num)
                {
                    // 文本字段下的虚线，暗示可编辑
                    ctx.DrawLine(new Pen(new SolidColorBrush(Color.FromArgb(90, 90, 95, 105)), 1, new DashStyle(new double[] { 2, 2 }, 0)),
                        new Point(r.X + 6, r.Bottom - 4), new Point(r.Right - 6, r.Bottom - 4));
                }
                break;
            }

            case SegRole.EmptySlot:
            {
                var r = seg.Rect;
                ctx.DrawRectangle(new SolidColorBrush(Color.FromArgb(96, 255, 255, 255)),
                    new Pen(new SolidColorBrush(Color.FromArgb(150, 255, 255, 255)), 1.2), r, 10, 10);
                break;
            }
        }
    }

    // ────────────────────────────── 命中测试 ──────────────────────────────

    public GBlock? HitTest(List<GBlock> all, Point p)
    {
        GBlock? hit = null;
        foreach (var g in all)
        {
            if (g.Rect.Contains(p)) hit = g;
        }
        return hit;
    }

    public GBlock? HitField(List<GBlock> all, Point p, out string key)
    {
        key = "";
        foreach (var g in all)
            foreach (var (k, r) in g.FieldRects)
                if (r.Contains(p)) { key = k; return g; }
        return null;
    }

    public GBlock? HitEmptySlot(List<GBlock> all, Point p, out string key)
    {
        key = "";
        foreach (var g in all)
            foreach (var (k, r) in g.InputRects)
                if (r.Contains(p)) { key = k; return g; }
        return null;
    }

    // ────────────────────────────── 吸附 ──────────────────────────────

    public sealed class Snap
    {
        public GBlock Host = null!;
        public string Kind = "";      // after / before / body / else / input
        public string Key = "";       // input key
        public Point Marker;          // 吸附预览位置
        public double Distance;
    }

    /// <summary>为语句块寻找吸附点。</summary>
    public Snap? FindStatementSnap(List<GBlock> all, Point p)
    {
        Snap? best = null;

        void Consider(GBlock host, string kind, Point marker)
        {
            double d = Dist(marker, p);
            if (d > 58) return;
            if (best == null || d < best.Distance)
                best = new Snap { Host = host, Kind = kind, Marker = marker, Distance = d };
        }

        foreach (var g in all)
        {
            var def = BlockDefs.Of(g.B.Type);
            if (def.Kind == BlockKind.Value) continue;

            // 接在某块下面
            Consider(g, "after", g.BottomConn);

            // 链首上方
            if (g.ParentSlot == "stack")
                Consider(g, "before", g.TopConn);

            // 空体
            if (def.Kind == BlockKind.CBlock && g.B.Body.Count == 0)
                Consider(g, "body", new Point(g.Rect.X + BS.Indent + BS.NotchX, g.Rect.Y + BS.HeaderH));
            if (def.Kind == BlockKind.CBlock && def.HasElse && g.B.Else.Count == 0)
                Consider(g, "else", new Point(g.Rect.X + BS.Indent + BS.NotchX,
                    g.Rect.Y + BS.HeaderH + g.BodyHeight + BS.ElseH));
        }
        return best;
    }

    /// <summary>为值块寻找空输入槽。</summary>
    public Snap? FindValueSnap(List<GBlock> all, Point p)
    {
        Snap? best = null;
        foreach (var g in all)
        {
            var def = BlockDefs.Of(g.B.Type);
            if (def.Kind == BlockKind.Value) continue;

            foreach (var seg in def.Segments)
            {
                if (seg.Kind != SegKind.Input) continue;
                if (g.B.Inputs.ContainsKey(seg.Key)) continue;   // 槽已占用

                if (!g.InputRects.TryGetValue(seg.Key, out var r)) continue;
                var center = r.Center;
                double d = Dist(center, p);
                if (d > 60) continue;
                if (best == null || d < best.Distance)
                    best = new Snap { Host = g, Kind = "input", Key = seg.Key, Marker = r.TopLeft, Distance = d };
            }
        }
        return best;
    }

    public static double Dist(Point a, Point b)
    {
        double dx = a.X - b.X, dy = a.Y - b.Y;
        return Math.Sqrt(dx * dx + dy * dy);
    }
}
