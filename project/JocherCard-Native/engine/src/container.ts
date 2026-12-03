// ─────────────────────────────────────────────────────────────
// 积木容器：把 C# 传过来的树编译成 scratch-vm 那种「扁平 id 指针表」
// 编译后执行期完全不碰树，只走 id 查找 —— 这是原版性能的关键
// ─────────────────────────────────────────────────────────────

import { CBlock, BlockMap, RawBlock, RawScript } from "./ir";

export interface ProcedureDef {
    name: string;
    /** 参数名（已去掉类型前缀） */
    paramNames: string[];
    /** 参数默认值（类型只有 int/double/string/bool，统一按字符串存，执行时再转） */
    paramDefaults: string[];
    /** 函数体第一条语句的 id */
    bodyId: string | null;
    /** 定义块自身的 id */
    blockId: string;
}

export interface Compiled {
    blocks: BlockMap;
    procedures: Record<string, ProcedureDef>;
    /** 每个顶层脚本的头块（hat）id */
    scripts: string[];
}

function newBlock(b: RawBlock): CBlock {
    return {
        id: b.id,
        opcode: b.type,
        next: null,
        inputs: {},
        fields: { ...(b.texts ?? {}) },
        nums: { ...(b.nums ?? {}) },
        branch1: null,
        branch2: null,
    };
}

/**
 * 编译一条语句链，返回链头 id。
 * 编译器自己递归（而不是执行期递归）：执行期只需要 next/branch 指针。
 */
function compileChain(list: RawBlock[] | undefined, blocks: BlockMap): string | null {
    if (!list || list.length === 0) return null;
    const ids: string[] = [];
    for (const raw of list) {
        compileBlock(raw, blocks);
        ids.push(raw.id);
    }
    for (let i = 0; i < ids.length - 1; i++) {
        blocks[ids[i]].next = ids[i + 1];
    }
    return ids[0];
}

function compileBlock(raw: RawBlock, blocks: BlockMap): void {
    if (blocks[raw.id]) return; // 同一块被多个父引用时只编一次
    const cb = newBlock(raw);
    blocks[raw.id] = cb;

    for (const key of Object.keys(raw.inputs ?? {})) {
        const child = raw.inputs![key];
        if (!child) continue;
        compileBlock(child, blocks);
        cb.inputs[key] = { block: child.id, shadow: null };
    }

    cb.branch1 = compileChain(raw.body, blocks);
    cb.branch2 = compileChain(raw.else, blocks);
}

/** 解析 "int a, double b" → ["a","b"] */
export function parseParams(text: string): { names: string[]; defaults: string[] } {
    const names: string[] = [];
    const defaults: string[] = [];
    for (const part of text.split(",")) {
        const p = part.trim();
        if (!p) continue;
        const bits = p.split(/\s+/).filter(Boolean);
        const name = bits.length > 1 ? bits[bits.length - 1] : bits[0];
        if (!name) continue;
        names.push(name);
        defaults.push("0");
    }
    return { names, defaults };
}

export function compile(script: RawScript): Compiled {
    const blocks: BlockMap = {};
    const procedures: Record<string, ProcedureDef> = {};
    const scripts: string[] = [];

    for (const stack of script.stacks ?? []) {
        if (!stack || stack.length === 0) continue;
        const head = stack[0];
        if (head.detached) continue; // 浮动块不参与执行
        compileChain(stack, blocks);
        scripts.push(head.id);
    }

    // 收集函数定义（含嵌套在分支里的）
    for (const id of Object.keys(blocks)) {
        const b = blocks[id];
        if (b.opcode !== "func_def") continue;
        const name = b.fields["name"] ?? "myFunc";
        const { names, defaults } = parseParams(b.fields["params"] ?? "");
        procedures[name] = {
            name,
            paramNames: names,
            paramDefaults: defaults,
            bodyId: b.branch1,
            blockId: id,
        };
    }

    return { blocks, procedures, scripts };
}

// ─────────────────────────────────────────────────────────────
// 查询接口：与 scratch-vm 的 Blocks 类同构
// ─────────────────────────────────────────────────────────────

export class BlockContainer {
    constructor(public readonly compiled: Compiled) {}

    get blocks(): BlockMap {
        return this.compiled.blocks;
    }

    getBlock(id: string | null): CBlock | null {
        if (!id) return null;
        return this.compiled.blocks[id] ?? null;
    }

    getNextBlock(id: string | null): string | null {
        const b = this.getBlock(id);
        return b ? b.next : null;
    }

    /** branchNum 1 = body（SUBSTACK），2 = else（SUBSTACK2） */
    getBranch(id: string | null, branchNum: number): string | null {
        const b = this.getBlock(id);
        if (!b) return null;
        return branchNum > 1 ? b.branch2 : b.branch1;
    }

    getProcedureDefinition(name: string): ProcedureDef | null {
        return this.compiled.procedures[name] ?? null;
    }

    /** 该 opcode 的顶层脚本头（用于 startHats） */
    scriptsByOpcode(opcode: string): string[] {
        return this.compiled.scripts.filter(id => this.blocks[id]?.opcode === opcode);
    }
}
