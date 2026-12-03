// ─────────────────────────────────────────────────────────────
// Thread / StackFrame：几乎 1:1 移植 scratch-vm/src/engine/thread.js
// 差别只在于 target 换成了「积木容器 + 名字」，因为 JocherCard 没有角色概念
// ─────────────────────────────────────────────────────────────

import { BlockContainer } from "./container";

export const STATUS_RUNNING = 0;
export const STATUS_PROMISE_WAIT = 1;
export const STATUS_YIELD = 2;
export const STATUS_YIELD_TICK = 3;
export const STATUS_DONE = 4;

/** 对象池：scratch 用 free list 复用 stackFrame，避免每层循环都 new */
const freeList: StackFrame[] = [];

export interface SeqTarget {
    blocks: BlockContainer;
    name: string;
}

export class StackFrame {
    isLoop = false;
    /** 这一层是函数体（return 要弹到它） */
    isProcedure = false;
    warpMode = false;
    justReported: unknown = null;
    reporting: string | null = null;
    reported: unknown = null;
    waitingReporter: string | null = null;
    params: Record<string, unknown> | null = null;
    /** 循环块自己用的小仓库（loopCounter / index / timer / duration …） */
    executionContext: Record<string, any> | null = null;

    reset(): this {
        this.isLoop = false;
        this.isProcedure = false;
        this.warpMode = false;
        this.justReported = null;
        this.reported = null;
        this.waitingReporter = null;
        this.params = null;
        this.executionContext = null;
        return this;
    }

    reuse(warpMode: boolean = this.warpMode): this {
        this.reset();
        this.warpMode = !!warpMode;
        return this;
    }

    static create(warpMode: boolean): StackFrame {
        const f = freeList.pop();
        if (f) {
            f.warpMode = !!warpMode;
            return f;
        }
        return new StackFrame().reuse(warpMode);
    }

    static release(f: StackFrame | undefined): void {
        if (!f) return;
        if (freeList.length < 256) freeList.push(f.reset());
    }
}

export class Thread {
    topBlock: string;
    stack: (string | null)[] = [];
    stackFrames: StackFrame[] = [];
    status: number = STATUS_RUNNING;
    isKilled = false;
    target: SeqTarget;
    stackClick = false;
    /** 本帧需要高亮的块（UI 用来画「正在执行」的光晕） */
    blockGlowInFrame: string | null = null;
    warpTimer: { start: number } | null = null;

    constructor(firstBlock: string, target: SeqTarget) {
        this.topBlock = firstBlock;
        this.target = target;
    }

    pushStack(blockId: string | null): void {
        this.stack.push(blockId);
        if (this.stack.length > this.stackFrames.length) {
            const parent = this.stackFrames[this.stackFrames.length - 1];
            this.stackFrames.push(StackFrame.create(parent ? parent.warpMode : false));
        }
    }

    /** 不弹栈直接换当前块（保持 warpMode 与 executionContext 之外的状态简洁） */
    reuseStackForNextBlock(blockId: string | null): void {
        this.stack[this.stack.length - 1] = blockId;
        const f = this.stackFrames[this.stackFrames.length - 1];
        if (f) f.reuse();
    }

    popStack(): string | null {
        StackFrame.release(this.stackFrames.pop());
        const v = this.stack.pop();
        return v === undefined ? null : v;
    }

    peekStack(): string | null {
        return this.stack.length > 0 ? this.stack[this.stack.length - 1] : null;
    }

    peekStackFrame(): StackFrame | null {
        return this.stackFrames.length > 0 ? this.stackFrames[this.stackFrames.length - 1] : null;
    }

    peekParentStackFrame(): StackFrame | null {
        return this.stackFrames.length > 1 ? this.stackFrames[this.stackFrames.length - 2] : null;
    }

    pushReportedValue(value: unknown): void {
        this.stackFrames[this.stackFrames.length - 1].justReported =
            value === undefined ? null : value;
    }

    initParams(): void {
        const f = this.peekStackFrame();
        if (f && f.params === null) f.params = {};
    }

    pushParam(name: string, value: unknown): void {
        const f = this.peekStackFrame();
        if (f) {
            if (!f.params) f.params = {};
            f.params[name] = value;
        }
    }

    /** 沿栈往下找最近的同名参数（支持嵌套函数里的同名形参） */
    getParam(name: string): unknown {
        for (let i = this.stackFrames.length - 1; i >= 0; i--) {
            const frame = this.stackFrames[i];
            if (!frame.params) continue;
            if (Object.prototype.hasOwnProperty.call(frame.params, name)) {
                return frame.params[name];
            }
            return null;
        }
        return null;
    }

    atStackTop(): boolean {
        return this.peekStack() === this.topBlock;
    }

    goToNextBlock(): void {
        const next = this.target.blocks.getNextBlock(this.peekStack());
        this.reuseStackForNextBlock(next);
    }

    /** stop this script：弹到最近的过程调用为止（调用者继续） */
    stopThisScript(): void {
        let blockID = this.peekStack();
        while (blockID !== null) {
            const block = this.target.blocks.getBlock(blockID);
            if (block && block.opcode === "func_call") break;
            this.popStack();
            blockID = this.peekStack();
        }
        if (this.stack.length === 0) {
            this.status = STATUS_DONE;
        }
    }

    isRecursiveCall(procedureCode: string): boolean {
        let callCount = 5;
        const sp = this.stack.length - 1;
        for (let i = sp - 1; i >= 0; i--) {
            const block = this.target.blocks.getBlock(this.stack[i]);
            if (block && block.opcode === "func_call" && block.fields["name"] === procedureCode) {
                return true;
            }
            if (--callCount < 0) return false;
        }
        return false;
    }
}
