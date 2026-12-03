// ─────────────────────────────────────────────────────────────
// Runtime：引擎状态总控（对应 scratch-vm 的 engine/runtime.js，裁到最小）
// 与 C# 的边界只有 Host 这一组回调
// ─────────────────────────────────────────────────────────────

import { BlockContainer, Compiled } from "./container";
import { PrimitiveFn } from "./execute";
import { createPrimitives } from "./primitives";
import { Sequencer } from "./sequencer";
import { SeqTarget, Thread } from "./thread";

/** C# 侧实现的宿主接口：所有「看得见」的副作用都从这里出去 */
export interface Host {
    turtleForward(n: number): void;
    turtleRight(deg: number): void;
    turtleSetPen(down: boolean): void;
    turtleSetColor(color: string): void;
    turtleClear(): void;
    ledWrite(pin: number, value: number): void;
    print(text: string): void;
    warn(text: string): void;
    readLine(): string;
}

export class Runtime {
    container: BlockContainer | null = null;
    target: SeqTarget | null = null;
    threads: Thread[] = [];
    sequencer: Sequencer;
    primitives: Record<string, PrimitiveFn> = {};

    vars = new Map<string, unknown>();
    arrays = new Map<string, unknown[]>();

    redrawRequested = false;
    turboMode = false;
    stopRequested = false;

    /** 单步支持：本帧还允许执行几个积木；halt=true 表示本帧到此为止 */
    blockBudget = Number.POSITIVE_INFINITY;
    singleStepMode = false;
    halt = false;

    currentStepTime = 1000 / 60;
    currentMSecs = 0;

    /** 诊断计数 */
    blocksExecuted = 0;
    ticks = 0;

    constructor(public host: Host) {
        this.sequencer = new Sequencer(this);
        this.primitives = createPrimitives(this);
    }

    load(compiled: Compiled): void {
        this.stopAll();
        this.container = new BlockContainer(compiled);
        this.target = { blocks: this.container, name: "main" };
        this.vars.clear();
        this.arrays.clear();
        this.blocksExecuted = 0;
        this.ticks = 0;
    }

    // ── 变量 ──
    getVar(name: string): unknown {
        return this.vars.has(name) ? this.vars.get(name) : 0;
    }

    setVar(name: string, value: unknown): void {
        this.vars.set(name, value);
    }

    addVar(name: string, delta: number): void {
        const cur = Number(this.getVar(name));
        this.vars.set(name, (Number.isFinite(cur) ? cur : 0) + delta);
    }

    getArray(name: string): unknown[] | undefined {
        return this.arrays.get(name);
    }

    /** 帧内真实时钟：用来算 stepThreads 的时间预算（不能用外部传入的 currentMSecs） */
    wallNow(): number {
        return Date.now();
    }

    requestRedraw(): void {
        this.redrawRequested = true;
    }

    warn(msg: string): void {
        this.host.warn(msg);
    }

    // ── 线程控制 ──
    pushThread(topBlockId: string): Thread {
        const t = new Thread(topBlockId, this.target!);
        t.pushStack(topBlockId);
        this.threads.push(t);
        return t;
    }

    stopAll(): void {
        this.threads.length = 0;
        this.stopRequested = true;
    }

    /** 从每个顶层 main_entry 起一条线程（对应 startHats('event_whenflagclicked')） */
    startScripts(): number {
        this.threads.length = 0;
        this.stopRequested = false;
        if (!this.container) return 0;
        const heads = this.container.scriptsByOpcode("main_entry");
        for (const id of heads) this.pushThread(id);
        // 没有 main_entry 时，退化为每条链都跑（老项目兼容）
        if (heads.length === 0) {
            for (const id of this.container.compiled.scripts) this.pushThread(id);
        }
        return this.threads.length;
    }

    /** 一帧：scratch 的 Runtime._step 的等价物 */
    step(nowMs: number): void {
        this.currentMSecs = nowMs;
        this.redrawRequested = false;
        this.ticks++;
        this.sequencer.stepThreads();
        this.halt = false;
        this.blockBudget = Number.POSITIVE_INFINITY;
    }

    get running(): boolean {
        if (this.stopRequested) return false;
        return this.threads.some(t => t.stack.length > 0);
    }
}
