# JocherCard · 积木代码工坊

用 Scratch 式的拖拽积木写程序，导出成 **真正能编译运行的源码**：C#、C++、Java、Arduino(.ino)。

纯原生桌面应用（C# + Avalonia），不依赖浏览器、不依赖本地服务器、不依赖 WebView。

---

## 四区界面

```
┌──────────────────────────────────────────────────────────────────────────┐
│  JocherCard 积木代码工坊      新建文件 导入示例 保存 导出源码     ◧ 文件区 │
├─────────┬──────────────────────────────┬─────────────────────────────────┤
│ 项目文件 │ 积木区                        │ 代码预览（实时生成目标语言）      │
│ (可折叠) │  调色板 │ 画布                ├─────────────────────────────────┤
│ main.cs │         │                     │ 效果展示（解释器 + 虚拟舞台）     │
│ lib.cpp │         │                     │   ▶ 运行 ⏸ ⏭ ↺                  │
│         │         │                     ├─────────────────────────────────┤
│         │         │                     │ 控制台输出                       │
└─────────┴──────────────────────────────┴─────────────────────────────────┘
```

- **文件区**：一个项目可以有多个文件，每个文件独立选择目标语言，点击 `◀ / ▶` 或顶栏「◧ 文件区」折叠。
- **积木区**：左侧是分类调色板（事件 / 运动 / 画笔 / 控制 / 变量 / 输出 / 硬件 / 运算），右侧是自研画布。
- **代码预览**：任何积木改动都会立刻重新生成当前语言的完整源码。
- **效果展示**：内置解释器直接执行积木逻辑，角色在虚拟舞台上移动、画笔留下轨迹、LED 点阵亮起，控制台同步打印。

## 积木清单

| 分类 | 积木 |
|---|---|
| 事件 | 当 ▶ 被点击 |
| 运动 | 移动 N 步、右转 N 度、移到 x,y、面向某方向 |
| 画笔 | 落笔、抬笔、设置颜色、清空轨迹 |
| 控制 | 等待 N 秒、重复 N 次、一直重复、如果…那么、如果…否则、当…时重复 |
| 变量 | 把 <变量> 设为 N、把 <变量> 增加 N |
| 输出 | 输出到控制台 |
| 硬件 | 串口打印、延时 N 毫秒、点亮 LED #i、熄灭全部 LED |
| 运算（值块） | 数字、文本、变量值、+ − × ÷、比较、随机数、不成立 |

## 导出的代码长什么样

每份导出文件都是**完整、可直接编译**的程序，并内建一组与舞台行为一致的辅助函数（`Move / Turn / GoTo / PenDown / SetLed …`），所以「导出的程序跑出来」和「效果展示区」看到的一致。

- **C#**：`dotnet run` 即可，`Console.WriteLine` 输出轨迹
- **C++**：`g++ -std=c++17 main.cpp -o main`，用 `std::cout`
- **Java**：`javac Main.java && java Main`
- **Arduino**：`setup()` 里执行积木，`loop()` 空闲，`Serial` 输出

## 目录结构

```
JocherCard/
├── JocherCard.csproj
├── Program.cs              入口
├── App.cs                  应用与全局主题
├── Theme/Palette.cs        配色与字体
├── Models/Blocks.cs        积木树 / 脚本 / 项目数据模型
├── Blocks/
│   ├── BlockDefs.cs        积木定义表（形状、字段、分类、配色）
│   └── SampleScripts.cs    示例程序
├── Rendering/
│   ├── GBlock.cs           布局后的几何结构
│   ├── BlockRenderer.cs    测量 / 布局 / 绘制 / 命中测试 / 吸附
│   └── BlockCanvas.cs      自研积木画布（拖拽、嵌套、右键菜单）
├── CodeGen/CodeGenerator.cs 四语言代码生成
├── Runtime/Interpreter.cs   积木解释器（运行 / 暂停 / 单步）
├── Widgets/
│   ├── PaletteView.cs      调色板
│   ├── StageView.cs        虚拟舞台渲染
│   └── PromptWindow.cs     输入对话框
└── Views/MainWindow.cs     四区界面与全部交互
```

## 构建与运行

需要 .NET SDK 8.0 或更高版本。

```bash
dotnet restore
dotnet run
```

在仓库根目录还有一键脚本：

- `build.bat` —— 编译 + 自检 + 打包自包含 exe（`publish\JocherCard.exe`）+ 生成 zip
- `build.bat quick` —— 只编译 + 自检
- `push.bat "提交信息"` —— 提交并推送

GitHub 云打包由仓库根的 `.github/workflows/build.yml` 负责：push 出三平台 zip，打 `v*` tag 自动发 Release。

手动发布：

```bash
# Windows
dotnet publish -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true
# Linux
dotnet publish -c Release -r linux-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true
```

## 快捷键

| 键 | 作用 |
|---|---|
| `Ctrl + S` | 保存项目 |
| `Ctrl + E` | 导出源码（选目录） |
| `F5` | 运行 |
| `Delete` | 删除选中的积木 |
| 右键积木 | 断开连接 / 复制 / 删除 |
| 滚轮 | 画布上下移动（Shift 横向） |

## 数据存放

项目自动保存在 `%AppData%\JocherCard\project.json`（Linux：`~/.config/JocherCard/project.json`），关闭窗口时自动写盘。
