using System;
using System.Collections.Generic;
using System.Linq;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Layout;
using Avalonia.Media;
using JocherCard.Blocks;
using JocherCard.Models;
using JocherCard.Rendering;
using JocherCard.Theme;

namespace JocherCard.Widgets;

/// <summary>调色板里的一块积木（自绘预览，可点击添加）。</summary>
public sealed class BlockChip : Control
{
    private const double BaseScale = 0.78;
    private const double ChipMaxWidth = 176;

    private readonly BlockRenderer _r;
    private readonly Block _block;
    private GBlock? _g;
    private bool _hover;
    private double _scale = BaseScale;

    public event Action<string>? Picked;

    public BlockChip(BlockRenderer renderer, string type)
    {
        _r = renderer;
        _block = SampleScripts.New(type);
        Cursor = new Cursor(StandardCursorType.Hand);
    }

    protected override Size MeasureOverride(Size availableSize)
    {
        var all = new List<GBlock>();
        _g = _r.PlaceSingle(_block, 0, 0, all);
        // 太宽的积木自动缩小，保证任何一块都完整落在调色板里
        _scale = _g.W > ChipMaxWidth ? Math.Max(0.42, ChipMaxWidth /_g.W) : BaseScale;
        return new Size(Math.Ceiling(_g.W * _scale) + 8, Math.Ceiling(_g.H * _scale) + 8);
    }

    public override void Render(DrawingContext ctx)
    {
        ctx.FillRectangle(Brushes.Transparent, new Rect(Bounds.Size));
        var all = new List<GBlock>();
        var g = _r.PlaceSingle(_block, 0, 0, all);

        if (_hover)
        {
            ctx.DrawRectangle(new SolidColorBrush(Color.FromArgb(38, 232, 112, 58)),
                new Pen(new SolidColorBrush(Color.FromArgb(70, 232, 112, 58)), 1),
                new Rect(0, 0, Bounds.Width, Bounds.Height), 9, 9);
        }

        using (ctx.PushTransform(Matrix.CreateScale(_scale, _scale) * Matrix.CreateTranslation(4, 4)))
            _r.Draw(ctx, all, null, default);
    }

    protected override void OnPointerEntered(PointerEventArgs e)
    {
        base.OnPointerEntered(e);
        _hover = true;
        InvalidateVisual();
    }

    protected override void OnPointerExited(PointerEventArgs e)
    {
        base.OnPointerExited(e);
        _hover = false;
        InvalidateVisual();
    }

    protected override void OnPointerPressed(PointerPressedEventArgs e)
    {
        base.OnPointerPressed(e);
        Picked?.Invoke(_block.Type);
        e.Handled = true;
    }
}

/// <summary>左侧调色板：搜索 + 按分类列出所有积木。</summary>
public sealed class PaletteView : Border
{
    private readonly BlockRenderer _renderer;
    private readonly StackPanel _panel = new() { Spacing = 2, Margin = new Thickness(8, 4, 8, 18) };
    private string _filter = "";

    public event Action<string>? Picked;

    public PaletteView(BlockRenderer renderer)
    {
        _renderer = renderer;

        Background = Palette.PanelBg;
        BorderBrush = Palette.Border;
        BorderThickness = new Thickness(0, 0, 1, 0);

        var root = new Grid { RowDefinitions = new RowDefinitions("Auto,*") };

        var head = new StackPanel { Margin = new Thickness(10, 10, 10, 4), Spacing = 7 };
        head.Children.Add(new TextBlock
        {
            Text = "积木库",
            FontSize = 12.5,
            FontWeight = FontWeight.SemiBold,
            Foreground = Palette.Text,
            Margin = new Thickness(2, 0, 0, 0)
        });

        var search = new TextBox
        {
            Watermark = "搜索：print / for / 数组…",
            FontSize = 11.5,
            Height = 30,
            Padding = new Thickness(9, 4),
            CornerRadius = new CornerRadius(8),
            Background = new SolidColorBrush(Color.Parse("#F4F1EC")),
            BorderThickness = new Thickness(1),
            BorderBrush = Palette.Border
        };
        search.TextChanged += (_, _) =>
        {
            _filter = (search.Text ?? "").Trim();
            RebuildList();
        };
        head.Children.Add(search);

        Grid.SetRow(head, 0);
        root.Children.Add(head);

        var scroll = new ScrollViewer
        {
            Content = _panel,
            HorizontalScrollBarVisibility = Avalonia.Controls.Primitives.ScrollBarVisibility.Disabled,
            VerticalScrollBarVisibility = Avalonia.Controls.Primitives.ScrollBarVisibility.Auto
        };
        Grid.SetRow(scroll, 1);
        root.Children.Add(scroll);

        Child = root;
        RebuildList();
    }

    private void RebuildList()
    {
        _panel.Children.Clear();

        foreach (var cat in Categories.All)
        {
            var defs = BlockDefs.Map.Values
                .Where(d => d.Category == cat.Key)
                .Where(d => _filter.Length == 0
                            || d.Label.Contains(_filter, StringComparison.OrdinalIgnoreCase)
                            || d.Type.Contains(_filter, StringComparison.OrdinalIgnoreCase)
                            || d.Hint.Contains(_filter, StringComparison.OrdinalIgnoreCase))
                .ToList();

            if (defs.Count == 0) continue;

            var head = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                Spacing = 6,
                Margin = new Thickness(2, 10, 0, 4)
            };
            head.Children.Add(new Border
            {
                Width = 3, Height = 13, CornerRadius = new CornerRadius(2),
                Background = new SolidColorBrush(Color.Parse(cat.Color)),
                VerticalAlignment = VerticalAlignment.Center
            });
            head.Children.Add(new TextBlock
            {
                Text = cat.Name, FontSize = 11.5, FontWeight = FontWeight.Medium,
                Foreground = Palette.TextDim, VerticalAlignment = VerticalAlignment.Center
            });
            _panel.Children.Add(head);

            foreach (var d in defs)
            {
                var chip = new BlockChip(_renderer, d.Type);
                chip.Picked += t => Picked?.Invoke(t);
                if (!string.IsNullOrEmpty(d.Hint)) ToolTip.SetTip(chip, d.Hint);
                _panel.Children.Add(chip);
            }
        }

        if (_panel.Children.Count == 0)
        {
            _panel.Children.Add(new TextBlock
            {
                Text = "没有匹配的积木",
                FontSize = 12, Foreground = Palette.TextDim,
                Margin = new Thickness(6, 12, 0, 0)
            });
        }
    }
}
