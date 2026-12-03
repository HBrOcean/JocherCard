using System.Threading.Tasks;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Layout;
using Avalonia.Media;
using JocherCard.Theme;

namespace JocherCard.Widgets;

/// <summary>轻量输入框窗口（用于编辑字段、新建文件）。</summary>
public sealed class PromptWindow : Window
{
    private readonly TextBox _input;
    private string? _result;

    private PromptWindow(string title, string initial, string hint)
    {
        Title = title;
        Width = 380;
        Height = 178;
        CanResize = false;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Palette.PanelBg;
        ShowInTaskbar = false;

        _input = new TextBox
        {
            Text = initial,
            FontSize = 14,
            Margin = new Thickness(0, 4, 0, 0),
            VerticalContentAlignment = VerticalAlignment.Center
        };

        var ok = MakeButton("确定", true);
        var cancel = MakeButton("取消", false);

        ok.Click += (_, _) => { _result = _input.Text ?? ""; Close(); };
        cancel.Click += (_, _) => { _result = null; Close(); };

        var buttons = new StackPanel
        {
            Orientation = Orientation.Horizontal,
            Spacing = 8,
            HorizontalAlignment = HorizontalAlignment.Right,
            Margin = new Thickness(0, 16, 0, 0)
        };
        buttons.Children.Add(cancel);
        buttons.Children.Add(ok);

        Content = new StackPanel
        {
            Margin = new Thickness(20, 18, 20, 18),
            Children =
            {
                new TextBlock
                {
                    Text = hint, FontSize = 12, Foreground = Palette.TextDim,
                    Margin = new Thickness(0, 0, 0, 4)
                },
                _input,
                buttons
            }
        };

        KeyDown += (_, e) =>
        {
            if (e.Key == Key.Enter) { _result = _input.Text ?? ""; Close(); }
            else if (e.Key == Key.Escape) { _result = null; Close(); }
        };

        Opened += (_, _) => { _input.Focus(); _input.SelectAll(); };
    }

    private static Button MakeButton(string text, bool primary) => new()
    {
        Content = text,
        Padding = new Thickness(18, 7),
        FontSize = 13,
        Background = primary ? Palette.Accent : new SolidColorBrush(Color.Parse("#EDEAE4")),
        Foreground = primary ? Brushes.White : Palette.Text,
        BorderThickness = new Thickness(0),
        CornerRadius = new CornerRadius(8)
    };

    public static async Task<string?> Ask(Window owner, string title, string initial, string hint)
    {
        var w = new PromptWindow(title, initial, hint);
        await w.ShowDialog(owner);
        return w._result;
    }
}
