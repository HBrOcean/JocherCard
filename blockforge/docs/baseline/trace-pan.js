// 平移性能剖析: CDP Tracing 采集 2s 平移过程, 按事件名聚合耗时, 输出 Top 15。
const { spawn } = require('child_process');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = process.env.BF_PORT || '18400';
const TARGET = process.argv[2] || 'stress2000.bfmain.json';
const TMP = process.env.TEMP + '\\bf-edge-trace';
const CDP_PORT = 9420;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const child = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${TMP}`, '--window-size=1400,900',
  `http://localhost:${PORT}/`], { stdio: 'ignore' });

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
  const agg = new Map();
  let tracingDone = null; const tracingPromise = new Promise((r) => { tracingDone = r; });

  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Tracing.dataCollected' && Array.isArray(m.params.value)) {
      for (const e of m.params.value) {
        if (e.ph === 'X' && typeof e.dur === 'number') {
          const k = e.name + (e.args && e.args.data && e.args.data.type ? ' [' + e.args.data.type + ']' : '');
          const cur = agg.get(k) || { dur: 0, n: 0 };
          cur.dur += e.dur; cur.n++;
          agg.set(k, cur);
        }
      }
    } else if (m.method === 'Tracing.tracingComplete') {
      tracingDone();
    }
  });

  const send = (method, params = {}) => new Promise((res) => {
    const mid = ++id; pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  await send('Runtime.enable');
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    const d = r.result && r.result.result;
    return d ? d.value : undefined;
  };

  await sleep(3500);
  await evaluate(`(()=>{const b=document.getElementById('btn-refresh'); if(b) b.click();})()`);
  await sleep(900);
  await evaluate(`(()=>{const r=document.querySelector('[data-path="${TARGET}"]'); if(r) r.click();})()`);
  await sleep(6000);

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
  if (!empty) throw new Error('no empty point');

  const mouse = (type, x, y, buttons) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });

  await send('Tracing.start', {
    categories: 'devtools.timeline,disabled-by-default-devtools.timeline,blink.user_timing',
    options: 'record-until-full',
  });
  const sx = Math.min(empty.x + 500, 1250), sy = empty.y;
  await mouse('mousePressed', sx, sy, 1);
  for (let i = 0; i < 110; i++) {
    await mouse('mouseMoved', Math.max(100, sx - Math.round(700 * (i / 109))), sy + Math.round(Math.sin(i / 4) * 8), 1);
    await sleep(16);
  }
  await mouse('mouseReleased', 200, sy, 0);
  await send('Tracing.end');
  await Promise.race([tracingPromise, sleep(15000)]);

  const rows = [...agg.entries()].sort((a, b) => b[1].dur - a[1].dur).slice(0, 15)
    .map(([k, v]) => ({ name: k, totalMs: +(v.dur / 1000).toFixed(1), count: v.n, avgMs: +(v.dur / 1000 / v.n).toFixed(2) }));
  console.log(JSON.stringify(rows, null, 1));

  ws.close(); child.kill(); process.exit(0);
}

main().catch((e) => { console.error('ERROR', e && e.message ? e.message : e); try { child.kill(); } catch (_) {} process.exit(1); });
