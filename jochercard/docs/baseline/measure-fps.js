// JocherCard 基线流畅度测量：通过 CDP 派发可信鼠标事件，测 600 块样例的 hover / 平移 rAF 帧率
const { spawn } = require('child_process');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const TMP = process.env.TEMP + '\\bf-edge-cdp';
const CDP_PORT = 9333;
const URL = 'http://localhost:18400/';
const TARGET = process.argv[2] || 'main.bfmain.json';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(u) {
  const r = await fetch(u);
  return r.json();
}

const child = spawn(EDGE, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${TMP}`,
  '--window-size=1400,900', URL,
], { stdio: 'ignore' });

async function main() {
  // 1. 等 CDP 就绪，拿 page target ws
  let wsUrl = null;
  for (let i = 0; i < 50 && !wsUrl; i++) {
    try {
      const list = await fetchJson(`http://127.0.0.1:${CDP_PORT}/json`);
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

  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  const send = (method, params = {}) => new Promise((res) => {
    const mid = ++id;
    pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

  await send('Runtime.enable');

  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
    return r.result && r.result.result ? r.result.result.value : undefined;
  };

  // 2. 等前端 boot + 渲染文件树
  await sleep(3500);
  // 刷新文件树,确保发现新增样例文件
  await evaluate(`(()=>{const b=document.getElementById('btn-refresh'); if(b){b.click();return 'refreshed';} return 'no refresh btn';})()`);
  await sleep(900);

  // 3. 点击文件树加载样例
  const clicked = await evaluate(`(()=>{const r=document.querySelector('[data-path="${TARGET}"]'); if(r){r.click();return true;} return 'no row, tree='+document.getElementById('file-tree').innerText.slice(0,120);})()`);
  await sleep(6000); // 等 Blockly 渲染(2000 块需要更久)

  const blockCount = await evaluate(`document.querySelectorAll('g.blocklyDraggable').length`);

  // 4. 注入 rAF 测量器
  await evaluate(`window.__fps={start(){this.f=0;this.t=performance.now();const s=this;this.h=requestAnimationFrame(function l(){s.f++;s.h=requestAnimationFrame(l);});},stop(){if(this.h)cancelAnimationFrame(this.h);return Math.round(this.f*1000/(performance.now()-this.t));}}; 'ok'`);

  const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseMoved' ? 0 : 1, clickCount: 1, ...extra });

  // 5. hover 测：在画布区域持续移动鼠标（触发块高亮重绘）
  await evaluate('window.__fps.start()');
  for (let i = 0; i < 70; i++) {
    await mouse('mouseMoved', 450 + (i % 30) * 6, 250 + Math.round(Math.sin(i / 3) * 12));
    await sleep(22);
  }
  const hoverFps = await evaluate('window.__fps.stop()');

  // 6. 平移测：按下左键拖动画布
  await mouse('mousePressed', 500, 320);
  await sleep(50);
  await evaluate('window.__fps.start()');
  for (let i = 0; i < 90; i++) {
    await mouse('mouseMoved', 500 - i * 2, 320 - Math.round(Math.sin(i / 4) * 8));
    await sleep(16);
  }
  await mouse('mouseReleased', 320, 320);
  const panFps = await evaluate('window.__fps.stop()');

  const result = { clicked, blockCount, hoverFps, panFps };
  console.log('RESULT ' + JSON.stringify(result));

  ws.close();
  child.kill();
  process.exit(0);
}

main().catch((e) => {
  console.error('ERROR', e && e.message ? e.message : e);
  try { child.kill(); } catch (_) {}
  process.exit(1);
});
