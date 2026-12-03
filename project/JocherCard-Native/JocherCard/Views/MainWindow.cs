using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.Primitives;
using Avalonia.Input;
using Avalonia.Layout;
using Avalonia.Media;
using Avalonia.Threading;
using JocherCard.Blocks;
using JocherCard.CodeGen;
using JocherCard.Engine;
using JocherCard.Models;
using JocherCard.Rendering;
using JocherCard.Runtime;
using JocherCard.Theme;
using JocherCard.Widgets;

namespace JocherCard.Views;

public sealed class MainWindow : Window
{
    private Project _project = new();
    private int _selected;
    private bool _dirty;

    private readonly BlockRenderer _renderer = new();
    private BlockCanvas _canvas = null!;
    private CodeView _codeBox = null!;
    private TextBox _consoleBox = null!;
    private StageView _stage = null!;
    private readonly IVm _vm = EngineFactory.Create();
    private DispatcherTimer _timer = null!;
    private readonly Stopwatch _clock = Stopwatch.StartNew();

    private ColumnDefinition _fileCol = null!;
    private StackPanel _fileList = null!;
    private TextBlock _statusText = null!;
    private ComboBox _langCombo = null!;
    private Button _runBtn = null!;
    private Button _pauseBtn = null!;
    private TextBlock _codeTitle = null!;
    private StackPanel _filePanelMini = null!;
    private Grid _filePanelFull = null!;
    private bool _collapsed;
    private bool _switchingFile;
    private string _statusHint = "就绪";
    private int _lastOutCount = -1;
    private StackPanel _workspaceList = null!;
    private string? _externalPreview;

    public MainWindow()
    {
        Title = "JocherCard · 积木代码工坊";
        Width = 1480;
        Height = 940;
        MinWidth = 1180;
        MinHeight = 720;
        Background = Palette.AppBg;
        FontFamily = new FontFamily(Palette.FontStack);
        WindowStartupLocation = WindowStartupLocation.CenterScreen;

        _project = ProjectStore.Load() ?? Project.CreateDefault();
        if (_project.Files.Count == 0)
            _project.Files.Add(new ProjectFile { Name = "main", Lang = TargetLanguage.CSharp, Script = SampleScripts.Starter() });
        _selected = Math.Clamp(_project.SelectedIndex, 0, _project.Files.Count - 1);

        BuildUi();
        SelectFile(_selected);
        RefreshWorkspace();

        _timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(16) };
        _timer.Tick += OnTick;
        _timer.Start();

        Closing += (_, _) => ProjectStore.Save(_project);
        KeyDown += OnWindowKeyDown;
    }

    private long NowMs => (long)_clock.Elapsed.TotalMilliseconds;

    // ══════════════════════════ UI 构建 ══════════════════════════

    private void BuildUi()
    {
        _canvas = new BlockCanvas();
        _canvas.Changed += OnBlocksChanged;
        _canvas.FieldEditRequested += OnFieldEdit;

        var root = new Grid { RowDefinitions = new RowDefinitions("52,*,26") };

        root.Children.Add(BuildTopBar());

        var main = new Grid { ColumnDefinitions = new ColumnDefinitions("246,5,*,5,472") };
        _fileCol = main.ColumnDefinitions[0];

        main.Children.Add(BuildFilePanelHost());

        var sp1 = new GridSplitter { Width = 5, Background = Palette.Border, ResizeDirection = GridResizeDirection.Columns };
        Grid.SetColumn(sp1, 1);
        main.Children.Add(sp1);

        var blockArea = BuildBlockArea();
        Grid.SetColumn(blockArea, 2);
        main.Children.Add(blockArea);

        var sp2 = new GridSplitter { Width = 5, Background = Palette.Border, ResizeDirection = GridResizeDirection.Columns };
        Grid.SetColumn(sp2, 3);
        main.Children.Add(sp2);

        var right = BuildRightPanel();
        Grid.SetColumn(right, 4);
        main.Children.Add(right);

        Grid.SetRow(main, 1);
        root.Children.Add(main);

        var status = BuildStatusBar();
        Grid.SetRow(status, 2);
        root.Children.Add(status);

        Content = root;
    }

    private static T Place<T>(T c, int col) where T : Control
    {
        Grid.SetColumn(c, col);
        return c;
    }

    private Control BuildFilePanelHost()    {
        var outer = new Grid { Background = Palette.PanelBg };

        var full = new Grid { RowDefinitions = new RowDefinitions("42,*,Auto,Auto,Auto") };

        var head = new Grid { ColumnDefinitions = new ColumnDefinitions("*,Auto"), Margin = new Thickness(14, 0, 8, 0) };
        head.Children.Add(new TextBlock
        {
            Text = "项目文件", FontSize = 12.5, FontWeight = FontWeight.SemiBold,
            Foreground = Palette.TextDim, VerticalAlignment = VerticalAlignment.Center
        });
        var collapse = new Button
        {
            Content = "◀", FontSize = 11, Padding = new Thickness(7, 3),
            Background = Brushes.Transparent, BorderThickness = new Thickness(0),
            Foreground = Palette.TextDim
        };
        collapse.Click += (_, _) => ToggleFilePanel();
        Grid.SetColumn(collapse, 1);
        head.Children.Add(collapse);
        Grid.SetRow(head, 0);
        full.Children.Add(head);

        _fileList = new StackPanel { Spacing = 2, Margin = new Thickness(8, 2, 8, 8) };
        var scroll = new ScrollViewer
        {
            Content = _fileList,
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto
        };
        Grid.SetRow(scroll, 1);
        full.Children.Add(scroll);

        var foot = new StackPanel
        {
            Orientation = Orientation.Horizontal, Spacing = 6,
            Margin = new Thickness(10, 0, 10, 12)
        };
        foot.Children.Add(SmallButton("＋", () => _ = NewFile()));
        foot.Children.Add(SmallButton("改名", () => _ = RenameFile()));
        foot.Children.Add(SmallButton("删除", DeleteFile));
        Grid.SetRow(foot, 2);
        full.Children.Add(foot);

        // ── 工作区分组（真正的磁盘文件夹）──
        var wsHead = new Border
        {
            BorderBrush = Palette.Border,
            BorderThickness = new Thickness(0, 1, 0, 0),
            Padding = new Thickness(14, 9, 10, 6),
            Child = new TextBlock
            {
                Text = "工作区文件夹", FontSize = 11, FontWeight = FontWeight.SemiBold,
                Foreground = Palette.TextDim
            }
        };
        Grid.SetRow(wsHead, 3);
        full.Children.Add(wsHead);

        _workspaceList = new StackPanel { Spacing = 1, Margin = new Thickness(8, 0, 8, 10) };
        var wsScroll = new ScrollViewer
        {
            Content = _workspaceList,
            MaxHeight = 220,
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto
        };
        Grid.SetRow(wsScroll, 4);
        full.Children.Add(wsScroll);

        outer.Children.Add(full);

        var mini = new StackPanel
        {
            IsVisible = false,
            VerticalAlignment = VerticalAlignment.Top,
            Margin = new Thickness(0, 10, 0, 0)
        };
        var expand = new Button
        {
            Content = "▶", FontSize = 10, Padding = new Thickness(4, 6),
            Background = Brushes.Transparent, BorderThickness = new Thickness(0),
            Foreground = Palette.TextDim,
            HorizontalAlignment = HorizontalAlignment.Center
        };
        expand.Click += (_, _) => ToggleFilePanel();
        mini.Children.Add(expand);
        outer.Children.Add(mini);

        _filePanelMini = mini;
        _filePanelFull = full;
        return outer;
    }

    private Control Place(object v, int i) => (Control)v;

    private void ToggleFilePanel()
    {
        _collapsed = !_collapsed;
        _fileCol.Width = new GridLength(_collapsed ? 30 : 246);
        _filePanelFull.IsVisible = !_collapsed;
        _filePanelMini.IsVisible = _collapsed;
    }

    private Control BuildTopBar()
    {
        var bar = new Border
        {
            Background = Palette.PanelBg,
            BorderBrush = Palette.Border,
            BorderThickness = new Thickness(0, 0, 0, 1)
        };

        var grid = new Grid { ColumnDefinitions = new ColumnDefinitions("Auto,*,Auto"), Margin = new Thickness(14, 0) };

        var brand = new StackPanel
        {
            Orientation = Orientation.Horizontal,
            Spacing = 9,
            VerticalAlignment = VerticalAlignment.Center
        };
        brand.Children.Add(new Border
        {
            Width = 26, Height = 26, CornerRadius = new CornerRadius(8),
            Background = Palette.Accent,
            Child = new TextBlock
            {
                Text = "J", FontSize = 15, FontWeight = FontWeight.Bold,
                Foreground = Brushes.White,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center
            }
        });
        brand.Children.Add(new TextBlock
        {
            Text = "JocherCard", FontSize = 15, FontWeight = FontWeight.Bold,
            Foreground = Palette.Text, VerticalAlignment = VerticalAlignment.Center
        });
        brand.Children.Add(new TextBlock
        {
            Text = "积木代码工坊", FontSize = 12, Foreground = Palette.TextDim,
            VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(2, 1, 0, 0)
        });
        Grid.SetColumn(brand, 0);
        grid.Children.Add(brand);

        var tools = new StackPanel
        {
            Orientation = Orientation.Horizontal, Spacing = 8,
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center
        };
        tools.Children.Add(ToolButton("打开项目", () => _ = OpenProject()));
        tools.Children.Add(ToolButton("保存", SaveNow));
        tools.Children.Add(ToolButton("另存为", () => _ = SaveProjectAs()));
        tools.Children.Add(ToolButton("导出源码", () => _ = ExportAll(), true));
        Grid.SetColumn(tools, 1);
        grid.Children.Add(tools);

        var right = new StackPanel
        {
            Orientation = Orientation.Horizontal, Spacing = 8, VerticalAlignment = VerticalAlignment.Center
        };
        right.Children.Add(ToolButton("打开文件夹", () => _ = OpenWorkspace()));
        right.Children.Add(ToolButton("◧ 文件区", ToggleFilePanel));
        Grid.SetColumn(right, 2);
        grid.Children.Add(right);

        bar.Child = grid;
        return bar;
    }

    private Button ToolButton(string text, Action onClick, bool primary = false)
    {
        var b = new Button
        {
            Content = text,
            Padding = new Thickness(14, 7),
            FontSize = 12.5,
            CornerRadius = new CornerRadius(9),
            BorderThickness = new Thickness(primary ? 0 : 1),
            Background = primary ? Palette.Accent : new SolidColorBrush(Color.Parse("#F2EFE9")),
            Foreground = primary ? Brushes.White : Palette.Text,
            BorderBrush = Palette.Border
        };
        b.Click += (_, _) => onClick();
        return b;
    }

    private Control BuildBlockArea()
    {
        var palette = new PaletteView(_renderer) { Width = 202 };
        palette.Picked += t =>
        {
            _canvas.AddBlock(t);
            RefreshCode();
        };

        var dock = new DockPanel { Background = Palette.CanvasBg };
        DockPanel.SetDock(palette, Dock.Left);
        dock.Children.Add(palette);
        dock.Children.Add(_canvas);
        return dock;
    }

    private Control BuildRightPanel()
    {
        var grid = new Grid
        {
            RowDefinitions = new RowDefinitions("40,0.9*,5,40,1.42*,26,96"),
            Background = Palette.PanelBg
        };

        var codeHead = new Grid { ColumnDefinitions = new ColumnDefinitions("*,Auto,Auto"), Margin = new Thickness(12, 0, 12, 0) };
        _codeTitle = new TextBlock
        {
            Text = "代码预览", FontSize = 12.5, FontWeight = FontWeight.SemiBold,
            Foreground = Palette.TextDim, VerticalAlignment = VerticalAlignment.Center
        };
        codeHead.Children.Add(_codeTitle);

        _langCombo = new ComboBox
        {
            Width = 110, FontSize = 12, VerticalAlignment = VerticalAlignment.Center,
            ItemsSource = new[] { "C#", "C++", "Java", "Arduino" },
            SelectedIndex = 0
        };
        _langCombo.SelectionChanged += (_, _) =>
        {
            if (_switchingFile) return;
            var f = Current;
            if (f == null) return;
            f.Lang = (TargetLanguage)Math.Max(0, _langCombo.SelectedIndex);
            RefreshFileList();
            RefreshCode();
            MarkDirty();
        };
        Grid.SetColumn(_langCombo, 1);
        codeHead.Children.Add(_langCombo);

        var copy = SmallButton("复制", async () =>
        {
            var clipboard = Clipboard;
            if (clipboard != null) await clipboard.SetTextAsync(_codeBox.Text ?? "");
            SetStatus("已复制到剪贴板");
        });
        copy.Margin = new Thickness(8, 0, 0, 0);
        Grid.SetColumn(copy, 2);
        codeHead.Children.Add(copy);

        Grid.SetRow(codeHead, 0);
        grid.Children.Add(codeHead);

        _codeBox = new CodeView();
        var codeScroll = new ScrollViewer
        {
            Content = _codeBox,
            HorizontalScrollBarVisibility = ScrollBarVisibility.Auto,
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
            Background = new SolidColorBrush(Color.Parse("#1B1F27"))
        };
        Grid.SetRow(codeScroll, 1);
        grid.Children.Add(codeScroll);

        var sp = new GridSplitter { Height = 5, Background = Palette.Border, ResizeDirection = GridResizeDirection.Rows };
        Grid.SetRow(sp, 2);
        grid.Children.Add(sp);

        var stageHead = new Grid { ColumnDefinitions = new ColumnDefinitions("*,Auto"), Margin = new Thickness(12, 0, 12, 0) };
        stageHead.Children.Add(new TextBlock
        {
            Text = "效果展示", FontSize = 12.5, FontWeight = FontWeight.SemiBold,
            Foreground = Palette.TextDim, VerticalAlignment = VerticalAlignment.Center
        });

        var runTools = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6, VerticalAlignment = VerticalAlignment.Center };

        _runBtn = SmallButton("▶ 运行", RunProgram, true);
        _pauseBtn = SmallButton("⏸ 暂停", TogglePause);
        var step = SmallButton("⏭ 单步", StepOnce);
        var reset = SmallButton("↺ 重置", ResetRun);
        runTools.Children.Add(_runBtn);
        runTools.Children.Add(_pauseBtn);
        runTools.Children.Add(step);
        runTools.Children.Add(reset);

        Grid.SetColumn(runTools, 1);
        stageHead.Children.Add(runTools);

        Grid.SetRow(stageHead, 3);
        grid.Children.Add(stageHead);

        _stage = new StageView { Interpreter = _vm };
        var stageBorder = new Border
        {
            Margin = new Thickness(12, 0, 12, 8),
            CornerRadius = new CornerRadius(12),
            ClipToBounds = true,
            BorderBrush = Palette.Border,
            BorderThickness = new Thickness(1),
            Child = _stage
        };
        Grid.SetRow(stageBorder, 4);
        grid.Children.Add(stageBorder);

        var conHead = new Grid { ColumnDefinitions = new ColumnDefinitions("*,Auto"), Margin = new Thickness(14, 0, 12, 4) };
        conHead.Children.Add(new TextBlock
        {
            Text = "控制台输出", FontSize = 11.5, Foreground = Palette.TextDim,
            VerticalAlignment = VerticalAlignment.Center
        });
        var clearBtn = new Button
        {
            Content = "清空",
            FontSize = 10.5,
            Padding = new Thickness(8, 1),
            Background = Brushes.Transparent,
            BorderThickness = new Thickness(0),
            Foreground = Palette.TextDim
        };
        clearBtn.Click += (_, _) =>
        {
            _vm.State.Output.Clear();
            _lastOutCount = -1;
            _consoleBox.Text = "";
        };
        Grid.SetColumn(clearBtn, 1);
        conHead.Children.Add(clearBtn);
        Grid.SetRow(conHead, 5);
        grid.Children.Add(conHead);

        _consoleBox = new TextBox
        {
            IsReadOnly = true,
            AcceptsReturn = true,
            FontFamily = new FontFamily(Palette.MonoStack),
            FontSize = 11.5,
            TextWrapping = TextWrapping.NoWrap,
            Background = new SolidColorBrush(Color.Parse("#22262E")),
            Foreground = new SolidColorBrush(Color.Parse("#9FE3B8")),
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(0),
            Padding = new Thickness(14, 8),
            VerticalContentAlignment = VerticalAlignment.Top
        };
        ScrollViewer.SetHorizontalScrollBarVisibility(_consoleBox, ScrollBarVisibility.Auto);
        Grid.SetRow(_consoleBox, 6);
        grid.Children.Add(_consoleBox);

        return grid;
    }

    private Button SmallButton(string text, Action onClick, bool primary = false)
    {
        var b = new Button
        {
            Content = text,
            FontSize = 11.5,
            Padding = new Thickness(11, 4),
            CornerRadius = new CornerRadius(8),
            BorderThickness = new Thickness(primary ? 0 : 1),
            Background = primary ? Palette.Accent : new SolidColorBrush(Color.Parse("#F2EFE9")),
            Foreground = primary ? Brushes.White : Palette.Text,
            BorderBrush = Palette.Border
        };
        b.Click += (_, _) => onClick();
        return b;
    }

    private Control BuildStatusBar()
    {
        var bar = new Border
        {
            Background = Palette.PanelAlt,
            BorderBrush = Palette.Border,
            BorderThickness = new Thickness(0, 1, 0, 0)
        };
        _statusText = new TextBlock
        {
            Text = "就绪",
            FontSize = 11,
            Foreground = Palette.TextDim,
            VerticalAlignment = VerticalAlignment.Center,
            Margin = new Thickness(14, 0)
        };
        bar.Child = _statusText;
        return bar;
    }

    // ══════════════════════════ 文件与代码 ══════════════════════════

    private ProjectFile? Current =>
        _selected >= 0 && _selected < _project.Files.Count ? _project.Files[_selected] : null;

    private void SelectFile(int index)
    {
        if (_project.Files.Count == 0) return;
        _selected = Math.Clamp(index, 0, _project.Files.Count - 1);
        _project.SelectedIndex = _selected;
        var f = _project.Files[_selected];
        _externalPreview = null;

        _canvas.Script = f.Script;
        _switchingFile = true;
        _langCombo.SelectedIndex = (int)f.Lang;
        _switchingFile = false;

        RefreshFileList();
        RefreshCode();
        ResetRun();
        SetStatus($"已打开 {f.FileName}");
    }

    private void RefreshFileList()
    {
        _fileList.Children.Clear();
        for (int i = 0; i < _project.Files.Count; i++)
        {
            var f = _project.Files[i];
            bool sel = i == _selected;

            var row = new Border
            {
                CornerRadius = new CornerRadius(9),
                Padding = new Thickness(9, 7),
                Background = sel ? new SolidColorBrush(Color.FromArgb(32, 232, 112, 58)) : Brushes.Transparent,
                Cursor = new Cursor(StandardCursorType.Hand)
            };

            var line = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
            line.Children.Add(new Border
            {
                Width = 7, Height = 7, CornerRadius = new CornerRadius(4),
                Background = new SolidColorBrush(Color.Parse(f.Lang.Badge())),
                VerticalAlignment = VerticalAlignment.Center
            });
            line.Children.Add(new TextBlock
            {
                Text = f.Name, FontSize = 12.5,
                Foreground = sel ? Palette.Text : new SolidColorBrush(Color.Parse("#4A4E57")),
                FontWeight = sel ? FontWeight.SemiBold : FontWeight.Normal,
                VerticalAlignment = VerticalAlignment.Center
            });
            line.Children.Add(new TextBlock
            {
                Text = f.Lang.Ext(), FontSize = 10.5, Foreground = Palette.TextDim,
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(0, 1, 0, 0)
            });
            row.Child = line;

            int idx = i;
            row.PointerPressed += (_, _) => SelectFile(idx);
            _fileList.Children.Add(row);
        }
    }

    private void RefreshCode()
    {
        if (_externalPreview != null)
        {
            _codeTitle.Text = "只读预览 · " + Path.GetFileName(_externalPreview);
            return;
        }
        var f = Current;
        if (f == null) return;

        var code = CodeGenerator.Generate(f.Script, f.Lang, f.UnitName);
        _codeBox.Text = code;
        _codeTitle.Text = $"代码预览 · {f.FileName}";
        UpdateStatus();
    }

    private async Task NewFile()
    {
        var name = await PromptWindow.Ask(this, "新建文件", $"file{_project.Files.Count + 1}", "文件名（不需要写扩展名）");
        if (string.IsNullOrWhiteSpace(name)) return;

        _project.Files.Add(new ProjectFile
        {
            Name = name.Trim(),
            Lang = Current?.Lang ?? TargetLanguage.CSharp,
            Script = new Script()
        });
        SelectFile(_project.Files.Count - 1);
        MarkDirty();
    }

    private async Task RenameFile()
    {
        var f = Current;
        if (f == null) return;
        var name = await PromptWindow.Ask(this, "重命名文件", f.Name, "新的文件名");
        if (string.IsNullOrWhiteSpace(name)) return;
        f.Name = name.Trim();
        RefreshFileList();
        RefreshCode();
        MarkDirty();
    }

    private void DeleteFile()
    {
        if (_project.Files.Count <= 1) { SetStatus("至少保留一个文件"); return; }
        _project.Files.RemoveAt(_selected);
        SelectFile(Math.Min(_selected, _project.Files.Count - 1));
        MarkDirty();
    }

    private void LoadSample()
    {
        var f = Current;
        if (f == null) return;
        f.Script = SampleScripts.Starter();
        _canvas.Script = f.Script;
        RefreshCode();
        MarkDirty();
    }

    // ══════════════════════════ 积木事件 ══════════════════════════

    private void OnBlocksChanged()
    {
        RefreshCode();
        MarkDirty();
    }

    private async void OnFieldEdit(Block block, string key)
    {
        var def = BlockDefs.Of(block.Type);
        var seg = def.Segments.FirstOrDefault(s => s.Key == key);
        if (seg == null) return;

        if (seg.Kind == SegKind.Drop)
        {
            var cur = block.Text(key, seg.DefaultText);
            int i = Array.IndexOf(seg.Options, cur);
            block.Texts[key] = seg.Options[(i + 1 + seg.Options.Length) % seg.Options.Length];
            _canvas.Refresh();
            RefreshCode();
            MarkDirty();
            return;
        }

        if (seg.Kind == SegKind.Num)
        {
            var txt = await PromptWindow.Ask(this, "修改数值", BS.NumText(block.Num(key)),
                $"{def.Label} · 输入一个数字");
            if (txt == null) return;
            if (double.TryParse(txt, out var v)) block.Nums[key] = v;
            else SetStatus("输入的不是数字，已忽略");
        }
        else
        {
            var txt = await PromptWindow.Ask(this, "修改文本", block.Text(key, seg.DefaultText),
                $"{def.Label} · 输入文本");
            if (txt == null) return;
            block.Texts[key] = txt;
        }

        _canvas.Refresh();
        RefreshCode();
        MarkDirty();
    }

    // ══════════════════════════ 运行 ══════════════════════════

    private void RunProgram()
    {
        var f = Current;
        if (f == null) return;
        _consoleBox.Text = "";
        _lastOutCount = -1;
        _vm.Load(f.Script);
        _vm.Start();
        _vm.SingleStep = false;
        _runBtn.Content = "▶ 运行中";
        _pauseBtn.Content = "⏸ 暂停";
        _stage.InvalidateVisual();
        FlushConsole();
        SetStatus("运行中…");
        UpdateStatus();
    }

    private void TogglePause()
    {
        if (!_vm.IsRunning) return;
        if (_vm.IsPaused) { _vm.Resume(); _pauseBtn.Content = "⏸ 暂停"; }
        else { _vm.Pause(); _pauseBtn.Content = "⏵ 继续"; }
    }

    private void StepOnce()
    {
        if (!_vm.IsRunning)
        {
            var f = Current;
            if (f == null) return;
            _vm.Load(f.Script);
            _vm.Start();
            _vm.Pause();
            _pauseBtn.Content = "⏵ 继续";
        }
        _vm.StepOnce(NowMs);
        _stage.InvalidateVisual();
        FlushConsole();
    }

    private void ResetRun()
    {
        _vm.Reset();
        _consoleBox.Text = "";
        _lastOutCount = -1;
        _runBtn.Content = "▶ 运行";
        _pauseBtn.Content = "⏸ 暂停";
        _stage.InvalidateVisual();
        UpdateStatus();
    }

    private void OnTick(object? sender, EventArgs e)
    {
        if (!_vm.IsRunning) return;

        _vm.Tick(NowMs);
        _stage.InvalidateVisual();
        FlushConsole();

        if (!_vm.IsRunning)
        {
            _runBtn.Content = "▶ 运行";
            SetStatus("运行结束");
        }
    }

    private void FlushConsole()
    {
        if (_vm.State.Output.Count == _lastOutCount) return;
        _lastOutCount = _vm.State.Output.Count;
        _consoleBox.Text = string.Join("\n", _vm.State.Output);
        _consoleBox.CaretIndex = _consoleBox.Text?.Length ?? 0;
    }

    // ══════════════════════════ 打开 / 保存文件 ══════════════════════════

    private async Task OpenProject()
    {
        try
        {
            var files = await StorageProvider.OpenFilePickerAsync(new Avalonia.Platform.Storage.FilePickerOpenOptions
            {
                Title = "打开 JocherCard 项目",
                AllowMultiple = false,
                FileTypeFilter = new[]
                {
                    new Avalonia.Platform.Storage.FilePickerFileType("JocherCard 项目")
                    {
                        Patterns = new[] { "*.jcproj", "*.json" }
                    },
                    Avalonia.Platform.Storage.FilePickerFileTypes.All
                }
            });
            if (files.Count == 0) return;

            var path = files[0].Path.LocalPath;
            var p = ProjectStore.LoadFrom(path);
            if (p == null) { SetStatus($"无法解析：{Path.GetFileName(path)}"); return; }

            _project = p;
            _project.Name = Path.GetFileNameWithoutExtension(path);
            _project.RootPath ??= Path.GetDirectoryName(path);
            _selected = 0;
            _dirty = false;
            SelectFile(0);
            RefreshWorkspace();
            SetStatus($"已打开项目 {Path.GetFileName(path)}");
        }
        catch (Exception ex)
        {
            SetStatus("打开失败：" + ex.Message);
        }
    }

    private async Task SaveProjectAs()
    {
        try
        {
            var file = await StorageProvider.SaveFilePickerAsync(new Avalonia.Platform.Storage.FilePickerSaveOptions
            {
                Title = "项目另存为",
                SuggestedFileName = _project.Name + ".jcproj",
                DefaultExtension = "jcproj",
                FileTypeChoices = new[]
                {
                    new Avalonia.Platform.Storage.FilePickerFileType("JocherCard 项目")
                    {
                        Patterns = new[] { "*.jcproj" }
                    }
                }
            });
            if (file == null) return;

            var path = file.Path.LocalPath;
            ProjectStore.SaveTo(_project, path);
            _dirty = false;
            UpdateStatus();
            SetStatus($"已保存到 {path}");
        }
        catch (Exception ex)
        {
            SetStatus("保存失败：" + ex.Message);
        }
    }

    private async Task OpenWorkspace()
    {
        try
        {
            var folders = await StorageProvider.OpenFolderPickerAsync(new Avalonia.Platform.Storage.FolderPickerOpenOptions
            {
                Title = "选择工作区文件夹（导出源码默认放这里）",
                AllowMultiple = false
            });
            if (folders.Count == 0) return;

            _project.RootPath = folders[0].Path.LocalPath;
            RefreshWorkspace();
            SetStatus("工作区：" + _project.RootPath);
        }
        catch (Exception ex)
        {
            SetStatus("打开文件夹失败：" + ex.Message);
        }
    }

    private static readonly HashSet<string> CodeExts = new(StringComparer.OrdinalIgnoreCase)
    {
        ".cs", ".cpp", ".cc", ".h", ".hpp", ".java", ".ino", ".js", ".py", ".json", ".md", ".txt"
    };

    private void RefreshWorkspace()
    {
        if (_workspaceList == null) return;
        _workspaceList.Children.Clear();

        var root = _project.RootPath;
        if (string.IsNullOrEmpty(root) || !Directory.Exists(root))
        {
            _workspaceList.Children.Add(new TextBlock
            {
                Text = "未选择文件夹。点顶栏「打开文件夹」后，这里会列出磁盘上的源码文件，点一下即可预览。",
                FontSize = 11, Foreground = Palette.TextDim,
                TextWrapping = TextWrapping.Wrap, Margin = new Thickness(6, 2, 6, 6)
            });
            return;
        }

        List<string> list;
        try
        {
            list = Directory.EnumerateFiles(root, "*", SearchOption.TopDirectoryOnly)
                .Where(f => CodeExts.Contains(Path.GetExtension(f)))
                .OrderBy(f => f, StringComparer.OrdinalIgnoreCase)
                .Take(80)
                .ToList();
        }
        catch { list = new List<string>(); }

        _workspaceList.Children.Add(new TextBlock
        {
            Text = root, FontSize = 10, Foreground = Palette.TextDim,
            TextTrimming = TextTrimming.CharacterEllipsis,
            Margin = new Thickness(6, 0, 6, 5)
        });

        if (list.Count == 0)
        {
            _workspaceList.Children.Add(new TextBlock
            {
                Text = "（这个文件夹里没有源码文件）", FontSize = 11,
                Foreground = Palette.TextDim, Margin = new Thickness(6, 2)
            });
            return;
        }

        foreach (var f in list)
        {
            var color = Path.GetExtension(f).ToLowerInvariant() switch
            {
                ".cs" => "#7C3AED",
                ".cpp" or ".cc" or ".h" or ".hpp" => "#2563EB",
                ".java" => "#DC2626",
                ".ino" => "#0E9F6E",
                _ => "#94A3B8"
            };

            var row = new Border
            {
                CornerRadius = new CornerRadius(7),
                Padding = new Thickness(8, 5),
                Cursor = new Cursor(StandardCursorType.Hand),
                Background = Brushes.Transparent
            };
            var line = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 7 };
            line.Children.Add(new Border
            {
                Width = 6, Height = 6, CornerRadius = new CornerRadius(3),
                Background = new SolidColorBrush(Color.Parse(color)),
                VerticalAlignment = VerticalAlignment.Center
            });
            line.Children.Add(new TextBlock
            {
                Text = Path.GetFileName(f), FontSize = 11.5,
                Foreground = new SolidColorBrush(Color.Parse("#4A4E57")),
                TextTrimming = TextTrimming.CharacterEllipsis
            });
            row.Child = line;

            var path = f;
            row.PointerEntered += (_, _) => row.Background = new SolidColorBrush(Color.FromArgb(20, 232, 112, 58));
            row.PointerExited += (_, _) => row.Background = Brushes.Transparent;
            row.PointerPressed += (_, _) => ShowExternal(path);
            _workspaceList.Children.Add(row);
        }
    }

    private void ShowExternal(string path)
    {
        try
        {
            var text = File.ReadAllText(path);
            if (text.Length > 200_000) text = text[..200_000] + "\n// …文件过长，已截断";
            _codeBox.Text = text;
            _codeTitle.Text = "只读预览 · " + Path.GetFileName(path);
            _externalPreview = path;
            SetStatus("预览工作区文件 " + Path.GetFileName(path));
        }
        catch (Exception ex)
        {
            SetStatus("读取失败：" + ex.Message);
        }
    }

    // ══════════════════════════ 持久化 / 导出 ══════════════════════════

    private void MarkDirty()
    {
        _dirty = true;
        UpdateStatus();
    }

    private void SaveNow()
    {
        ProjectStore.Save(_project);
        _dirty = false;
        UpdateStatus();
        SetStatus("已保存到本地");
    }

    private async Task ExportAll()
    {
        var folders = await StorageProvider.OpenFolderPickerAsync(new Avalonia.Platform.Storage.FolderPickerOpenOptions
        {
            Title = "选择导出目录",
            AllowMultiple = false
        });
        if (folders.Count == 0) return;

        var dir = folders[0].Path.LocalPath;
        var count = 0;

        foreach (var f in _project.Files)
        {
            var code = CodeGenerator.Generate(f.Script, f.Lang, f.UnitName);
            var path = Path.Combine(dir, f.FileName);
            await File.WriteAllTextAsync(path, code, new UTF8Encoding(false));
            count++;
        }

        SetStatus($"已导出 {count} 个文件到 {dir}");
    }

    private void OnWindowKeyDown(object? sender, KeyEventArgs e)
    {
        if (e.KeyModifiers == KeyModifiers.Control && e.Key == Key.S)
        {
            SaveNow();
            e.Handled = true;
        }
        else if (e.KeyModifiers == KeyModifiers.Control && e.Key == Key.E)
        {
            _ = ExportAll();
            e.Handled = true;
        }
        else if (e.Key == Key.F5)
        {
            RunProgram();
            e.Handled = true;
        }
    }

    // ══════════════════════════ 状态栏 ══════════════════════════

    private void SetStatus(string msg)
    {
        _statusHint = msg;
        UpdateStatus();
    }

    private void UpdateStatus()
    {
        var f = Current;
        int blocks = f?.Script.AllBlocks().Count() ?? 0;
        var run = _vm.IsRunning ? (_vm.IsPaused ? "⏸ 已暂停" : "▶ 运行中") : "■ 空闲";
        _statusText.Text =
            $"{_statusHint}    ·    {run}    ·    {EngineFactory.Describe(_vm)}    ·    " +
            $"文件 {_project.Files.Count} 个    ·    当前 {f?.FileName ?? "-"}    ·    积木 {blocks} 块    ·    {(_dirty ? "未保存" : "已保存")}";
        Title = $"JocherCard · {_project.Name}{(_dirty ? "  *" : "")}";
    }
}

/// <summary>项目本地存储。</summary>
public static class ProjectStore
{
    private static readonly JsonSerializerOptions Opts = new() { WriteIndented = true };

    public static string Dir =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "JocherCard");

    public static string FilePath => Path.Combine(Dir, "project.json");

    public static Project? Load()
    {
        try
        {
            if (!File.Exists(FilePath)) return null;
            return JsonSerializer.Deserialize<Project>(File.ReadAllText(FilePath), Opts);
        }
        catch
        {
            return null;
        }
    }

    public static Project? LoadFrom(string path)
    {
        try
        {
            if (!File.Exists(path)) return null;
            var p = JsonSerializer.Deserialize<Project>(File.ReadAllText(path), Opts);
            if (p == null || p.Files.Count == 0) return null;
            return p;
        }
        catch
        {
            return null;
        }
    }

    public static void SaveTo(Project p, string path)
    {
        try
        {
            var dir = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.WriteAllText(path, JsonSerializer.Serialize(p, Opts));
        }
        catch
        {
            // 忽略
        }
    }

    public static void Save(Project p)
    {
        try
        {
            Directory.CreateDirectory(Dir);
            File.WriteAllText(FilePath, JsonSerializer.Serialize(p, Opts));
        }
        catch
        {
            // 只读目录等情况静默忽略
        }
    }
}
