// ─────────────────────────────────────────────────────────────
// execute：把「当前块 + 它的整棵表达式子树」压平成一条线性操作序列
// 参考 scratch-vm/src/engine/execute.js 的 BlockCached / _ops 设计
// 好处：执行期零递归、零分配，参数写进固定的 args 对象里
// ─────────────────────────────────────────────────────────────

import { BlockContainer } from "./container";
import { CBlock } from "./ir";
import { STATUS_RUNNING, STATUS_PROMISE_WAIT, Thread } from "./thread";

export type PrimitiveFn = (args: Record<string, any>, util: BlockUtility) => unknown;

export class BlockCached {
    id: string;
    opcode: string;
    /** 供原语读取的参数对象：静态字段 + 执行时写入的输入值 */
    args: Record<string, any> = {};
    /** 扁平化后的操作序列：子表达式在前，本块在最后 */
    ops: BlockCached[] = [];
    /** 本块的上层块要把它塞进哪个 key */
    parentKey: string | null = null;
    parentValues: Record<string, any> | null = null;
    hasFunction = false;

    constructor(public block: CBlock, container: BlockContainer) {
        this.id = block.id;
        this.opcode = block.opcode;

        // 静态字段直接落到 args
        for (const k of Object.keys(block.fields)) this.args[k] = block.fields[k];
        for (const k of Object.keys(block.nums)) this.args[k] = block.nums[k];

        // 递归取子表达式（深度优先 → 父块排最后）
        for (const key of Object.keys(block.inputs)) {
            const target = block.inputs[key];
            if (!target.block) continue;
            const childBlock = container.getBlock(target.block);
            if (!childBlock) continue;
            const child = getCached(container, childBlock.id);
            if (!child) continue;
            for (const op of child.ops) this.ops.push(op);
            child.parentKey = key;
            child.parentValues = this.args;
            // 纯字面量块：直接把值填好，执行期不必再跑一次
            if (childBlock.opcode === "num_lit") this.args[key] = childBlock.nums["v"] ?? 0;
            else if (childBlock.opcode === "text_lit") this.args[key] = childBlock.fields["v"] ?? "";
        }

        this.hasFunction = true;
        this.ops.push(this);
    }
}

const cache = new WeakMap<CBlock, BlockCached>();

export function getCached(container: BlockContainer, id: string | null): BlockCached | null {
    const b = container.getBlock(id);
    if (!b) return null;
    let c = cache.get(b);
    if (!c) {
        c = new BlockCached(b, container);
        cache.set(b, c);
    }
    return c;
}

/** 每帧复用的 BlockUtility（scratch 也是全局单例复用） */
export class BlockUtility {
    sequencer: any = null;
    thread: Thread | null = null;

    get target() {
        return this.thread!.target;
    }

    get runtime() {
        return this.sequencer.runtime;
    }

    /** 循环块自己的小仓库 */
    get stackFrame(): Record<string, any> {
        const f = this.thread!.peekStackFrame()!;
        if (f.executionContext === null) f.executionContext = {};
        return f.executionContext;
    }

    yield(): void {
        this.thread!.status = 2; // STATUS_YIELD
    }

    yieldTick(): void {
        this.thread!.status = 3; // STATUS_YIELD_TICK
    }

    startBranch(branchNum: number, isLoop: boolean): void {
        this.sequencer.stepToBranch(this.thread, branchNum, isLoop);
    }

    startProcedure(name: string, args: unknown[]): void {
        this.sequencer.stepToProcedure(this.thread, name, args);
    }

    stopThisScript(): void {
        this.thread!.stopThisScript();
    }

    stopAll(): void {
        this.sequencer.runtime.stopAll();
    }

    // ── 计时器：delay 用 ──
    stackTimerNeedsInit(): boolean {
        return !this.stackFrame["timer"];
    }

    startStackTimer(durationMs: number): void {
        this.stackFrame["timer"] = this.runtime.currentMSecs;
        this.stackFrame["duration"] = durationMs;
    }

    stackTimerFinished(): boolean {
        const t0 = this.stackFrame["timer"] as number;
        const d = (this.stackFrame["duration"] as number) ?? 0;
        return this.runtime.currentMSecs - t0 >= d;
    }

    now(): number {
        return this.runtime.currentMSecs;
    }
}

export const blockUtility = new BlockUtility();

export function execute(sequencer: any, thread: Thread): void {
    const runtime = sequencer.runtime;
    blockUtility.sequencer = sequencer;
    blockUtility.thread = thread;

    const currentBlockId = thread.peekStack();
    const blockCached = getCached(thread.target.blocks, currentBlockId);
    if (!blockCached) {
        // 块已不存在：直接结束线程
        sequencer.retireThread(thread);
        return;
    }

    const ops = blockCached.ops;
    const length = ops.length;
    const primitives = runtime.primitives;

    for (let i = 0; i < length; i++) {
        const op = ops[i];
        const fn = primitives[op.opcode] as PrimitiveFn | undefined;
        const last = i === length - 1;

        if (!fn) {
            // 未知积木：当作空操作
            if (last) return;
            continue;
        }

        const ret = fn(op.args, blockUtility);
        runtime.blocksExecuted++;

        if (!last) {
            // 表达式结果写入父块的参数槽
            if (op.parentValues && op.parentKey) {
                op.parentValues[op.parentKey] = ret;
            }
            if (thread.status !== STATUS_RUNNING) return;
            continue;
        }

        // 命令块 / hat：返回值只对 hat 有意义（条件型 hat）
        if (thread.status === STATUS_PROMISE_WAIT) return;
        if (ret !== undefined && thread.atStackTop()) {
            thread.pushReportedValue(ret);
        }

        // 单步预算：执行完一个命令块就可能要求本帧停下
        if (runtime.blockBudget !== undefined && Number.isFinite(runtime.blockBudget)) {
            runtime.blockBudget--;
            if (runtime.blockBudget <= 0) {
                thread.status = 3; // STATUS_YIELD_TICK
                runtime.halt = true;
                return;
            }
        }
    }
}
