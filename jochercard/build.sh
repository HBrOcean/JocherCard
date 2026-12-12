#!/usr/bin/env bash
# JocherCard 构建脚本（Linux/macOS）—— 等价 build.ps1 的前端 + javac + jar 流程。
# 用法: ./build.sh           构建前端与 jar
# 说明: 不包含 Windows 专属的 jpackage exe 打包（快速模式）。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TOOLS="$(dirname "$ROOT")/.tools"
FRONTEND="$ROOT/frontend"

# ---------- [1/3] 定位 JDK ----------
if [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/javac" ]; then
    JDK_HOME="$JAVA_HOME"
else
    JDK_HOME=""
    for d in "$TOOLS"/jdk-* "$ROOT/.tools"/jdk-*; do
        if [ -x "$d/bin/javac" ]; then
            JDK_HOME="$d"
            break
        fi
    done
    if [ -z "$JDK_HOME" ] && command -v javac >/dev/null 2>&1; then
        JDK_HOME="$(dirname "$(dirname "$(command -v javac)")")"
    fi
fi
if [ -z "$JDK_HOME" ]; then
    echo "[错误] 未找到 JDK 21+。请设置 JAVA_HOME，或把 JDK 放到 $TOOLS/jdk-*。" >&2
    exit 1
fi

ESBUILD="$FRONTEND/node_modules/esbuild/bin/esbuild"
if [ ! -f "$ESBUILD" ]; then
    echo "[错误] 未找到 esbuild: $ESBUILD" >&2
    echo "       请先在 $FRONTEND 下执行 npm ci（或 npm install）。" >&2
    exit 1
fi

# ---------- [2/3] 前端 ----------
echo "==> [1/3] 构建前端 (esbuild) ..."
(
    cd "$FRONTEND"
    node "$ESBUILD" src/main.js --bundle --sourcemap --outfile=dist/app.js --log-level=info
)
cp "$FRONTEND/src/index.html" "$FRONTEND/dist/index.html"
cp "$FRONTEND/src/style.css" "$FRONTEND/dist/style.css"

# ---------- [2/3] Java ----------
echo "==> [2/3] 编译 Java 后端 ..."
CLASSES="$ROOT/target/classes"
rm -rf "$CLASSES"
mkdir -p "$CLASSES"
find "$ROOT/src/main/java" -name '*.java' -print0 \
    | xargs -0 "$JDK_HOME/bin/javac" --release 21 -encoding UTF-8 -d "$CLASSES"

# ---------- [3/3] jar ----------
echo "==> [3/3] 打包 jar ..."
WEB="$CLASSES/web"
rm -rf "$WEB"
mkdir -p "$WEB"
cp -R "$FRONTEND/dist/." "$WEB/"

MANIFEST="$ROOT/target/MANIFEST.MF"
printf 'Manifest-Version: 1.0\nMain-Class: com.jochercard.Main\n\n' > "$MANIFEST"
JAR="$ROOT/target/jochercard.jar"
rm -f "$JAR"
"$JDK_HOME/bin/jar" cfm "$JAR" "$MANIFEST" -C "$CLASSES" .

echo ""
echo "jar 已生成: $JAR"
echo "运行: \"$JDK_HOME/bin/java\" -jar \"$JAR\" --port 18321"
