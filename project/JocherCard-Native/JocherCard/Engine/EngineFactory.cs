using System;
using JocherCard.Engine;
using JocherCard.Runtime;

namespace JocherCard.Engine;

/// <summary>
/// 引擎选择：默认用 TypeScript 引擎；初始化失败或设置环境变量 JOCHE_CARD_ENGINE=cs 时退回 C# 解释器。
/// </summary>
public static class EngineFactory
{
    public static IVm Create()
    {
        var pref = Environment.GetEnvironmentVariable("JOCHE_CARD_ENGINE");
        if (string.Equals(pref, "cs", StringComparison.OrdinalIgnoreCase))
            return new Interpreter();

        try
        {
            return new VmEngine();
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine("[JocherCard] TS 引擎初始化失败，回退 C# 解释器：" + ex.Message);
            return new Interpreter();
        }
    }

    public static string Describe(IVm vm) => vm switch
    {
        VmEngine v => $"TS 引擎 {v.Version}（Jint · {v.BootMs:F0}ms）",
        _ => "C# 解释器",
    };
}
