using Avalonia;
using Avalonia.Media;
using Avalonia.Styling;

namespace JocherCard.Theme;

/// <summary>全局配色。工坊风格：暖白底 + 橙色主色 + 蓝紫辅助。</summary>
public static class Palette
{
    public static readonly Color AppBgC     = Color.Parse("#F4F1EC");
    public static readonly Color PanelBgC   = Color.Parse("#FFFFFF");
    public static readonly Color PanelAltC  = Color.Parse("#FAF8F5");
    public static readonly Color BorderC    = Color.Parse("#E2DDD5");
    public static readonly Color TextC      = Color.Parse("#23252B");
    public static readonly Color TextDimC   = Color.Parse("#7C8088");
    public static readonly Color AccentC    = Color.Parse("#E8703A");
    public static readonly Color Accent2C   = Color.Parse("#2F6BE4");
    public static readonly Color CanvasBgC  = Color.Parse("#FBF9F6");
    public static readonly Color GridC      = Color.Parse("#EDE9E2");

    public static readonly IBrush AppBg    = new SolidColorBrush(AppBgC);
    public static readonly IBrush PanelBg  = new SolidColorBrush(PanelBgC);
    public static readonly IBrush PanelAlt = new SolidColorBrush(PanelAltC);
    public static readonly IBrush Border   = new SolidColorBrush(BorderC);
    public static readonly IBrush Text     = new SolidColorBrush(TextC);
    public static readonly IBrush TextDim  = new SolidColorBrush(TextDimC);
    public static readonly IBrush Accent   = new SolidColorBrush(AccentC);
    public static readonly IBrush Accent2  = new SolidColorBrush(Accent2C);
    public static readonly IBrush CanvasBg = new SolidColorBrush(CanvasBgC);
    public static readonly IBrush Grid     = new SolidColorBrush(GridC);

    public const string FontStack = "Microsoft YaHei UI, Microsoft YaHei, Segoe UI, Noto Sans CJK SC, Noto Sans SC, sans-serif";
    public const string MonoStack = "Cascadia Code, Consolas, JetBrains Mono, DejaVu Sans Mono, monospace";

    public static void Apply(Application app)
    {
        // 全局字体：保证 Windows / Linux 都有中文兜底
        var fam = new FontFamily(FontStack);
        if (app.Resources is not null) app.Resources["AppFont"] = fam;
    }
}
