// ─────────────────────────────────────────────────────────────
// 原语表：39 个 opcode 的执行语义
// 结构对齐 scratch-vm/src/blocks/scratch3_*.js 的 getPrimitives()
// ─────────────────────────────────────────────────────────────

import { toBoolean, toNumber, toString } from "./cast";
import { BlockUtility, PrimitiveFn } from "./execute";

type P = Record<string, PrimitiveFn>;

export function createPrimitives(runtime: any): P {
    const host = runtime.host;

    // ── 工具 ──
    const argsArray = (text: unknown): string[] =>
        toString(text)
            .split(",")
            .map(s => s.trim())
            .filter(s => s.length > 0);

    return {
        // ══════ 程序结构 ══════
        main_entry: () => undefined, // hat：本身不做事，线程从这里起跑

        func_def: () => undefined, // 定义块：执行到这里直接跳过（真正入口在 stepToProcedure）

        // ══════ 变量 ══════
        var_decl(args) {
            runtime.setVar(toString(args.name), args.init ?? 0);
        },

        var_set(args) {
            runtime.setVar(toString(args.name), args.value ?? 0);
        },

        var_add(args) {
            runtime.addVar(toString(args.name), toNumber(args.value));
        },

        var_get(args) {
            return runtime.getVar(toString(args.name));
        },

        // ══════ 输入输出 ══════
        println(args) {
            host.print(toString(args.value));
        },

        print(args) {
            host.print(toString(args.value));
        },

        read_line() {
            return host.readLine();
        },

        // ══════ 条件 ══════
        if(args, util) {
            if (toBoolean(args.cond)) util.startBranch(1, false);
        },

        if_else(args, util) {
            if (toBoolean(args.cond)) util.startBranch(1, false);
            else util.startBranch(2, false);
        },

        // ══════ 循环 ══════
        for(args, util) {
            const ctx = util.stackFrame;
            const varName = toString(args.i) || "i";
            if (ctx.cur === undefined) {
                ctx.cur = toNumber(args.from);
                ctx.to = toNumber(args.to);
            } else {
                ctx.cur += 1;
            }
            if (ctx.cur < ctx.to) {
                runtime.setVar(varName, ctx.cur);
                util.startBranch(1, true);
            }
        },

        while(args, util) {
            if (toBoolean(args.cond)) util.startBranch(1, true);
        },

        /** break：一路弹栈到最近的循环帧，然后跳到循环块的下一条语句 */
        break(_args, util) {
            const thread = util.thread!;
            let loopId: string | null = null;
            while (thread.stack.length > 0) {
                const frame = thread.peekStackFrame();
                const isLoop = !!(frame && frame.isLoop);
                const id = thread.peekStack();
                thread.popStack();
                if (isLoop) {
                    loopId = id;
                    break;
                }
            }
            if (loopId) {
                const next = thread.target.blocks.getNextBlock(loopId);
                thread.pushStack(next);
            }
            util.yield();
        },

        /** continue：弹到循环块本身（保留它），下一帧它会重新判断条件 */
        continue(_args, util) {
            const thread = util.thread!;
            while (thread.stack.length > 1) {
                const frame = thread.peekStackFrame();
                if (frame && frame.isLoop) break;
                thread.popStack();
            }
            util.yield();
        },

        // ══════ 运算 ══════
        arith(args) {
            const a = toNumber(args.a);
            const b = toNumber(args.b);
            switch (toString(args.op)) {
                case "+": return a + b;
                case "-": return a - b;
                case "*": return a * b;
                case "/": return Math.abs(b) < 1e-12 ? 0 : a / b;
                case "%": return Math.abs(b) < 1e-12 ? 0 : a % b;
                default: return 0;
            }
        },

        cmp(args) {
            const a = toNumber(args.a);
            const b = toNumber(args.b);
            switch (toString(args.op)) {
                case "==": return a === b ? 1 : 0;
                case "!=": return a !== b ? 1 : 0;
                case ">": return a > b ? 1 : 0;
                case "<": return a < b ? 1 : 0;
                case ">=": return a >= b ? 1 : 0;
                case "<=": return a <= b ? 1 : 0;
                default: return 0;
            }
        },

        logic(args) {
            const l = toBoolean(args.a);
            const r = toBoolean(args.b);
            const op = toString(args.op);
            return (op === "&&" ? l && r : l || r) ? 1 : 0;
        },

        logic_not(args) {
            return toBoolean(args.a) ? 0 : 1;
        },

        math_fn(args) {
            const x = toNumber(args.a);
            switch (toString(args.fn)) {
                case "Floor": return Math.floor(x);
                case "Ceiling": return Math.ceil(x);
                case "Round": return Math.round(x);
                case "Abs": return Math.abs(x);
                case "Sqrt": return x < 0 ? 0 : Math.sqrt(x);
                default: return x;
            }
        },

        random_int(args) {
            const min = Math.trunc(toNumber(args.min));
            const max = Math.trunc(toNumber(args.max));
            if (max <= min) return min;
            return min + Math.floor(Math.random() * (max - min));
        },

        cast_int(args) {
            return Math.trunc(toNumber(args.a));
        },

        // ══════ 字面量 ══════
        num_lit(args) {
            return toNumber(args.v);
        },

        text_lit(args) {
            return toString(args.v);
        },

        // ══════ 数组 ══════
        array_decl(args) {
            const size = Math.max(0, Math.trunc(toNumber(args.size)));
            const arr: unknown[] = [];
            for (let i = 0; i < size; i++) arr.push(0);
            runtime.arrays.set(toString(args.name), arr);
        },

        array_set(args) {
            const arr = runtime.getArray(toString(args.name));
            const i = Math.trunc(toNumber(args.index));
            if (arr && i >= 0 && i < arr.length) arr[i] = args.value ?? 0;
        },

        array_get(args) {
            const arr = runtime.getArray(toString(args.name));
            const i = Math.trunc(toNumber(args.index));
            if (arr && i >= 0 && i < arr.length) return arr[i];
            return 0;
        },

        array_len(args) {
            const arr = runtime.getArray(toString(args.name));
            return arr ? arr.length : 0;
        },

        // ══════ 函数 ══════
        func_call(args, util) {
            const name = toString(args.name) || "myFunc";
            // 参数写成 "2, i" 这种文本：数字直接转，变量名取当前值
            const raw = argsArray(args.args);
            const values = raw.map(tok => {
                if (/^-?\d+(\.\d+)?$/.test(tok)) return Number(tok);
                const v = runtime.getVar(tok);
                return v === undefined ? 0 : v;
            });
            util.startProcedure(name, values);
        },

        /** return：把值交给调用者，然后一路弹到函数体帧（含） */
        return(args, util) {
            const thread = util.thread!;
            const value = args.value ?? 0;
            while (thread.stack.length > 0) {
                const frame = thread.peekStackFrame();
                const isProc = !!(frame && frame.isProcedure);
                thread.popStack();
                if (isProc) break;
            }
            thread.pushReportedValue(value);
            util.yield();
        },

        // ══════ 硬件 ══════
        pin_mode(args) {
            host.print(`  pinMode(${Math.trunc(toNumber(args.pin))}, ${toString(args.mode)})`);
        },

        digital_write(args) {
            const pin = Math.trunc(toNumber(args.pin));
            const high = toString(args.val) === "HIGH";
            host.ledWrite(pin, high ? 255 : 0);
            host.print(`  digitalWrite(${pin}, ${high ? "HIGH" : "LOW"})`);
        },

        analog_write(args) {
            const pin = Math.trunc(toNumber(args.pin));
            const v = Math.max(0, Math.min(255, Math.trunc(toNumber(args.value))));
            host.ledWrite(pin, v);
            host.print(`  analogWrite(${pin}, ${v})`);
        },

        delay_ms(args, util) {
            if (util.stackTimerNeedsInit()) {
                const ms = Math.max(0, toNumber(args.ms));
                util.startStackTimer(ms);
                runtime.requestRedraw();
                util.yield();
            } else if (!util.stackTimerFinished()) {
                util.yield();
            }
        },

        // ══════ 绘图 ══════
        turtle_forward(args) {
            host.turtleForward(toNumber(args.n));
            runtime.requestRedraw();
        },

        turtle_right(args) {
            host.turtleRight(toNumber(args.deg));
            runtime.requestRedraw();
        },

        turtle_pen(args) {
            host.turtleSetPen(toString(args.state) === "down");
            runtime.requestRedraw();
        },

        turtle_color(args) {
            host.turtleSetColor(toString(args.color) || "黑");
        },

        turtle_clear() {
            host.turtleClear();
            runtime.requestRedraw();
        },
    };
}

// return 块要弹到「函数体帧」，该标记由 Sequencer.stepToProcedure 设置

export { toBoolean, toNumber, toString };
