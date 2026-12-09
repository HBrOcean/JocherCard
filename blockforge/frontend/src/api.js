// BlockForge REST client — talks to the embedded Java server.

async function handle(res) {
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
  if (!res.ok || (data && data.ok === false)) {
    const msg = (data && data.error) || `HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  async state() {
    const r = await fetch('/api/state');
    return handle(r);
  },
  async openWorkspace(path) {
    const r = await fetch('/api/workspace/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path }),
    });
    return handle(r);
  },
  async browse(path) {
    const q = path ? `?path=${encodeURIComponent(path)}` : '';
    const r = await fetch(`/api/browse${q}`);
    return handle(r);
  },
  async tree() {
    const r = await fetch('/api/tree');
    return handle(r);
  },
  async readFile(path) {
    const r = await fetch(`/api/file?path=${encodeURIComponent(path)}`);
    if (!r.ok) {
      let msg = `HTTP ${r.status}`;
      try {
        const data = JSON.parse(await r.text());
        if (data && data.error) msg = data.error;
      } catch { /* 非 JSON 错误体 */ }
      const err = new Error(msg);
      err.status = r.status;
      throw err;
    }
    return await r.text();
  },
  async writeFile(path, content) {
    const r = await fetch('/api/file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, content }),
    });
    return handle(r);
  },
  async rename(from, to) {
    const r = await fetch('/api/file/rename', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to }),
    });
    return handle(r);
  },
  async delete(path) {
    const r = await fetch('/api/file/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path }),
    });
    return handle(r);
  },
  async exportFiles(dir, files) {
    const r = await fetch('/api/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dir, files }),
    });
    return handle(r);
  },
};
