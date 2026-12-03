using System;
using JocherCard.Runtime;

namespace JocherCard.Engine;

/// <summary>
/// TypeScript 引擎的宿主：引擎里所有「看得见」的副作用都从这里回到 C#。
/// 方法名刻意用 camelCase —— Jint 的 CLR 互操作按名字匹配，JS 侧写的是 host.turtleForward()。
/// </summary>
public sealed class VmHost
{
    public RunState State { get; }

    public VmHost(RunState state) => State = state;

    // ── 绘图 ──
    public void turtleForward(double n)
    {
        double rad = State.Dir * Math.PI / 180.0;
        double nx = State.X + Math.Sin(rad) * n;
        double ny = State.Y + Math.Cos(rad) * n;
        if (State.Pen)
        {
            State.Trail.Add(new TrailSegment { X1 = State.X, Y1 = State.Y, X2 = nx, Y2 = ny, Color = State.Color });
            if (State.Trail.Count > 4000) State.Trail.RemoveAt(0);
        }
        State.X = nx;
        State.Y = ny;
    }

    public void turtleRight(double deg) => State.Dir += deg;

    public void turtleSetPen(bool down) => State.Pen = down;

    public void turtleSetColor(string color) => State.Color = string.IsNullOrEmpty(color) ? "黑" : color;

    public void turtleClear() => State.Trail.Clear();

    // ── 硬件 ──
    public void ledWrite(double pin, double value)
    {
        int i = Math.Abs((int)pin) % State.Leds.Length;
        State.Leds[i] = (int)Math.Clamp(value, 0, 255);
    }

    // ── 输出 ──
    public void print(string text) => Emit(text ?? string.Empty);

    public void warn(string text) => Emit("[警告] " + (text ?? string.Empty));

    public string readLine() => string.Empty;

    private void Emit(string s)
    {
        State.Output.Add(s);
        if (State.Output.Count > 800) State.Output.RemoveAt(0);
        Printed?.Invoke(s);
    }

    /// <summary>供 VmEngine 主动往控制台补一行（开始/结束提示）</summary>
    public void raisePrinted(string s) => Printed?.Invoke(s);

    public event Action<string>? Printed;
}
