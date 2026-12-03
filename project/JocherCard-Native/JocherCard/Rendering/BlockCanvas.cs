using System;
using System.Collections.Generic;
using System.Linq;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Media;
using JocherCard.Blocks;
using JocherCard.Models;
using JocherCard.Theme;

namespace JocherCard.Rendering;

/// <summary>自研积木画布：绘制、拖拽、吸附、嵌套。</summary>
public sealed class BlockCanvas : Control
{
    private readonly BlockRenderer _r = new();
    private readonly List<GBlock> _geom = new();

    private Script _script = new();
    private Point _pan = new(0, 0);


    private Block? _dragBlock;
    private List<Block>? _dragSource;
    private int _dragIndex;
    private Point _grabOffset;
    private Point _dragPos;
    private bool _isValueDrag;

    private bool _panning;
    private Point _panStart;
    private Point _panOrigin;

    private BlockRenderer.Snap? _snap;
    private Point _dropProbe;
    private GBlock? _selected;

    public event Action? Changed;
    public event Action<Block, string>? FieldEditRequested;

    public BlockCanvas()
    {
        ClipToBounds = true;
        Focusable = true;
        Background = Palette.CanvasBg;
    }

    public IBrush Background { get; set; }

    public Script Script
    {
        get => _script;
        set
        {
            _script = value;
            ResetView();
            InvalidateVisual();
        }
    }

    public BlockRenderer Renderer => _r;

    public void ResetView()
    {
        _pan = new Point(0, 0);
        _r.Invalidate();
    }

    public void Refresh()
    {
        _r.Invalidate();
        InvalidateVisual();
    }

    /// <summary>添加一块新积木，落点自动避开已有积木。</summary>
    public void AddBlock(string type, Point? at = null)
    {
        var b = SampleScripts.New(type);

        double x = 200, y = 80;
        if (at is { } p0)
        {
            x = p0.X;
            y = p0.Y;
        }
        else if (!_script.IsEmpty)
        {
            var all = new List<GBlock>();
            _r.Build(_script, all);
            double right = 0, bottom = 0;
            foreach (var g in all)
            {
                right = Math.Max(right, g.Rect.Right);
                bottom = Math.Max(bottom, g.Rect.Bottom);
            }
            double viewW = (Bounds.Width > 50 ? Bounds.Width : 600) - _pan.X;
            if (right + 260 < viewW) { x = right + 60; y = BlockRenderer.StackStartY; }
            else { x = BlockRenderer.StackStartX; y = bottom + 44; }
        }

        b.Detached = true;
        b.X = Math.Max(20, x);
        b.Y = Math.Max(20, y);
        _script.Stacks.Add(new List<Block> { b });

        _r.Invalidate();
        RaiseChanged();
        InvalidateVisual();
    }

    private void RaiseChanged()
    {
        Changed?.Invoke();
    }

    // ────────────────────────────── 绘制 ──────────────────────────────

    public override void Render(DrawingContext ctx)
    {
        ctx.FillRectangle(Background, new Rect(Bounds.Size));
        DrawGrid(ctx);

        var all = new List<GBlock>();
        _r.Build(_script, all);
        _geom.Clear();
        _geom.AddRange(all);

        DrawHint(ctx);

        using (ctx.PushTransform(Matrix.CreateTranslation(_pan.X, _pan.Y)))
        {
            if (_selected != null)
                ctx.DrawRectangle(null,
                    new Pen(new SolidColorBrush(Color.FromArgb(90, 232, 112, 58)), 2.4),
                    _selected.Rect.Inflate(3), 12, 12);

            _r.Draw(ctx, all, null, default);

            if (_dragBlock != null)
            {
                var tmp = new List<GBlock>();
                _r.PlaceSingle(_dragBlock, _dragBlock.X, _dragBlock.Y, tmp);
                using (ctx.PushOpacity(0.94))
                    _r.Draw(ctx, tmp, null, default);
            }

            if (_snap != null) DrawSnapMarker(ctx, _snap);
        }

        if (_script.IsEmpty && _dragBlock == null) DrawEmptyHint(ctx);
    }

    private void DrawGrid(DrawingContext ctx)
    {
        var pen = new Pen(Palette.Grid, 1);
        double step = 24;
        double ox = _pan.X % step, oy = _pan.Y % step;
        for (double x = ox; x < Bounds.Width; x += step)
            ctx.DrawLine(pen, new Point(x, 0), new Point(x, Bounds.Height));
        for (double y = oy; y < Bounds.Height; y += step)
            ctx.DrawLine(pen, new Point(0, y), new Point(Bounds.Width, y));
    }

    private void DrawHint(DrawingContext ctx)
    {
        // 画布左上角的小提示
        var ft = BS.Text("拖拽积木 · 右键删除 · 滚轮上下移动", 11.5);
        ft.SetForegroundBrush(new SolidColorBrush(Color.FromArgb(120, 120, 124, 132)));
        ctx.DrawText(ft, new Point(14, 12));
    }

    private void DrawSnapMarker(DrawingContext ctx, BlockRenderer.Snap snap)
    {
        var brush = new SolidColorBrush(Color.FromArgb(200, 255, 255, 255));
        var pen = new Pen(new SolidColorBrush(Color.Parse("#E8703A")), 3, new DashStyle(new double[] { 3, 3 }, 0));
        var p = snap.Marker;
        ctx.DrawLine(pen, new Point(p.X - 22, p.Y), new Point(p.X + 26, p.Y));
        ctx.DrawEllipse(brush, new Pen(new SolidColorBrush(Color.Parse("#E8703A")), 2), p, 5, 5);
    }

    private void DrawEmptyHint(DrawingContext ctx)
    {
        var ft = BS.Text("从左侧积木库点一块，开始你的第一个程序", 15);
        ft.SetForegroundBrush(new SolidColorBrush(Color.FromArgb(110, 120, 124, 132)));
        ctx.DrawText(ft, new Point(Bounds.Width / 2 - ft.Width / 2, Bounds.Height / 2 - 40));
    }

    // ────────────────────────────── 交互 ──────────────────────────────

    protected override void OnPointerPressed(PointerPressedEventArgs e)
    {
        base.OnPointerPressed(e);
        Focus();
        var p = e.GetPosition(this);
        var world = new Point(p.X - _pan.X, p.Y - _pan.Y);

        var props = e.GetCurrentPoint(this).Properties;

        if (props.IsRightButtonPressed)
        {
            ShowContextMenu(world, e);
            return;
        }

        if (props.IsMiddleButtonPressed)
        {
            _panning = true;
            _panStart = p;
            _panOrigin = _pan;
            e.Pointer.Capture(this);
            return;
        }

        // 字段点击 → 请求编辑
        var fieldHost = _r.HitField(_geom, world, out var fieldKey);
        if (fieldHost != null)
        {
            FieldEditRequested?.Invoke(fieldHost.B, fieldKey);
            e.Handled = true;
            return;
        }

        var hit = _r.HitTest(_geom, world);
        if (hit != null)
        {
            _selected = hit;
            BeginDrag(hit, world);
        }
        else
        {
            _selected = null;
            _panning = true;
            _panStart = p;
            _panOrigin = _pan;
        }

        e.Pointer.Capture(this);
        InvalidateVisual();
        e.Handled = true;
    }

    private void BeginDrag(GBlock g, Point world)
    {
        var b = g.B;
        var def = BlockDefs.Of(b.Type);

        // 从所在容器中摘掉（只摘这一块，后面的块留在原链）
        if (g.ParentSlot.StartsWith("input:"))
        {
            var key = g.ParentSlot.Substring(6);
            if (g.Parent != null) g.Parent.B.Inputs.Remove(key);
            _isValueDrag = true;
            _dragSource = null;
        }
        else
        {
            List<Block>? owner = null;
            if (g.ParentSlot == "body" && g.Parent != null) owner = g.Parent.B.Body;
            else if (g.ParentSlot == "else" && g.Parent != null) owner = g.Parent.B.Else;
            else owner = g.Owner;

            if (owner != null)
            {
                int idx = owner.IndexOf(b);
                if (idx >= 0) owner.RemoveAt(idx);
                _dragSource = owner;
                _dragIndex = idx;
            }
            _isValueDrag = def.Kind == BlockKind.Value;
        }

        // 若摘出后留下空链，清掉
        _script.RemoveEmptyStacks();

        _dragBlock = b;
        b.Detached = true;
        _grabOffset = new Point(world.X - g.Rect.X, world.Y - g.Rect.Y);
        b.X = world.X - _grabOffset.X;
        b.Y = world.Y - _grabOffset.Y;
        _r.Invalidate();
    }

    protected override void OnPointerMoved(PointerEventArgs e)
    {
        base.OnPointerMoved(e);
        var p = e.GetPosition(this);

        if (_panning)
        {
            _pan = new Point(_panOrigin.X + (p.X - _panStart.X), _panOrigin.Y + (p.Y - _panStart.Y));
            InvalidateVisual();
            return;
        }

        if (_dragBlock == null && !_panning)
        {
            var w0 = new Point(p.X - _pan.X, p.Y - _pan.Y);
            var hover = _r.HitTest(_geom, w0);
            var hid = hover?.B.Id;
            if (hid != _r.HoverId)
            {
                _r.HoverId = hid;
                InvalidateVisual();
            }
        }

        if (_dragBlock != null)
        {
            var world = new Point(p.X - _pan.X, p.Y - _pan.Y);
            _dragBlock.X = world.X - _grabOffset.X;
            _dragBlock.Y = world.Y - _grabOffset.Y;
            _dragPos = world;

            // 吸附判定用「被拖积木自己的接口点」，而不是鼠标位置，更符合直觉
            if (_isValueDrag)
            {
                var sz = _r.Measure(_dragBlock);
                _dropProbe = new Point(_dragBlock.X + sz.Width / 2, _dragBlock.Y + sz.Height / 2);
            }
            else
            {
                _dropProbe = new Point(_dragBlock.X + BS.NotchX, _dragBlock.Y);
            }

            var all = new List<GBlock>();
            _r.Build(_script, all);

            _snap = _isValueDrag ? _r.FindValueSnap(all, _dropProbe) : _r.FindStatementSnap(all, _dropProbe);
            _r.Invalidate();
            InvalidateVisual();
        }
    }

    protected override void OnPointerReleased(PointerReleasedEventArgs e)
    {
        base.OnPointerReleased(e);

        if (_dragBlock != null)
        {
            DropDragged();
        }

        _panning = false;
        _dragBlock = null;

        _snap = null;
        _r.Invalidate();
        InvalidateVisual();
        RaiseChanged();
    }

    private void DropDragged()
    {
        var b = _dragBlock!;
        var all = new List<GBlock>();
        _r.Build(_script, all);

        if (_isValueDrag)
        {
            var snapV = _r.FindValueSnap(all, _dropProbe);
            if (snapV != null)
            {
                snapV.Host.B.Inputs[snapV.Key] = b;
                b.Detached = false;
                b.X = 0; b.Y = 0;
                _r.Invalidate();
                return;
            }
        }
        else
        {
            var snap = _r.FindStatementSnap(all, _dropProbe);
            if (snap != null)
            {
                var host = snap.Host.B;
                switch (snap.Kind)
                {
                    case "after":
                        InsertAfter(snap.Host, b);
                        break;
                    case "before":
                        InsertBefore(snap.Host, b);
                        break;
                    case "body":
                        host.Body.Insert(0, b);
                        break;
                    case "else":
                        host.Else.Insert(0, b);
                        break;
                }
                b.Detached = false;
                b.X = 0; b.Y = 0;
                _r.Invalidate();
                return;
            }
        }

        // 没吸附上：保持浮动
        b.Detached = true;
        _script.Stacks.Add(new List<Block> { b });
        _r.Invalidate();
    }

    private static List<Block> ListOf(GBlock g)
    {
        if (g.ParentSlot == "body" && g.Parent != null) return g.Parent.B.Body;
        if (g.ParentSlot == "else" && g.Parent != null) return g.Parent.B.Else;
        return g.Owner;
    }

    private void InsertAfter(GBlock host, Block b)
    {
        var list = ListOf(host);
        int i = list.IndexOf(host.B);
        if (i < 0) list.Add(b);
        else list.Insert(i + 1, b);
    }

    private void InsertBefore(GBlock host, Block b)
    {
        var list = ListOf(host);
        int i = list.IndexOf(host.B);
        if (i < 0) list.Insert(0, b);
        else list.Insert(i, b);
    }

    protected override void OnPointerExited(PointerEventArgs e)
    {
        base.OnPointerExited(e);
        if (_r.HoverId != null) { _r.HoverId = null; InvalidateVisual(); }
    }

    protected override void OnPointerWheelChanged(PointerWheelEventArgs e)
    {
        base.OnPointerWheelChanged(e);
        if (e.KeyModifiers.HasFlag(KeyModifiers.Shift))
            _pan = new Point(_pan.X + e.Delta.Y * 48, _pan.Y);
        else
            _pan = new Point(_pan.X, _pan.Y + e.Delta.Y * 48);
        InvalidateVisual();
        e.Handled = true;
    }

    protected override void OnKeyDown(KeyEventArgs e)
    {
        base.OnKeyDown(e);
        if ((e.Key == Key.Delete || e.Key == Key.Back) && _selected != null)
        {
            RemoveBlock(_selected);
            e.Handled = true;
        }
    }

    private void RemoveBlock(GBlock g)
    {
        var b = g.B;
        if (g.ParentSlot.StartsWith("input:"))
        {
            var key = g.ParentSlot.Substring(6);
            g.Parent?.B.Inputs.Remove(key);
        }
        else
        {
            var list = ListOf(g);
            list.Remove(b);
        }
        _script.RemoveEmptyStacks();
        _selected = null;
        _r.Invalidate();
        RaiseChanged();
        InvalidateVisual();
    }

    private void ShowContextMenu(Point world, PointerPressedEventArgs e)
    {
        var hit = _r.HitTest(_geom, world);
        if (hit == null) return;

        var menu = new ContextMenu();
        var items = new List<MenuItem>();

        if (hit.ParentSlot.StartsWith("input:") || hit.ParentSlot is "body" or "else" || !hit.B.Detached)
        {
            var detach = new MenuItem { Header = "断开连接" };
            detach.Click += (_, _) =>
            {
                var b = hit.B;
                if (hit.ParentSlot.StartsWith("input:"))
                    hit.Parent?.B.Inputs.Remove(hit.ParentSlot.Substring(6));
                else
                    ListOf(hit).Remove(b);
                b.Detached = true;
                b.X = hit.Rect.X;
                b.Y = hit.Rect.Y;
                _script.Stacks.Add(new List<Block> { b });
                _r.Invalidate();
                RaiseChanged();
                InvalidateVisual();
            };
            items.Add(detach);
        }

        var dup = new MenuItem { Header = "复制" };
        dup.Click += (_, _) =>
        {
            var copy = hit.B.Clone();
            copy.Detached = true;
            copy.X = hit.Rect.X + 26;
            copy.Y = hit.Rect.Y + 26;
            _script.Stacks.Add(new List<Block> { copy });
            _r.Invalidate();
            RaiseChanged();
            InvalidateVisual();
        };
        items.Add(dup);

        var del = new MenuItem { Header = "删除" };
        del.Click += (_, _) => RemoveBlock(hit);
        items.Add(del);

        menu.ItemsSource = items;
        menu.Open(this);
    }
}
