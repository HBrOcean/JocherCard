using System;
using System.Linq;
using Avalonia;

namespace JocherCard;

internal static class Program
{
    [STAThread]
    public static int Main(string[] args)
    {
        // 无界面自检：dotnet run -- --selftest [输出目录]
        if (args.Contains("--selftest"))
        {
            var dir = args.SkipWhile(a => a != "--selftest").Skip(1).FirstOrDefault() ?? "selftest-out";
            return Diagnostics.SelfTest.Run(dir);
        }

        BuildAvaloniaApp().StartWithClassicDesktopLifetime(args);
        return 0;
    }

    public static AppBuilder BuildAvaloniaApp()
        => AppBuilder.Configure<App>()
            .UsePlatformDetect()
            .LogToTrace();
}
