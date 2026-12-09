# Changelog

本项目所有值得注意的变更都记录在此文件中。

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [0.1.0] - 2026-12-09

### Added

- 建立 BlockForge 基线：Blockly 可视化积木编辑器 + Java 21 后端（4 个类），支持将积木工程生成为 C++ 多文件源码（`.h` / `.cpp` / `main.cpp`）。
- 新增工程化物料：`.editorconfig`、`LICENSE`、GitHub Actions CI，以及 Linux/macOS 构建脚本 `build.sh`。
- 多语言导出：新增 Java、Python、JavaScript、C# 生成器（保留 C++），编辑器内可切换目标语言并导出到 `export/<语言>/`。
- 自动保存：编辑后 3 秒防抖写入浏览器本地存储，重新打开文件时检测差异并询问恢复。
- 大文件保护：读取上限 2 MB、二进制文件拒绝、写入上限 8 MB、代码预览超 20 万字符自动截断。

### Fixed

- 修复 `readFile` 误解析文件内容导致工程文件无法打开的问题。
- 补全 C++ 关键字避让（如 `int` → `int_`）与字符串转义（`\t`、`\r` 等）。
- 增强 Json 解析健壮性，畸形输入不再导致后端异常。
- `ir.js` 对畸形 JSON（`null`、非数组 `files`、异常 `workspaceJson`）容错，降级为空工程而不抛异常。
- 文件错误提示细化：404 文件不存在 / 413 超出大小上限 / 415 二进制文件，不再只显示 `HTTP 500`。
- 修复代码预览高亮会破坏字符串标签、把 `class="s"` 当作代码显示的问题。
