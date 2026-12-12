// 平移性能基准 v2: 只在空白画布处拖动, 并校验画布 transform 真的变化。
// 用法: node bench-pan.js <文件名> [--gpu]   BF_PORT 默认 18400
const { spawn } = require('child_process');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = process.env.BF_PORT || '18400';
const URL = `http://localhost:${PORT}/`;
const TARGET = process.argv[2] || 'stress2000.bfmain.json';
const GPU = process.argv.includes('--gpu');
const TMP = process.env.TEMP + '\\bf-edge-bench-' + (GPU ? 'gpu' : 'sw');
const CDP_PORT = 9410 + (GPU ? 1 : 0);
const RUNS = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const args = ['--headless=new', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${TMP}`, '--window-size=1400,900'];
if (!GPU) args.push('--disable-gpu');
args.push(URL);
const child = spawn(EDGE, args, { stdio: 'ignore' });

async function main() {
  let wsUrl = null;
  for (let i = 0; i < 60 && !wsUrl; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${CDP_PORT}/json`).then((r) => r.json());
      const p = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (p) wsUrl = p.webSocketDebuggerUrl;
    } catch (e) {}
    await sleep(300);
  }
  if (!wsUrl) throw new Error('CDP not ready');

  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  let id = 0; const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  const send = (method, params = {}) => new Promise((res) => {
    const mid = ++id; pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  await send('Runtime.enable');
  try { await send('Performance.enable'); } catch (e) {}
  const perf = async () => {
    try {
      const r = await send('Performance.getMetrics');
      const m = {};
      for (const x of (r.result && r.result.metrics) || []) m[x.name] = x.value;
      return m;
    } catch (e) { return {}; }
  };
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    const d = r.result && r.result.result;
    return d ? d.value : undefined;
  };

  await sleep(3500);
  await evaluate(`(()=>{const b=document.getElementById('btn-refresh'); if(b) b.click();})()`);
  await sleep(900);
  const clicked = await evaluate(`(()=>{const r=document.querySelector('[data-path="${TARGET}"]'); if(r){r.click();return true;} return false;})()`);
  if (!clicked) throw new Error('file row not found: ' + TARGET);
  await sleep(6000);

  // 找一个不在任何积木上的空白点
  const empty = await evaluate(`(()=>{
    for (let y=200; y<780; y+=20) for (let x=120; x<1300; x+=20) {
      const els = document.elementsFromPoint(x,y);
      if (!els.length) continue;
      if (els.some(e=>e.closest && e.closest('g.blocklyDraggable'))) continue;
      if (els.some(e=>e.closest && e.closest('.blocklyToolboxDiv,.blocklyScrollbarHandle,.blocklyZoom'))) continue;
      if (els.some(e=>e.closest && e.closest('svg.blocklySvg'))) return {x,y};
    }
    return null;
  })()`);
  if (!empty) throw new Error('no empty canvas point found');

  const blockCount = await evaluate(`document.querySelectorAll('g.blocklyDraggable').length`);
  if (process.env.BF_HIDE === '1') {
    await evaluate(`(()=>{const g=document.querySelector('.blocklyBlockCanvas'); if(g) g.style.display='none'; return true;})()`);
  }
  const tf = () => evaluate(`(()=>{const g=document.querySelector('.blocklyBlockCanvas'); return g?g.getAttribute('transform'):null;})()`);

  await evaluate(`window.__fps={start(){this.f=0;this.t=performance.now();const s=this;this.h=requestAnimationFrame(function l(){s.f++;s.h=requestAnimationFrame(l);});},stop(){if(this.h)cancelAnimationFrame(this.h);return Math.round(this.f*1000/(performance.now()-this.t));}}; 'ok'`);

  const mouse = (type, x, y, buttons) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });

  const results = [];
  const transforms = [];
  const metrics = [];
  for (let run = 0; run < RUNS; run++) {
    const before = await tf();
    const sx = Math.min(empty.x + 500, 1250);
    const sy = empty.y;
    if (process.env.BF_IDLE === '1') {
      await evaluate('window.__fps.start()');
      await sleep(1500);
      results.push(await evaluate('window.__fps.stop()'));
      transforms.push('idle');
      continue;
    }
    await mouse('mousePressed', sx, sy, 1);
    await sleep(60);
    const pm0 = await perf();
    await evaluate('window.__fps.start()');
    for (let i = 0; i < 90; i++) {
      await mouse('mouseMoved', Math.max(100, sx - Math.round(600 * (i / 89))), sy + Math.round(Math.sin(i / 4) * 8), 1);
      await sleep(16);
    }
    const fps = await evaluate('window.__fps.stop()');
    const pm1 = await perf();
    await mouse('mouseReleased', 200, sy, 0);
    await sleep(400);
    const after = await tf();
    results.push(fps);
    if (pm0 && pm1 && pm0.TaskDuration != null) {
      metrics.push({
        taskMs: Math.round((pm1.TaskDuration - pm0.TaskDuration) * 1000),
        scriptMs: Math.round((pm1.ScriptDuration - pm0.ScriptDuration) * 1000),
        layoutMs: Math.round((pm1.LayoutDuration - pm0.LayoutDuration) * 1000),
        styleMs: Math.round((pm1.RecalcStyleDuration - pm0.RecalcStyleDuration) * 1000),
      });
    }
    transforms.push(before !== after ? 'moved' : 'NOT-MOVED');
  }

  const sorted = [...results].sort((a, b) => a - b);
  console.log(JSON.stringify({
    target: TARGET, gpu: GPU, blockCount, emptyPoint: empty,
    runs: results, median: sorted[Math.floor(sorted.length / 2)], transforms, metrics,
  }));
  ws.close(); child.kill(); process.exit(0);
}

main().catch((e) => {
  console.error('ERROR', e && e.message ? e.message : e);
  try { child.kill(); } catch (_) {}
  process.exit(1);
});
