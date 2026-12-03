// 无 C# 环境下的引擎自测：node test/run.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";

const code = readFileSync(new URL("../dist/engine.js", import.meta.url), "utf8");
const ctx = vm.createContext({ console, Math, Date, JSON, Number, Object, Array, Map, Set, String, Error });
vm.runInContext(code, ctx);
const JCEngine = ctx.JCEngine;

// ── 模拟 C# Host ──
const log = [];
const trail = [];
let x = 0, y = 0, dir = 0, pen = true, color = "黑";
const host = {
    turtleForward(n) {
        const rad = (dir * Math.PI) / 180;
        const nx = x + Math.sin(rad) * n;
        const ny = y + Math.cos(rad) * n;
        if (pen) trail.push({ x1: x, y1: y, x2: nx, y2: ny, color });
        x = nx; y = ny;
    },
    turtleRight(d) { dir += d; },
    turtleSetPen(down) { pen = down; },
    turtleSetColor(c) { color = c; },
    turtleClear() { trail.length = 0; },
    ledWrite(pin, v) { log.push(`led ${pin}=${v}`); },
    print(t) { log.push(t); },
    warn(t) { log.push("WARN " + t); },
    readLine() { return ""; },
};

// ── 示例积木：对应 SampleScripts.Starter() ──
const num = (id, v) => ({ id, type: "num_lit", nums: { v } });
const script = {
    stacks: [[
        { id: "b1", type: "main_entry" },
        { id: "b2", type: "var_decl", texts: { type: "int", name: "sides" }, inputs: { init: num("b2i", 0) } },
        { id: "b3", type: "turtle_pen", texts: { state: "down" } },
        {
            id: "b4", type: "for", texts: { i: "i" },
            inputs: { from: num("b4a", 0), to: num("b4b", 4) },
            body: [
                { id: "b5", type: "turtle_forward", inputs: { n: num("b5a", 80) } },
                { id: "b6", type: "turtle_right", inputs: { deg: num("b6a", 90) } },
                { id: "b7", type: "var_add", texts: { name: "sides" }, inputs: { value: num("b7a", 1) } },
            ],
        },
        { id: "b8", type: "println", inputs: { value: { id: "b8v", type: "text_lit", texts: { v: "四条边画完了" } } } },
    ]],
};

const engine = JCEngine.createEngine(host);
console.log("load:", engine.load(JSON.stringify(script)));
console.log("threads:", engine.start());

let now = 0, frames = 0;
while (true) {
    const running = engine.tick((now += 16));
    frames++;
    if (!running || frames > 500) break;
}

console.log("frames:", frames, "stats:", JSON.stringify(engine.stats()));
console.log("trail segments:", trail.length);
console.log("vertices:", trail.map(s => `(${s.x1.toFixed(0)},${s.y1.toFixed(0)})->(${s.x2.toFixed(0)},${s.y2.toFixed(0)})`).join(" "));
console.log("sides =", engine.getVar("sides"));
console.log("log:", log.join(" | "));
const ok = trail.length === 4
    && Math.abs(engine.getVar("sides") - 4) < 1e-9
    && log.includes("四条边画完了")
    && Math.abs(x) < 1e-6 && Math.abs(y) < 1e-6;
console.log(ok ? "✔ PASS" : "✘ FAIL");
process.exit(ok ? 0 : 1);
