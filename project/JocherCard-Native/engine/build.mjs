// 用 esbuild 把 TS 引擎打成单文件 IIFE，供 C# 侧（Jint）直接 Execute
// 产物同时复制到 JocherCard/Engine/engine.js（csproj 里作为 EmbeddedResource）
import { build } from "esbuild";
import { statSync, copyFileSync } from "node:fs";

const out = "dist/engine.js";
const dest = "../JocherCard/Engine/engine.js";

await build({
    entryPoints: ["src/engine.ts"],
    bundle: true,
    format: "iife",
    globalName: "JCEngine",
    target: "es2020",
    platform: "neutral",
    outfile: out,
    minify: false,
    legalComments: "none",
    logLevel: "warning",
});

copyFileSync(out, dest);
const kb = (statSync(out).size / 1024).toFixed(1);
console.log(`✔ ${out}  ${kb} KB  → ${dest}`);
