// ─────────────────────────────────────────────────────────────
// Sequencer：移植 scratch-vm/src/engine/sequencer.js
// 核心是三件事：
//   1) 每帧给一个「工作时间预算」，用完就把控制权还给渲染
//   2) 单线程在预算内连续跑块，遇到 yield / 循环回弹才让出
//   3) 循环体跑完要「回弹」到循环块本身，下一帧再判断 —— 这就是
//      Scratch 里「循环每帧最多转一圈」的由来（warp/turbo 除外）
// ─────────────────────────────────────────────────────────────

import { execute, blockUtility } from "./execute";
import { STATUS_DONE, STATUS_RUNNING, STATUS_YIELD, STATUS_YIELD_TICK, Thread } from "./thread";

export class Sequencer {
    /** warp 模式线程最长跑多久（ms）；turbo 下循环不再受帧率限制 */
    static readonly WARP_TIME = 500;

    activeThread: Thread | null = null;

    constructor(public runtime: any) {}

    /** 一帧内最多把「所有线程」遍历几遍：防止宿主时钟不前进时死循环 */
    static readonly MAX_PASSES = 8;

    stepThreads(): Thread[] {
        const WORK_TIME = 0.75 * this.runtime.currentStepTime;
        const startMs = this.runtime.wallNow();
        const doneThreads: Thread[] = [];

        let numActiveThreads = Infinity;
        let ranFirstTick = false;
        let passes = 0;

        while (
            this.runtime.threads.length > 0 &&
            numActiveThreads > 0 &&
            passes < Sequencer.MAX_PASSES &&
            this.runtime.wallNow() - startMs < WORK_TIME &&
            (this.runtime.turboMode || !this.runtime.redrawRequested) &&
            !this.runtime.stopRequested &&
            !this.runtime.halt
        ) {
            passes++;
            numActiveThreads = 0;
            let stoppedThread = false;
            const threads = this.runtime.threads;

            for (let i = 0; i < threads.length; i++) {
                const t = (this.activeThread = threads[i]);

                if (t.stack.length === 0 || t.status === STATUS_DONE) {
                    stoppedThread = true;
                    continue;
                }
                if (t.status === STATUS_YIELD_TICK && !ranFirstTick) {
                    t.status = STATUS_RUNNING;
                }
                if (t.status === STATUS_RUNNING || t.status === STATUS_YIELD) {
                    this.stepThread(t);
                    t.warpTimer = null;
                    if (t.isKilled) i--;
                }
                if (t.status === STATUS_RUNNING) numActiveThreads++;

                if (t.stack.length === 0 || t.status === STATUS_DONE) {
                    stoppedThread = true;
                }
            }

            ranFirstTick = true;

            if (stoppedThread) {
                let next = 0;
                for (let i = 0; i < this.runtime.threads.length; i++) {
                    const t = this.runtime.threads[i];
                    if (t.stack.length !== 0 && t.status !== STATUS_DONE) {
                        this.runtime.threads[next++] = t;
                    } else {
                        doneThreads.push(t);
                    }
                }
                this.runtime.threads.length = next;
            }
        }

        this.activeThread = null;
        return doneThreads;
    }

    stepThread(thread: Thread): void {
        let currentBlockId = thread.peekStack();
        if (!currentBlockId) {
            thread.popStack();
            if (thread.stack.length === 0) {
                thread.status = STATUS_DONE;
                return;
            }
        }

        while ((currentBlockId = thread.peekStack())) {
            let isWarpMode = thread.peekStackFrame()!.warpMode;
            if (isWarpMode && !thread.warpTimer) {
                thread.warpTimer = { start: this.runtime.wallNow() };
            }
            if (thread.target === null) {
                this.retireThread(thread);
            } else {
                execute(this, thread);
            }
            thread.blockGlowInFrame = currentBlockId;

            if (thread.status === STATUS_YIELD) {
                thread.status = STATUS_RUNNING;
                // warp 模式下 yield 的块立刻重跑，直到 WARP_TIME 用完
                if (isWarpMode && this.runtime.wallNow() - (thread.warpTimer?.start ?? 0) <= Sequencer.WARP_TIME) {
                    continue;
                }
                return;
            } else if (thread.status === STATUS_YIELD_TICK) {
                return;
            }

            // 没有发生控制流跳转 → 顺序前进
            if (thread.peekStack() === currentBlockId) {
                thread.goToNextBlock();
            }

            // 找下一个可执行块（可能要连续弹栈）
            while (!thread.peekStack()) {
                thread.popStack();
                if (thread.stack.length === 0) {
                    thread.status = STATUS_DONE;
                    return;
                }
                const frame = thread.peekStackFrame()!;
                isWarpMode = frame.warpMode;

                if (frame.isLoop) {
                    // 循环体跑完：回到循环块本身，本帧到此为止
                    if (!isWarpMode || this.runtime.wallNow() - (thread.warpTimer?.start ?? 0) > Sequencer.WARP_TIME) {
                        return;
                    }
                    continue;
                }
                thread.goToNextBlock();
            }
        }
    }

    /** 进入某个分支：body(1) / else(2)；isLoop 标记上一层是循环体 */
    stepToBranch(thread: Thread, branchNum: number, isLoop: boolean): void {
        if (!branchNum) branchNum = 1;
        const currentBlockId = thread.peekStack();
        const branchId = thread.target.blocks.getBranch(currentBlockId, branchNum);
        thread.peekStackFrame()!.isLoop = isLoop;
        thread.pushStack(branchId ?? null);
    }

    /** 调用函数：把函数体压栈；参数写进新的栈帧 */
    stepToProcedure(thread: Thread, procedureCode: string, args: unknown[]): void {
        const def = thread.target.blocks.getProcedureDefinition(procedureCode);
        if (!def) {
            this.runtime.warn(`找不到函数 ${procedureCode}()`);
            return;
        }
        const isRecursive = thread.isRecursiveCall(procedureCode);

        thread.pushStack(def.bodyId);
        const frame = thread.peekStackFrame()!;
        frame.isProcedure = true;
        frame.params = {};
        for (let i = 0; i < def.paramNames.length; i++) {
            frame.params[def.paramNames[i]] = i < args.length ? args[i] : 0;
        }
        // 递归调用在普通模式下必须让出，否则会在一帧里把栈打爆
        if (isRecursive && !frame.warpMode) {
            thread.status = STATUS_YIELD;
        }
    }

    retireThread(thread: Thread): void {
        thread.stack = [];
        thread.stackFrames = [];
        thread.status = STATUS_DONE;
    }
}

export { blockUtility };
