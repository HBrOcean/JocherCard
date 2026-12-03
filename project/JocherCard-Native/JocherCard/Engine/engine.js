"use strict";
var JCEngine = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/engine.ts
  var engine_exports = {};
  __export(engine_exports, {
    createEngine: () => createEngine,
    version: () => version
  });

  // src/container.ts
  function newBlock(b) {
    return {
      id: b.id,
      opcode: b.type,
      next: null,
      inputs: {},
      fields: { ...b.texts ?? {} },
      nums: { ...b.nums ?? {} },
      branch1: null,
      branch2: null
    };
  }
  function compileChain(list, blocks) {
    if (!list || list.length === 0) return null;
    const ids = [];
    for (const raw of list) {
      compileBlock(raw, blocks);
      ids.push(raw.id);
    }
    for (let i = 0; i < ids.length - 1; i++) {
      blocks[ids[i]].next = ids[i + 1];
    }
    return ids[0];
  }
  function compileBlock(raw, blocks) {
    if (blocks[raw.id]) return;
    const cb = newBlock(raw);
    blocks[raw.id] = cb;
    for (const key of Object.keys(raw.inputs ?? {})) {
      const child = raw.inputs[key];
      if (!child) continue;
      compileBlock(child, blocks);
      cb.inputs[key] = { block: child.id, shadow: null };
    }
    cb.branch1 = compileChain(raw.body, blocks);
    cb.branch2 = compileChain(raw.else, blocks);
  }
  function parseParams(text) {
    const names = [];
    const defaults = [];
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
  function compile(script) {
    const blocks = {};
    const procedures = {};
    const scripts = [];
    for (const stack of script.stacks ?? []) {
      if (!stack || stack.length === 0) continue;
      const head = stack[0];
      if (head.detached) continue;
      compileChain(stack, blocks);
      scripts.push(head.id);
    }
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
        blockId: id
      };
    }
    return { blocks, procedures, scripts };
  }
  var BlockContainer = class {
    constructor(compiled) {
      this.compiled = compiled;
    }
    get blocks() {
      return this.compiled.blocks;
    }
    getBlock(id) {
      if (!id) return null;
      return this.compiled.blocks[id] ?? null;
    }
    getNextBlock(id) {
      const b = this.getBlock(id);
      return b ? b.next : null;
    }
    /** branchNum 1 = body（SUBSTACK），2 = else（SUBSTACK2） */
    getBranch(id, branchNum) {
      const b = this.getBlock(id);
      if (!b) return null;
      return branchNum > 1 ? b.branch2 : b.branch1;
    }
    getProcedureDefinition(name) {
      return this.compiled.procedures[name] ?? null;
    }
    /** 该 opcode 的顶层脚本头（用于 startHats） */
    scriptsByOpcode(opcode) {
      return this.compiled.scripts.filter((id) => this.blocks[id]?.opcode === opcode);
    }
  };

  // src/cast.ts
  function toNumber(v) {
    if (typeof v === "number") return v;
    if (typeof v === "boolean") return v ? 1 : 0;
    if (typeof v === "string") {
      const t = v.trim();
      if (t === "") return 0;
      const n = Number(t);
      return Number.isNaN(n) ? 0 : n;
    }
    return 0;
  }
  function toString(v) {
    if (typeof v === "string") return v;
    if (typeof v === "number") return formatNumber(v);
    if (typeof v === "boolean") return v ? "true" : "false";
    if (v === null || v === void 0) return "";
    return String(v);
  }
  function formatNumber(d) {
    if (!Number.isFinite(d)) return d > 0 ? "\u221E" : d < 0 ? "-\u221E" : "NaN";
    if (Number.isInteger(d)) return String(d);
    const rounded = Math.round(d * 1e4) / 1e4;
    return String(rounded);
  }
  function toBoolean(v) {
    if (typeof v === "boolean") return v;
    if (typeof v === "number") return Math.abs(v) > 1e-9;
    if (typeof v === "string") return v.length > 0;
    return false;
  }

  // src/primitives.ts
  function createPrimitives(runtime) {
    const host = runtime.host;
    const argsArray = (text) => toString(text).split(",").map((s) => s.trim()).filter((s) => s.length > 0);
    return {
      // ══════ 程序结构 ══════
      main_entry: () => void 0,
      // hat：本身不做事，线程从这里起跑
      func_def: () => void 0,
      // 定义块：执行到这里直接跳过（真正入口在 stepToProcedure）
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
        if (ctx.cur === void 0) {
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
        const thread = util.thread;
        let loopId = null;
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
        const thread = util.thread;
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
          case "+":
            return a + b;
          case "-":
            return a - b;
          case "*":
            return a * b;
          case "/":
            return Math.abs(b) < 1e-12 ? 0 : a / b;
          case "%":
            return Math.abs(b) < 1e-12 ? 0 : a % b;
          default:
            return 0;
        }
      },
      cmp(args) {
        const a = toNumber(args.a);
        const b = toNumber(args.b);
        switch (toString(args.op)) {
          case "==":
            return a === b ? 1 : 0;
          case "!=":
            return a !== b ? 1 : 0;
          case ">":
            return a > b ? 1 : 0;
          case "<":
            return a < b ? 1 : 0;
          case ">=":
            return a >= b ? 1 : 0;
          case "<=":
            return a <= b ? 1 : 0;
          default:
            return 0;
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
          case "Floor":
            return Math.floor(x);
          case "Ceiling":
            return Math.ceil(x);
          case "Round":
            return Math.round(x);
          case "Abs":
            return Math.abs(x);
          case "Sqrt":
            return x < 0 ? 0 : Math.sqrt(x);
          default:
            return x;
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
        const arr = [];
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
        const raw = argsArray(args.args);
        const values = raw.map((tok) => {
          if (/^-?\d+(\.\d+)?$/.test(tok)) return Number(tok);
          const v = runtime.getVar(tok);
          return v === void 0 ? 0 : v;
        });
        util.startProcedure(name, values);
      },
      /** return：把值交给调用者，然后一路弹到函数体帧（含） */
      return(args, util) {
        const thread = util.thread;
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
        host.turtleSetColor(toString(args.color) || "\u9ED1");
      },
      turtle_clear() {
        host.turtleClear();
        runtime.requestRedraw();
      }
    };
  }

  // src/thread.ts
  var STATUS_RUNNING = 0;
  var STATUS_PROMISE_WAIT = 1;
  var STATUS_YIELD = 2;
  var STATUS_YIELD_TICK = 3;
  var STATUS_DONE = 4;
  var freeList = [];
  var StackFrame = class _StackFrame {
    constructor() {
      this.isLoop = false;
      /** 这一层是函数体（return 要弹到它） */
      this.isProcedure = false;
      this.warpMode = false;
      this.justReported = null;
      this.reporting = null;
      this.reported = null;
      this.waitingReporter = null;
      this.params = null;
      /** 循环块自己用的小仓库（loopCounter / index / timer / duration …） */
      this.executionContext = null;
    }
    reset() {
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
    reuse(warpMode = this.warpMode) {
      this.reset();
      this.warpMode = !!warpMode;
      return this;
    }
    static create(warpMode) {
      const f = freeList.pop();
      if (f) {
        f.warpMode = !!warpMode;
        return f;
      }
      return new _StackFrame().reuse(warpMode);
    }
    static release(f) {
      if (!f) return;
      if (freeList.length < 256) freeList.push(f.reset());
    }
  };
  var Thread = class {
    constructor(firstBlock, target) {
      this.stack = [];
      this.stackFrames = [];
      this.status = STATUS_RUNNING;
      this.isKilled = false;
      this.stackClick = false;
      /** 本帧需要高亮的块（UI 用来画「正在执行」的光晕） */
      this.blockGlowInFrame = null;
      this.warpTimer = null;
      this.topBlock = firstBlock;
      this.target = target;
    }
    pushStack(blockId) {
      this.stack.push(blockId);
      if (this.stack.length > this.stackFrames.length) {
        const parent = this.stackFrames[this.stackFrames.length - 1];
        this.stackFrames.push(StackFrame.create(parent ? parent.warpMode : false));
      }
    }
    /** 不弹栈直接换当前块（保持 warpMode 与 executionContext 之外的状态简洁） */
    reuseStackForNextBlock(blockId) {
      this.stack[this.stack.length - 1] = blockId;
      const f = this.stackFrames[this.stackFrames.length - 1];
      if (f) f.reuse();
    }
    popStack() {
      StackFrame.release(this.stackFrames.pop());
      const v = this.stack.pop();
      return v === void 0 ? null : v;
    }
    peekStack() {
      return this.stack.length > 0 ? this.stack[this.stack.length - 1] : null;
    }
    peekStackFrame() {
      return this.stackFrames.length > 0 ? this.stackFrames[this.stackFrames.length - 1] : null;
    }
    peekParentStackFrame() {
      return this.stackFrames.length > 1 ? this.stackFrames[this.stackFrames.length - 2] : null;
    }
    pushReportedValue(value) {
      this.stackFrames[this.stackFrames.length - 1].justReported = value === void 0 ? null : value;
    }
    initParams() {
      const f = this.peekStackFrame();
      if (f && f.params === null) f.params = {};
    }
    pushParam(name, value) {
      const f = this.peekStackFrame();
      if (f) {
        if (!f.params) f.params = {};
        f.params[name] = value;
      }
    }
    /** 沿栈往下找最近的同名参数（支持嵌套函数里的同名形参） */
    getParam(name) {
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
    atStackTop() {
      return this.peekStack() === this.topBlock;
    }
    goToNextBlock() {
      const next = this.target.blocks.getNextBlock(this.peekStack());
      this.reuseStackForNextBlock(next);
    }
    /** stop this script：弹到最近的过程调用为止（调用者继续） */
    stopThisScript() {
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
    isRecursiveCall(procedureCode) {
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
  };

  // src/execute.ts
  var BlockCached = class {
    constructor(block, container) {
      this.block = block;
      /** 供原语读取的参数对象：静态字段 + 执行时写入的输入值 */
      this.args = {};
      /** 扁平化后的操作序列：子表达式在前，本块在最后 */
      this.ops = [];
      /** 本块的上层块要把它塞进哪个 key */
      this.parentKey = null;
      this.parentValues = null;
      this.hasFunction = false;
      this.id = block.id;
      this.opcode = block.opcode;
      for (const k of Object.keys(block.fields)) this.args[k] = block.fields[k];
      for (const k of Object.keys(block.nums)) this.args[k] = block.nums[k];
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
        if (childBlock.opcode === "num_lit") this.args[key] = childBlock.nums["v"] ?? 0;
        else if (childBlock.opcode === "text_lit") this.args[key] = childBlock.fields["v"] ?? "";
      }
      this.hasFunction = true;
      this.ops.push(this);
    }
  };
  var cache = /* @__PURE__ */ new WeakMap();
  function getCached(container, id) {
    const b = container.getBlock(id);
    if (!b) return null;
    let c = cache.get(b);
    if (!c) {
      c = new BlockCached(b, container);
      cache.set(b, c);
    }
    return c;
  }
  var BlockUtility = class {
    constructor() {
      this.sequencer = null;
      this.thread = null;
    }
    get target() {
      return this.thread.target;
    }
    get runtime() {
      return this.sequencer.runtime;
    }
    /** 循环块自己的小仓库 */
    get stackFrame() {
      const f = this.thread.peekStackFrame();
      if (f.executionContext === null) f.executionContext = {};
      return f.executionContext;
    }
    yield() {
      this.thread.status = 2;
    }
    yieldTick() {
      this.thread.status = 3;
    }
    startBranch(branchNum, isLoop) {
      this.sequencer.stepToBranch(this.thread, branchNum, isLoop);
    }
    startProcedure(name, args) {
      this.sequencer.stepToProcedure(this.thread, name, args);
    }
    stopThisScript() {
      this.thread.stopThisScript();
    }
    stopAll() {
      this.sequencer.runtime.stopAll();
    }
    // ── 计时器：delay 用 ──
    stackTimerNeedsInit() {
      return !this.stackFrame["timer"];
    }
    startStackTimer(durationMs) {
      this.stackFrame["timer"] = this.runtime.currentMSecs;
      this.stackFrame["duration"] = durationMs;
    }
    stackTimerFinished() {
      const t0 = this.stackFrame["timer"];
      const d = this.stackFrame["duration"] ?? 0;
      return this.runtime.currentMSecs - t0 >= d;
    }
    now() {
      return this.runtime.currentMSecs;
    }
  };
  var blockUtility = new BlockUtility();
  function execute(sequencer, thread) {
    const runtime = sequencer.runtime;
    blockUtility.sequencer = sequencer;
    blockUtility.thread = thread;
    const currentBlockId = thread.peekStack();
    const blockCached = getCached(thread.target.blocks, currentBlockId);
    if (!blockCached) {
      sequencer.retireThread(thread);
      return;
    }
    const ops = blockCached.ops;
    const length = ops.length;
    const primitives = runtime.primitives;
    for (let i = 0; i < length; i++) {
      const op = ops[i];
      const fn = primitives[op.opcode];
      const last = i === length - 1;
      if (!fn) {
        if (last) return;
        continue;
      }
      const ret = fn(op.args, blockUtility);
      runtime.blocksExecuted++;
      if (!last) {
        if (op.parentValues && op.parentKey) {
          op.parentValues[op.parentKey] = ret;
        }
        if (thread.status !== STATUS_RUNNING) return;
        continue;
      }
      if (thread.status === STATUS_PROMISE_WAIT) return;
      if (ret !== void 0 && thread.atStackTop()) {
        thread.pushReportedValue(ret);
      }
      if (runtime.blockBudget !== void 0 && Number.isFinite(runtime.blockBudget)) {
        runtime.blockBudget--;
        if (runtime.blockBudget <= 0) {
          thread.status = 3;
          runtime.halt = true;
          return;
        }
      }
    }
  }

  // src/sequencer.ts
  var _Sequencer = class _Sequencer {
    constructor(runtime) {
      this.runtime = runtime;
      this.activeThread = null;
    }
    stepThreads() {
      const WORK_TIME = 0.75 * this.runtime.currentStepTime;
      const startMs = this.runtime.wallNow();
      const doneThreads = [];
      let numActiveThreads = Infinity;
      let ranFirstTick = false;
      let passes = 0;
      while (this.runtime.threads.length > 0 && numActiveThreads > 0 && passes < _Sequencer.MAX_PASSES && this.runtime.wallNow() - startMs < WORK_TIME && (this.runtime.turboMode || !this.runtime.redrawRequested) && !this.runtime.stopRequested && !this.runtime.halt) {
        passes++;
        numActiveThreads = 0;
        let stoppedThread = false;
        const threads = this.runtime.threads;
        for (let i = 0; i < threads.length; i++) {
          const t = this.activeThread = threads[i];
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
    stepThread(thread) {
      let currentBlockId = thread.peekStack();
      if (!currentBlockId) {
        thread.popStack();
        if (thread.stack.length === 0) {
          thread.status = STATUS_DONE;
          return;
        }
      }
      while (currentBlockId = thread.peekStack()) {
        let isWarpMode = thread.peekStackFrame().warpMode;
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
          if (isWarpMode && this.runtime.wallNow() - (thread.warpTimer?.start ?? 0) <= _Sequencer.WARP_TIME) {
            continue;
          }
          return;
        } else if (thread.status === STATUS_YIELD_TICK) {
          return;
        }
        if (thread.peekStack() === currentBlockId) {
          thread.goToNextBlock();
        }
        while (!thread.peekStack()) {
          thread.popStack();
          if (thread.stack.length === 0) {
            thread.status = STATUS_DONE;
            return;
          }
          const frame = thread.peekStackFrame();
          isWarpMode = frame.warpMode;
          if (frame.isLoop) {
            if (!isWarpMode || this.runtime.wallNow() - (thread.warpTimer?.start ?? 0) > _Sequencer.WARP_TIME) {
              return;
            }
            continue;
          }
          thread.goToNextBlock();
        }
      }
    }
    /** 进入某个分支：body(1) / else(2)；isLoop 标记上一层是循环体 */
    stepToBranch(thread, branchNum, isLoop) {
      if (!branchNum) branchNum = 1;
      const currentBlockId = thread.peekStack();
      const branchId = thread.target.blocks.getBranch(currentBlockId, branchNum);
      thread.peekStackFrame().isLoop = isLoop;
      thread.pushStack(branchId ?? null);
    }
    /** 调用函数：把函数体压栈；参数写进新的栈帧 */
    stepToProcedure(thread, procedureCode, args) {
      const def = thread.target.blocks.getProcedureDefinition(procedureCode);
      if (!def) {
        this.runtime.warn(`\u627E\u4E0D\u5230\u51FD\u6570 ${procedureCode}()`);
        return;
      }
      const isRecursive = thread.isRecursiveCall(procedureCode);
      thread.pushStack(def.bodyId);
      const frame = thread.peekStackFrame();
      frame.isProcedure = true;
      frame.params = {};
      for (let i = 0; i < def.paramNames.length; i++) {
        frame.params[def.paramNames[i]] = i < args.length ? args[i] : 0;
      }
      if (isRecursive && !frame.warpMode) {
        thread.status = STATUS_YIELD;
      }
    }
    retireThread(thread) {
      thread.stack = [];
      thread.stackFrames = [];
      thread.status = STATUS_DONE;
    }
  };
  /** warp 模式线程最长跑多久（ms）；turbo 下循环不再受帧率限制 */
  _Sequencer.WARP_TIME = 500;
  /** 一帧内最多把「所有线程」遍历几遍：防止宿主时钟不前进时死循环 */
  _Sequencer.MAX_PASSES = 8;
  var Sequencer = _Sequencer;

  // src/runtime.ts
  var Runtime = class {
    constructor(host) {
      this.host = host;
      this.container = null;
      this.target = null;
      this.threads = [];
      this.primitives = {};
      this.vars = /* @__PURE__ */ new Map();
      this.arrays = /* @__PURE__ */ new Map();
      this.redrawRequested = false;
      this.turboMode = false;
      this.stopRequested = false;
      /** 单步支持：本帧还允许执行几个积木；halt=true 表示本帧到此为止 */
      this.blockBudget = Number.POSITIVE_INFINITY;
      this.singleStepMode = false;
      this.halt = false;
      this.currentStepTime = 1e3 / 60;
      this.currentMSecs = 0;
      /** 诊断计数 */
      this.blocksExecuted = 0;
      this.ticks = 0;
      this.sequencer = new Sequencer(this);
      this.primitives = createPrimitives(this);
    }
    load(compiled) {
      this.stopAll();
      this.container = new BlockContainer(compiled);
      this.target = { blocks: this.container, name: "main" };
      this.vars.clear();
      this.arrays.clear();
      this.blocksExecuted = 0;
      this.ticks = 0;
    }
    // ── 变量 ──
    getVar(name) {
      return this.vars.has(name) ? this.vars.get(name) : 0;
    }
    setVar(name, value) {
      this.vars.set(name, value);
    }
    addVar(name, delta) {
      const cur = Number(this.getVar(name));
      this.vars.set(name, (Number.isFinite(cur) ? cur : 0) + delta);
    }
    getArray(name) {
      return this.arrays.get(name);
    }
    /** 帧内真实时钟：用来算 stepThreads 的时间预算（不能用外部传入的 currentMSecs） */
    wallNow() {
      return Date.now();
    }
    requestRedraw() {
      this.redrawRequested = true;
    }
    warn(msg) {
      this.host.warn(msg);
    }
    // ── 线程控制 ──
    pushThread(topBlockId) {
      const t = new Thread(topBlockId, this.target);
      t.pushStack(topBlockId);
      this.threads.push(t);
      return t;
    }
    stopAll() {
      this.threads.length = 0;
      this.stopRequested = true;
    }
    /** 从每个顶层 main_entry 起一条线程（对应 startHats('event_whenflagclicked')） */
    startScripts() {
      this.threads.length = 0;
      this.stopRequested = false;
      if (!this.container) return 0;
      const heads = this.container.scriptsByOpcode("main_entry");
      for (const id of heads) this.pushThread(id);
      if (heads.length === 0) {
        for (const id of this.container.compiled.scripts) this.pushThread(id);
      }
      return this.threads.length;
    }
    /** 一帧：scratch 的 Runtime._step 的等价物 */
    step(nowMs) {
      this.currentMSecs = nowMs;
      this.redrawRequested = false;
      this.ticks++;
      this.sequencer.stepThreads();
      this.halt = false;
      this.blockBudget = Number.POSITIVE_INFINITY;
    }
    get running() {
      if (this.stopRequested) return false;
      return this.threads.some((t) => t.stack.length > 0);
    }
  };

  // src/engine.ts
  function createEngine(host) {
    const rt = new Runtime(host);
    const load = (json) => {
      try {
        const raw = JSON.parse(json);
        const compiled = compile(raw);
        rt.load(compiled);
        return true;
      } catch (e) {
        const msg = e && e.message ? e.message : String(e);
        rt.warn("\u79EF\u6728\u7F16\u8BD1\u5931\u8D25\uFF1A" + msg);
        return false;
      }
    };
    const start = () => rt.startScripts();
    const tick = (nowMs) => {
      rt.halt = false;
      rt.blockBudget = rt.singleStepMode ? 1 : Number.POSITIVE_INFINITY;
      rt.singleStepMode = false;
      rt.step(nowMs);
      return rt.running;
    };
    const stepOnce = (nowMs) => {
      rt.singleStepMode = true;
      return tick(nowMs);
    };
    const stop = () => {
      rt.stopAll();
    };
    const getVar = (name) => rt.getVar(name);
    const getVarNames = () => {
      const out = [];
      rt.vars.forEach((_v, k) => out.push(k));
      return out;
    };
    const stats = () => ({
      ticks: rt.ticks,
      blocks: rt.blocksExecuted,
      threads: rt.threads.length,
      vars: rt.vars.size,
      arrays: rt.arrays.size
    });
    const activeBlockId = () => {
      const t = rt.sequencer.activeThread;
      if (!t || !t.blockGlowInFrame) return "";
      return t.blockGlowInFrame;
    };
    return { load, start, tick, stepOnce, stop, getVar, getVarNames, stats, activeBlockId };
  }
  function version() {
    return "1.0.0";
  }
  return __toCommonJS(engine_exports);
})();
