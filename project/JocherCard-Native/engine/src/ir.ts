// ─────────────────────────────────────────────────────────────
// 积木 IR：与 C# 侧 Models/Blocks.cs 的序列化格式一一对应
// ─────────────────────────────────────────────────────────────

export interface RawBlock {
    id: string;
    type: string;
    nums?: Record<string, number>;
    texts?: Record<string, string>;
    inputs?: Record<string, RawBlock>;
    body?: RawBlock[];
    else?: RawBlock[];
    detached?: boolean;
}

export interface RawScript {
    stacks: RawBlock[][];
}

/**
 * 编译后的扁平积木：对应 scratch-vm 的 block 对象
 * next / branch1 / branch2 全是 id 指针，执行时不再碰树
 */
export interface CBlock {
    id: string;
    opcode: string;
    next: string | null;
    /** 输入槽：block 是接进来的块，shadow 是内置值（这里统一用 block） */
    inputs: Record<string, { block: string | null; shadow: string | null }>;
    /** 静态字段（texts 合并进来，含 op / name / mode 之类） */
    fields: Record<string, string>;
    nums: Record<string, number>;
    /** C 型块的第一段分支（body） */
    branch1: string | null;
    /** 第二段分支（else） */
    branch2: string | null;
}

export type BlockMap = Record<string, CBlock>;

/** 只返回值的块（不占语句位） */
export const EXPR_OPCODES = new Set<string>([
    "num_lit",
    "text_lit",
    "var_get",
    "arith",
    "cmp",
    "logic",
    "logic_not",
    "math_fn",
    "random_int",
    "cast_int",
    "array_get",
    "array_len",
    "read_line",
]);

/** hat 块：一线程的入口。其 restartExistingThreads / edgeActivated 见 hattable.ts */
export const HAT_OPCODES = new Set<string>(["main_entry"]);
