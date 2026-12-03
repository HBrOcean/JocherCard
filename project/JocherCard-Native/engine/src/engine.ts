// ─────────────────────────────────────────────────────────────
// 引擎门面：C# 只认识这几个方法
//   createEngine(host) → { load, start, tick, stepOnce, stop, getVar, stats, activeBlockId }
// 刻意用闭包而不是 class —— 跨语言宿主（Jint）调用时不需要正确绑定 this
// ─────────────────────────────────────────────────────────────

import { compile, Compiled } from "./container";
import { RawScript } from "./ir";
import { Host, Runtime } from "./runtime";

export type { Host };

export function createEngine(host: Host) {
    const rt = new Runtime(host);

    /** 传入 C# 序列化好的积木树 JSON（camelCase） */
    const load = (json: string): boolean => {
        try {
            const raw = JSON.parse(json) as RawScript;
            const compiled: Compiled = compile(raw);
            rt.load(compiled);
            return true;
        } catch (e) {
            const msg = e && (e as Error).message ? (e as Error).message : String(e);
            rt.warn("积木编译失败：" + msg);
            return false;
        }
    };

    /** 起所有线程（相当于点绿旗） */
    const start = (): number => rt.startScripts();

    /**
     * 驱动一帧。
     * @returns true = 还在跑，false = 全部线程结束
     */
    const tick = (nowMs: number): boolean => {
        rt.halt = false;
        rt.blockBudget = rt.singleStepMode ? 1 : Number.POSITIVE_INFINITY;
        rt.singleStepMode = false;
        rt.step(nowMs);
        return rt.running;
    };

    /** 单步：只执行一个积木就停 */
    const stepOnce = (nowMs: number): boolean => {
        rt.singleStepMode = true;
        return tick(nowMs);
    };

    const stop = (): void => {
        rt.stopAll();
    };

    const getVar = (name: string): unknown => rt.getVar(name);

    const getVarNames = (): string[] => {
        const out: string[] = [];
        rt.vars.forEach((_v, k) => out.push(k));
        return out;
    };

    const stats = () => ({
        ticks: rt.ticks,
        blocks: rt.blocksExecuted,
        threads: rt.threads.length,
        vars: rt.vars.size,
        arrays: rt.arrays.size,
    });

    /** 当前正在执行的块 id（给 UI 画高亮） */
    const activeBlockId = (): string => {
        const t = rt.sequencer.activeThread;
        if (!t || !t.blockGlowInFrame) return "";
        return t.blockGlowInFrame;
    };

    return { load, start, tick, stepOnce, stop, getVar, getVarNames, stats, activeBlockId };
}

export function version(): string {
    return "1.0.0";
}
