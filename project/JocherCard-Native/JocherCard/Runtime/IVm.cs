using System;
using JocherCard.Models;

namespace JocherCard.Runtime;

/// <summary>
/// 执行引擎的统一外观。两套实现并存：
///   · VmEngine    —— TypeScript 编写的 scratch-vm 风格引擎（默认）
///   · Interpreter —— 早期 C# 内置解释器（回退 / 自检对照）
/// </summary>
public interface IVm
{
    RunState State { get; }
    bool IsRunning { get; }
    bool IsPaused { get; }
    bool SingleStep { get; set; }

    event Action<string>? Printed;

    void Load(Script? script);
    void Start();
    void Pause();
    void Resume();
    void Reset();
    void Tick(long nowMs);
    void StepOnce(long nowMs);
    void Stop();
}
