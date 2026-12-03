using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using JocherCard.Blocks;
using JocherCard.Models;

namespace JocherCard.CodeGen;

public sealed class CodeWriter
{
    private readonly StringBuilder _sb = new();
    private int _level;

    public void Indent() => _level++;
    public void Outdent() => _level = Math.Max(0, _level - 1);

    public void Line(string s = "")
    {
        if (s.Length == 0) { _sb.AppendLine(); return; }
        _sb.Append(new string(' ', _level * 4));
        _sb.AppendLine(s);
    }

    public void Open(string s) { Line(s); Line("{"); Indent(); }
    public void Close(string s = "}") { Outdent(); Line(s); }
    public void Raw(string s) => _sb.Append(s);
    public override string ToString() => _sb.ToString();
}

/// <summary>把积木脚本生成为四种目标语言的完整源码。</summary>
public static class CodeGenerator
{
    private enum L { Cs, Cpp, Java, Ard }

    private sealed class Ctx
    {
        public Dictionary<string, string> VarTypes = new();
        public HashSet<string> Arrays = new();
    }

    public static string Generate(Script script, TargetLanguage lang, string unit)
        => lang switch
        {
            TargetLanguage.CSharp => Build(script, L.Cs, unit),
            TargetLanguage.Cpp => Build(script, L.Cpp, unit),
            TargetLanguage.Java => Build(script, L.Java, unit),
            TargetLanguage.Arduino => Build(script, L.Ard, unit),
            _ => ""
        };

    // ────────────────────────── 骨架 ──────────────────────────

    private static string Build(Script script, L lang, string unit)
    {
        var ctx = new Ctx();
        Collect(script, ctx);
        var funcs = FindFunctions(script);
        var body = TopLevel(script);

        var w = new CodeWriter();
        Header(w, lang, unit, ctx);

        if (lang == L.Cs)
        {
            w.Line();
            w.Open("static class Program");
            foreach (var f in funcs) { w.Line(); EmitFunction(w, f, lang, ctx); }
            w.Line();
            w.Open("static void Main()");
            EmitStatements(w, body, lang, ctx, 1);
            w.Close();
            w.Line();
            Helpers(w, lang);
            w.Close();
        }
        else if (lang == L.Java)
        {
            w.Line();
            w.Open($"public class {unit}");
            foreach (var f in funcs) { w.Line(); EmitFunction(w, f, lang, ctx); }
            w.Line();
            w.Open("public static void main(String[] args)");
            EmitStatements(w, body, lang, ctx, 1);
            w.Close();
            w.Line();
            Helpers(w, lang);
            w.Close();
        }
        else if (lang == L.Cpp)
        {
            foreach (var f in funcs) { w.Line(); EmitFunction(w, f, lang, ctx); }
            w.Line();
            Helpers(w, lang);
            w.Line();
            w.Open("int main()");
            EmitStatements(w, body, lang, ctx, 1);
            w.Line("return 0;");
            w.Close();
        }
        else
        {
            // Arduino：变量提到全局，函数定义在 setup 之前
            w.Line("// 积木变量（全局，setup / loop / 函数共用）");
            foreach (var (name, t) in ctx.VarTypes)
                w.Line(ctx.Arrays.Contains(name) ? $"{ArdType(t)} {name}[64];" : $"{ArdType(t)} {name} = 0;");
            w.Line();
            foreach (var f in funcs) { w.Line(); EmitFunction(w, f, lang, ctx); }
            w.Line();
            Helpers(w, lang);
            w.Line();
            w.Open("void setup()");
            w.Line("Serial.begin(9600);");
            w.Line();
            EmitStatements(w, body, lang, ctx, 1);
            w.Close();
            w.Line();
            w.Open("void loop()");
            w.Line("// 积木程序在 setup 中执行完毕，这里保持空闲");
            w.Line("delay(1000);");
            w.Close();
        }

        return w.ToString();
    }

    private static void Header(CodeWriter w, L lang, string unit, Ctx ctx)
    {
        var name = lang switch { L.Cs => "C#", L.Cpp => "C++17", L.Java => "Java", _ => "Arduino" };
        w.Line("// ═══════════════════════════════════════════════════");
        w.Line($"//  {unit} — 由 JocherCard 积木代码工坊生成（{name}）");
        w.Line(lang switch
        {
            L.Cs => "//  直接 dotnet run，或放进任意控制台工程",
            L.Cpp => $"//  g++ -std=c++17 {unit}.cpp -o {unit} && ./{unit}",
            L.Java => $"//  javac {unit}.java && java {unit}",
            _ => "//  用 Arduino IDE / arduino-cli 打开即可烧录"
        });
        w.Line("// ═══════════════════════════════════════════════════");

        switch (lang)
        {
            case L.Cs:
                w.Line("using System;");
                break;
            case L.Cpp:
                w.Line("#include <iostream>");
                w.Line("#include <string>");
                w.Line("#include <cmath>");
                w.Line("#include <cstdlib>");
                w.Line("#include <thread>");
                w.Line("#include <chrono>");
                break;
            case L.Java:
                w.Line("import java.util.Scanner;");
                break;
        }
    }

    // ────────────────────────── 收集 ──────────────────────────

    private static void Collect(Script script, Ctx ctx)
    {
        foreach (var b in script.AllBlocks())
        {
            if (b.Type == "var_decl")
                ctx.VarTypes[b.Text("name", "v")] = b.Text("type", "int");
            else if (b.Type == "array_decl")
            {
                var n = b.Text("name", "arr");
                ctx.VarTypes[n] = b.Text("type", "int");
                ctx.Arrays.Add(n);
            }
            else if (b.Type is "var_set" or "var_add" or "var_get")
            {
                var n = b.Text("name", "v");
                if (!ctx.VarTypes.ContainsKey(n)) ctx.VarTypes[n] = "int";
            }
        }
    }

    private static List<Block> FindFunctions(Script script)
    {
        var list = new List<Block>();
        void Walk(List<Block> bs)
        {
            foreach (var b in bs)
            {
                if (b.Type == "func_def") { list.Add(b); continue; }
                Walk(b.Body);
                Walk(b.Else);
            }
        }
        foreach (var st in script.Stacks) Walk(st);
        return list;
    }

    private static List<Block> TopLevel(Script script)
    {
        var list = new List<Block>();
        foreach (var st in script.Stacks)
        {
            if (st.Count == 0 || st[0].Detached) continue;
            list.AddRange(st);
        }
        return list;
    }

    // ────────────────────────── 语句 ──────────────────────────

    private static void EmitStatements(CodeWriter w, List<Block> list, L lang, Ctx ctx, int depth)
    {
        foreach (var b in list) EmitStatement(w, b, lang, ctx, depth);
    }

    private static void EmitStatement(CodeWriter w, Block b, L lang, Ctx ctx, int depth)
    {
        switch (b.Type)
        {
            case "main_entry":
                w.Line("// ── 程序入口 ──");
                break;

            case "func_def":
                w.Line($"// 函数 {b.Text("name", "myFunc")} 定义见上方");
                break;

            case "var_decl":
            {
                var t = b.Text("type", "int");
                var n = b.Text("name", "x");
                if (lang == L.Ard) break; // Arduino 已在全局声明
                w.Line($"{TypeName(t, lang)} {n} = {Expr(b.Inputs.GetValueOrDefault("init"), lang, ctx)};");
                break;
            }

            case "var_set":
                w.Line($"{b.Text("name", "x")} = {Expr(b.Inputs.GetValueOrDefault("value"), lang, ctx)};");
                break;

            case "var_add":
                w.Line($"{b.Text("name", "x")} += {Expr(b.Inputs.GetValueOrDefault("value"), lang, ctx)};");
                break;

            case "println":
                w.Line(PrintCall(Expr(b.Inputs.GetValueOrDefault("value"), lang, ctx), lang, true));
                break;

            case "print":
                w.Line(PrintCall(Expr(b.Inputs.GetValueOrDefault("value"), lang, ctx), lang, false));
                break;

            case "if":
                w.Open($"if ({Expr(b.Inputs.GetValueOrDefault("cond"), lang, ctx)})");
                EmitStatements(w, b.Body, lang, ctx, depth + 1);
                w.Close();
                break;

            case "if_else":
                w.Open($"if ({Expr(b.Inputs.GetValueOrDefault("cond"), lang, ctx)})");
                EmitStatements(w, b.Body, lang, ctx, depth + 1);
                w.Outdent();
                w.Line("}");
                w.Line("else");
                w.Line("{");
                w.Indent();
                EmitStatements(w, b.Else, lang, ctx, depth + 1);
                w.Close();
                break;

            case "for":
            {
                var v = b.Text("i", "i");
                w.Open($"for (int {v} = {IntExpr(b.Inputs.GetValueOrDefault("from"), lang, ctx)}; " +
                       $"{v} < {IntExpr(b.Inputs.GetValueOrDefault("to"), lang, ctx)}; {v}++)");
                EmitStatements(w, b.Body, lang, ctx, depth + 1);
                w.Close();
                break;
            }

            case "while":
                w.Open($"while ({Expr(b.Inputs.GetValueOrDefault("cond"), lang, ctx)})");
                EmitStatements(w, b.Body, lang, ctx, depth + 1);
                w.Close();
                break;

            case "break": w.Line("break;"); break;
            case "continue": w.Line("continue;"); break;

            case "array_decl":
            {
                var n = b.Text("name", "arr");
                var t = TypeName(b.Text("type", "int"), lang);
                var size = IntExpr(b.Inputs.GetValueOrDefault("size"), lang, ctx);
                if (lang == L.Ard) break;
                w.Line(lang switch
                {
                    L.Cpp => $"{t} {n}[{size}] = {{0}};",
                    _ => $"{t}[] {n} = new {t}[{size}];"
                });
                break;
            }

            case "array_set":
                w.Line($"{b.Text("name", "arr")}[(int){Expr(b.Inputs.GetValueOrDefault("index"), lang, ctx)}] = " +
                       $"{Expr(b.Inputs.GetValueOrDefault("value"), lang, ctx)};");
                break;

            case "func_call":
            {
                var call = $"{b.Text("name", "myFunc")}({b.Text("args", "")})";
                w.Line(lang == L.Ard ? call + ";" : call + ";");
                break;
            }

            case "return":
                w.Line($"return {Expr(b.Inputs.GetValueOrDefault("value"), lang, ctx)};");
                break;

            case "pin_mode":
                if (lang == L.Ard)
                    w.Line($"pinMode((int){Expr(b.Inputs.GetValueOrDefault("pin"), lang, ctx)}, {b.Text("mode", "OUTPUT")});");
                else
                    w.Line($"SimIO(\"pinMode({Expr(b.Inputs.GetValueOrDefault("pin"), lang, ctx)}, {b.Text("mode", "OUTPUT")})\");");
                break;

            case "digital_write":
                if (lang == L.Ard)
                    w.Line($"digitalWrite((int){Expr(b.Inputs.GetValueOrDefault("pin"), lang, ctx)}, {b.Text("val", "HIGH")});");
                else
                    w.Line($"SimIO(\"digitalWrite({Expr(b.Inputs.GetValueOrDefault("pin"), lang, ctx)}, {b.Text("val", "HIGH")})\");");
                break;

            case "analog_write":
                if (lang == L.Ard)
                    w.Line($"analogWrite((int){Expr(b.Inputs.GetValueOrDefault("pin"), lang, ctx)}, (int){Expr(b.Inputs.GetValueOrDefault("value"), lang, ctx)});");
                else
                    w.Line($"SimIO(\"analogWrite({Expr(b.Inputs.GetValueOrDefault("pin"), lang, ctx)}, {Expr(b.Inputs.GetValueOrDefault("value"), lang, ctx)})\");");
                break;

            case "delay_ms":
                w.Line(SleepCall(Expr(b.Inputs.GetValueOrDefault("ms"), lang, ctx), lang));
                break;

            case "turtle_forward":
                w.Line($"{TurtlePrefix(lang)}Forward({Expr(b.Inputs.GetValueOrDefault("n"), lang, ctx)});");
                break;
            case "turtle_right":
                w.Line($"{TurtlePrefix(lang)}Right({Expr(b.Inputs.GetValueOrDefault("deg"), lang, ctx)});");
                break;
            case "turtle_pen":
                w.Line($"{TurtlePrefix(lang)}Pen({(b.Text("state", "down") == "down" ? "true" : "false")});");
                break;
            case "turtle_color":
                w.Line($"{TurtlePrefix(lang)}Color({Str(b.Text("color", "蓝"), lang)});");
                break;
            case "turtle_clear":
                w.Line($"{TurtlePrefix(lang)}Clear();");
                break;

            default:
                w.Line($"// 未支持的积木：{b.Type}");
                break;
        }
    }

    private static void EmitFunction(CodeWriter w, Block f, L lang, Ctx ctx)
    {
        var ret = TypeName(f.Text("ret", "void"), lang);
        var name = f.Text("name", "myFunc");
        var ps = f.Text("params", "");
        w.Line($"// 函数：{name}");
        w.Open($"{ret} {name}({ps})");
        EmitStatements(w, f.Body, lang, ctx, 2);
        w.Close();
    }

    // ────────────────────────── 表达式 ──────────────────────────

    private static string Expr(Block? b, L lang, Ctx ctx)
    {
        if (b == null) return "0";

        switch (b.Type)
        {
            case "num_lit": return N(b.Num("v"));
            case "text_lit": return Str(b.Text("v", ""), lang);

            case "var_get": return b.Text("name", "x");

            case "arith":
            {
                var op = b.Text("op", "+");
                return $"({Expr(b.Inputs.GetValueOrDefault("a"), lang, ctx)} {op} {Expr(b.Inputs.GetValueOrDefault("b"), lang, ctx)})";
            }

            case "cmp":
            {
                var op = b.Text("op", "==");
                return $"({Expr(b.Inputs.GetValueOrDefault("a"), lang, ctx)} {op} {Expr(b.Inputs.GetValueOrDefault("b"), lang, ctx)})";
            }

            case "logic":
            {
                var op = b.Text("op", "&&");
                return $"({Expr(b.Inputs.GetValueOrDefault("a"), lang, ctx)} {op} {Expr(b.Inputs.GetValueOrDefault("b"), lang, ctx)})";
            }

            case "logic_not":
                return $"(!{Expr(b.Inputs.GetValueOrDefault("a"), lang, ctx)})";

            case "math_fn":
            {
                var fn = b.Text("fn", "Floor");
                var a = Expr(b.Inputs.GetValueOrDefault("a"), lang, ctx);
                return lang switch
                {
                    L.Cs => $"Math.{fn}({a})",
                    L.Java => $"Math.{fn.Substring(0, 1).ToLower()}{fn[1..]}({a})",
                    _ => $"std::{fn.Substring(0, 1).ToLower()}{fn[1..]}({a})"
                };
            }

            case "random_int":
            {
                var a = Expr(b.Inputs.GetValueOrDefault("min"), lang, ctx);
                var c = Expr(b.Inputs.GetValueOrDefault("max"), lang, ctx);
                return lang switch
                {
                    L.Cs => $"Random.Shared.Next((int){a}, (int){c})",
                    L.Ard => $"random((int){a}, (int){c})",
                    _ => $"RandRange((int){a}, (int){c})"
                };
            }

            case "cast_int":
                return $"((int){Expr(b.Inputs.GetValueOrDefault("a"), lang, ctx)})";

            case "array_get":
                return $"{b.Text("name", "arr")}[(int){Expr(b.Inputs.GetValueOrDefault("index"), lang, ctx)}]";

            case "array_len":
            {
                var n = b.Text("name", "arr");
                return lang switch
                {
                    L.Cs => $"{n}.Length",
                    L.Java => $"{n}.length",
                    _ => $"(int)(sizeof({n}) / sizeof({n}[0]))"
                };
            }

            case "read_line":
                return lang switch
                {
                    L.Cs => "Console.ReadLine()",
                    L.Ard => "Serial.readString()",
                    _ => "ReadLine()"
                };

            default: return "0";
        }
    }

    // ────────────────────────── 语言细节 ──────────────────────────

    private static string TypeName(string t, L lang) => (t, lang) switch
    {
        ("string", L.Cpp) => "std::string",
        ("bool", L.Java) => "boolean",
        ("string", L.Java) => "String",
        ("string", L.Ard) => "String",
        _ => t
    };

    private static string ArdType(string t) => t switch
    {
        "string" => "String",
        _ => t
    };

    /// <summary>整数字面量直接输出，其余表达式包一层 (int)。</summary>
    private static string IntExpr(Block? b, L lang, Ctx ctx)
    {
        if (b != null && b.Type == "num_lit" && Math.Abs(b.Num("v") - Math.Round(b.Num("v"))) < 1e-9)
            return N(b.Num("v"));
        return $"(int){Expr(b, lang, ctx)}";
    }

    private static string N(double v)
        => Math.Abs(v - Math.Round(v)) < 1e-9 ? ((long)Math.Round(v)).ToString() : v.ToString("0.####", CultureInfo.InvariantCulture);

    private static string Str(string s, L lang)
        => "\"" + s.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";

    private static string PrintCall(string expr, L lang, bool newline) => lang switch
    {
        L.Cs => newline ? $"Console.WriteLine({expr});" : $"Console.Write({expr});",
        L.Cpp => $"std::cout << {expr}{(newline ? " << std::endl" : "")};",
        L.Java => newline ? $"System.out.println({expr});" : $"System.out.print({expr});",
        L.Ard => newline ? $"Serial.println({expr});" : $"Serial.print({expr});",
        _ => ""
    };

    private static string SleepCall(string ms, L lang) => lang switch
    {
        L.Cs => $"Thread.Sleep((int){ms});",
        L.Cpp => $"std::this_thread::sleep_for(std::chrono::milliseconds((int){ms}));",
        L.Java => $"try {{ Thread.sleep((long){ms}); }} catch (InterruptedException e) {{ }}",
        L.Ard => $"delay((int){ms});",
        _ => ""
    };

    private static string TurtlePrefix(L lang) => lang is L.Cpp or L.Ard ? "Turtle::" : "Turtle.";

    // ────────────────────────── 辅助库 ──────────────────────────

    private static void Helpers(CodeWriter w, L lang)
    {
        switch (lang)
        {
            case L.Cs: HelpCs(w); break;
            case L.Cpp: HelpCpp(w); break;
            case L.Java: HelpJava(w); break;
            case L.Ard: HelpArd(w); break;
        }
    }

    private static void HelpCs(CodeWriter w)
    {
        w.Line("// ── 舞台与辅助库（行为与效果展示区一致）──");
        w.Open("public static class Turtle");
        w.Line("public static double X, Y, Dir;");
        w.Line("public static bool PenDown = true;");
        w.Line("public static string PenColor = \"黑\";");
        w.Open("public static void Forward(double n)");
        w.Line("double rad = Dir * Math.PI / 180.0;");
        w.Line("X += Math.Sin(rad) * n;");
        w.Line("Y += Math.Cos(rad) * n;");
        w.Line("if (PenDown) Console.WriteLine($\"  forward({n:0.#}) → ({X:0.#}, {Y:0.#})\");");
        w.Close();
        w.Line("public static void Right(double deg) { Dir += deg; Console.WriteLine($\"  right({deg:0.#}) → {Dir:0.#}°\"); }");
        w.Line("public static void Pen(bool down) { PenDown = down; }");
        w.Line("public static void Color(string c) { PenColor = c; }");
        w.Line("public static void Clear() { Console.WriteLine(\"  clear()\"); }");
        w.Close();
        w.Line();
        w.Line("static void SimIO(string call) => Console.WriteLine(\"  [硬件模拟] \" + call);");
        w.Line("static int RandRange(int a, int b) => Random.Shared.Next(a, b);");
    }

    private static void HelpCpp(CodeWriter w)
    {
        w.Line("// ── 舞台与辅助库（行为与效果展示区一致）──");
        w.Open("namespace Turtle");
        w.Line("static double X = 0, Y = 0, Dir = 0;");
        w.Line("static bool PenDown = true;");
        w.Line("static std::string PenColor = \"黑\";");
        w.Open("static void Forward(double n)");
        w.Line("double rad = Dir * 3.14159265358979323846 / 180.0;");
        w.Line("X += std::sin(rad) * n;");
        w.Line("Y += std::cos(rad) * n;");
        w.Line("if (PenDown) std::cout << \"  forward(\" << n << \") -> (\" << X << \", \" << Y << \")\" << std::endl;");
        w.Close();
        w.Line("static void Right(double deg) { Dir += deg; std::cout << \"  right(\" << deg << \") -> \" << Dir << std::endl; }");
        w.Line("static void Pen(bool d) { PenDown = d; }");
        w.Line("static void Color(const std::string& c) { PenColor = c; }");
        w.Line("static void Clear() { std::cout << \"  clear()\" << std::endl; }");
        w.Close();
        w.Line();
        w.Line("static void SimIO(const std::string& call) { std::cout << \"  [硬件模拟] \" << call << std::endl; }");
        w.Line("static int RandRange(int a, int b) { return a + std::rand() % (b - a); }");
        w.Line("static std::string ReadLine() { std::string s; std::getline(std::cin, s); return s; }");
    }

    private static void HelpJava(CodeWriter w)
    {
        w.Line("// ── 舞台与辅助库（行为与效果展示区一致）──");
        w.Line("static class Turtle {");
        w.Indent();
        w.Line("static double X, Y, Dir;");
        w.Line("static boolean PenDown = true;");
        w.Line("static String PenColor = \"黑\";");
        w.Open("static void Forward(double n)");
        w.Line("double rad = Dir * Math.PI / 180.0;");
        w.Line("X += Math.sin(rad) * n;");
        w.Line("Y += Math.cos(rad) * n;");
        w.Line("if (PenDown) System.out.println(\"  forward(\" + n + \") -> (\" + X + \", \" + Y + \")\");");
        w.Close();
        w.Line("static void Right(double deg) { Dir += deg; System.out.println(\"  right(\" + deg + \") -> \" + Dir); }");
        w.Line("static void Pen(boolean d) { PenDown = d; }");
        w.Line("static void Color(String c) { PenColor = c; }");
        w.Line("static void Clear() { System.out.println(\"  clear()\"); }");
        w.Outdent();
        w.Line("}");
        w.Line();
        w.Line("static void SimIO(String call) { System.out.println(\"  [硬件模拟] \" + call); }");
        w.Line("static int RandRange(int a, int b) { return a + (int)(Math.random() * (b - a)); }");
        w.Line("static String ReadLine() { return new Scanner(System.in).nextLine(); }");
    }

    private static void HelpArd(CodeWriter w)
    {
        w.Line("// ── 舞台与辅助库（行为与效果展示区一致）──");
        w.Open("namespace Turtle");
        w.Line("double X = 0, Y = 0, Dir = 0;");
        w.Line("bool PenDown = true;");
        w.Line("String PenColor = \"黑\";");
        w.Open("void Forward(double n)");
        w.Line("double rad = Dir * PI / 180.0;");
        w.Line("X += sin(rad) * n;");
        w.Line("Y += cos(rad) * n;");
        w.Line("Serial.print(\"  forward(\"); Serial.print(n);");
        w.Line("Serial.print(\") -> (\"); Serial.print(X); Serial.print(\", \"); Serial.print(Y); Serial.println(\")\");");
        w.Close();
        w.Line("void Right(double deg) { Dir += deg; Serial.print(\"  right(\"); Serial.print(deg); Serial.println(\")\"); }");
        w.Line("void Pen(bool d) { PenDown = d; }");
        w.Line("void Color(String c) { PenColor = c; }");
        w.Line("void Clear() { Serial.println(\"  clear()\"); }");
        w.Close();
    }
}
