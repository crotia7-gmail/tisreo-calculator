// Tisreo Contract placement calculator - local server (zero deps, single file)
// modes: serve (default) | --supervise watchdog | --launch entry | --install-autostart logon autostart
//       --pack-assets build pack | --unpack-assets unpack | --update-archive refresh archive from mini-program API
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { exec, spawn } = require('child_process');

// ================= paths & constants =================
const SEA = (() => { try { return require('node:sea').isSea(); } catch (e) { return false; } })(); // single-exe (SEA) form
const ROOT = SEA ? path.dirname(process.execPath) : __dirname;
const selfArgs = m => SEA ? [m] : [__filename, m]; // SEA argv has no script slot
const makeFiles = root => {
  const data = path.join(root, 'data'); // personal data (static 403, excluded from sharing)
  return {
    root,
    data,
    save: path.join(data, 'heroes_data.json'),
    backups: path.join(data, 'backups'),
    auth: path.join(data, 'shaiyou_auth.json'),
    archive: path.join(data, 'shaiyou_archive.json'),
    log: path.join(root, 'server.log'),
    pack: path.join(root, 'assets.pack'),
  };
};
const FILE = makeFiles(ROOT);
const DATA = FILE.data;
const PORT = 8642;
const URL = 'http://localhost:' + PORT + '/';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webp': 'image/webp',
  '.otf': 'font/otf', '.ttf': 'font/ttf', '.woff2': 'font/woff2',
};
const mimeOf = f => MIME[path.extname(f).toLowerCase()] || 'application/octet-stream';

// ================= helpers =================
const portBusy = (port = PORT) => new Promise(r => {
  let done = false;
  const finish = ok => { if (!done) { done = true; clearTimeout(t); r(ok); } };
  const s = net.connect(port, '127.0.0.1');
  const t = setTimeout(() => { s.destroy(); finish(false); }, 1500);
  s.on('connect', () => { s.end(); finish(true); });
  s.on('error', () => finish(false));
});
const openBrowser = (url = URL) => {
  if (process.platform === 'win32') { exec('start "" "' + url + '"', () => {}); return; }
  const cmd = process.platform === 'darwin' ? 'open' : 'xdg-open';
  const child = spawn(cmd, [url], { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
};
const autostartPath = () => (process.platform === 'win32' && process.env.APPDATA)
  ? path.join(process.env.APPDATA, 'Microsoft\\Windows\\Start Menu\\Programs\\Startup', 'TLC_Server_Watchdog.vbs')
  : null;
const sendJSON = (res, obj, code = 200) => {
  res.writeHead(code, { 'Content-Type': 'application/json;charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
};
const sendFile = (res, file, mime) => fs.readFile(file, (e, buf) => {
  if (e) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': mime || mimeOf(file), 'Cache-Control': 'no-store' });
  res.end(buf);
});
const atomicWrite = (file, buf) => {
  fs.mkdirSync(path.dirname(file), { recursive: true }); // client first run has no data/ dir
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, file);
};
const backupLimit = 20;
const validSave = d => Array.isArray(d?.heroes) && d.heroes.every(h =>
  typeof h?.name === 'string' && Array.isArray(h.unit) && Array.isArray(h.tags)) &&
  d.assign && typeof d.assign === 'object' && !Array.isArray(d.assign) &&
  d.slotUnit && typeof d.slotUnit === 'object' && !Array.isArray(d.slotUnit) &&
  (d.savedAt == null || Number.isSafeInteger(d.savedAt));
function createStore(files) {
  const currentSave = () => {
    if (!fs.existsSync(files.save)) return { data: null, version: 0 };
    const raw = fs.readFileSync(files.save);
    try {
      const data = JSON.parse(raw.toString('utf8'));
      if (validSave(data)) return { data, version: data.savedAt || 0 };
    } catch (e) { /* Preserve unreadable files for manual recovery. */ }
    return { damaged: raw, version: 'damaged' };
  };
  const backupPath = id => path.join(files.backups, `save-${id}.json`);
  const backupIds = () => {
    if (!fs.existsSync(files.backups)) return [];
    return fs.readdirSync(files.backups).filter(n => /^save-\d{13}\.json$/.test(n))
      .map(n => n.slice(5, 18)).sort().reverse();
  };
  const backupList = () => {
    const entries = [];
    for (const id of backupIds().slice(0, backupLimit)) {
      try {
        const d = JSON.parse(fs.readFileSync(backupPath(id), 'utf8'));
        if (validSave(d)) entries.push({ id, savedAt: d.savedAt || Number(id), heroes: d.heroes.length,
          placed: Object.values(d.assign).filter(v => v != null).length, plans: d.plans?.length || 0 });
      } catch (e) { /* One unreadable snapshot must not hide the others. */ }
    }
    return entries;
  };
  const writeSave = body => {
    if (!fs.existsSync(files.save)) return atomicWrite(files.save, body);
    const previous = fs.readFileSync(files.save, 'utf8');
    if (previous === body) return;
    const ids = backupIds();
    const id = Math.max(Date.now(), Number(ids[0] || 0) + 1);
    // A failed snapshot must leave the original intact, including on restore.
    atomicWrite(backupPath(id), previous);
    atomicWrite(files.save, body);
    for (const old of ids.slice(backupLimit - 1)) {
      try { fs.unlinkSync(backupPath(old)); } catch (e) { /* Retry on the next save. */ }
    }
  };
  return { currentSave, backupPath, backupIds, backupList, writeSave };
}
const publicFiles = new Set(['/index.html', '/app.js', '/model.js', '/style.css']);
const assetPath = /^\/assets\/(?:avatars\/(?:index\.json|hero-\d+\.webp)|icons\/(?:index\.json|(?:camp|unit)-\d+\.png)|fonts\/[\w-]+\.(?:otf|ttf|woff2))$/;
function allowAPI(req) {
  const { host, origin, 'sec-fetch-site': site } = req.headers;
  if (site && site !== 'same-origin' && site !== 'none') return false;
  // Browsers include Origin on POST, including pagehide beacons.
  if (origin !== undefined || req.method === 'POST') return origin === 'http://' + host;
  return true;
}

// ================= asset pack TLP1 codec (single source of format) =================
// layout: 'TLP1' + u32 manifestLen + manifest JSON{name:{o,len,mime}} + concatenated blobs
function createPack(files) {
  return {
    fd: null, map: null, base: 0,
    load() {
      this.close();
      if (!fs.existsSync(files.pack)) return;
      const fd = fs.openSync(files.pack, 'r');
      try {
        const head = Buffer.alloc(8);
        if (fs.readSync(fd, head, 0, 8, 0) < 8 || head.toString('ascii', 0, 4) !== 'TLP1') {
          fs.closeSync(fd);
          return;
        }
        const ml = head.readUInt32LE(4);
        const mb = Buffer.alloc(ml);
        if (fs.readSync(fd, mb, 0, ml, 8) < ml) {
          fs.closeSync(fd);
          return;
        }
        const parsed = JSON.parse(mb.toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          fs.closeSync(fd);
          return;
        }
        this.map = parsed;
        this.base = 8 + ml;
        this.fd = fd;
      } catch (e) {
        fs.closeSync(fd);
      }
    },
    close() {
      if (this.fd !== null) { fs.closeSync(this.fd); this.fd = null; this.map = null; }
    },
    read(name) {
      const e = this.map && this.map[name];
      if (!e) return null;
      const buf = Buffer.alloc(e.len);
      fs.readSync(this.fd, buf, 0, e.len, this.base + e.o);
      return buf;
    },
    serve(name, res) {
      const e = this.map && this.map[name];
      if (!e) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': e.mime, 'Cache-Control': 'no-store' });
      res.end(this.read(name));
    },
    entries() { // existing pack as base + assets/ dir overrides (incremental merge)
      const out = new Map();
      this.load();
      if (this.map) for (const name of Object.keys(this.map)) out.set(name, this.read(name));
      const dir = path.join(files.root, 'assets');
      const walk = rel => {
        for (const f of fs.readdirSync(path.join(dir, rel))) {
          const r = rel ? rel + '/' + f : f;
          const q = path.join(dir, r);
          if (fs.statSync(q).isDirectory()) { walk(r); continue; }
          if (!f.endsWith('.pack')) out.set(r, fs.readFileSync(q));
        }
      };
      if (fs.existsSync(dir)) walk('');
      return out;
    },
    build(entries) {
      const map = {}; const blobs = []; let off = 0;
      for (const [name, buf] of entries) {
        map[name] = { o: off, len: buf.length, mime: mimeOf(name) };
        blobs.push(buf); off += buf.length;
      }
      const manifest = Buffer.from(JSON.stringify(map), 'utf8');
      const head = Buffer.alloc(8);
      head.write('TLP1', 0, 'ascii'); head.writeUInt32LE(manifest.length, 4);
      this.close(); // release handle before rename (Windows)
      atomicWrite(files.pack, Buffer.concat([head, manifest, ...blobs]));
      this.load();
      return Object.keys(map).length;
    },
  };
}
const Pack = createPack(FILE);

// ================= hero archive update (WeChat mini-program API) =================
function exclusiveTroop(detail) {
  const d = typeof detail === 'string' && detail ? JSON.parse(detail) : detail;
  if (!d?.sp?.job || !Array.isArray(d.jobs)) return undefined;
  const top = d.jobs.filter(j => j.tier === 3);
  const troop = top.find(j => j.name === d.sp.job)?.troop || d.sp.troop;
  if (!troop || !top.length) return undefined;
  return top.some(j => j.name !== d.sp.job && j.troop === troop) ? null : troop;
}
async function updateArchive(files = FILE) {
  const key = JSON.parse(fs.readFileSync(files.auth, 'utf8')).access_key;
  const base = 'https://mp-api.app.workbuddy.host/.cloud/database/rest/heroes';
  const all = [];
  for (let off = 0; ; off += 500) {
    const r = await fetch(base + '?limit=500&offset=' + off + '&order=sort_order', { headers: { 'x-wb-webapp-access-key': key } });
    if (!r.ok) throw new Error('API ' + r.status);
    const page = await r.json();
    all.push(...page);
    if (page.length < 500) break;
    await new Promise(rs => setTimeout(rs, 300));
  }
  const slim = { heroes: all.map(x => ({ pkey: x.pkey, name: x.name, nickname: x.nickname, rarity: x.rarity, camps: x.camps, troops: x.troops, sort_order: x.sort_order, icon: x.icon, spOnly: exclusiveTroop(x.detail) })) };
  let oldNames = [];
  if (fs.existsSync(files.archive)) {
    try {
      const prev = JSON.parse(fs.readFileSync(files.archive, 'utf8'));
      if (Array.isArray(prev?.heroes)) oldNames = prev.heroes.map(h => h.name);
    } catch (e) { /* Overwrite damaged archive cleanly. */ }
  }
  const newNames = slim.heroes.map(h => h.name);
  atomicWrite(files.archive, JSON.stringify(slim)); // personal file has no long-lived handle; atomic replace safe while running
  return {
    total: slim.heroes.length,
    added: newNames.filter(n => !oldNames.includes(n)),
    removed: oldNames.filter(n => !newNames.includes(n)),
  };
}

// ================= lifecycle =================
function supervise() {
  if (fs.existsSync(FILE.log) && fs.statSync(FILE.log).size > 1048576) fs.truncateSync(FILE.log, 0); // log cap 1MB
  const fd = fs.openSync(FILE.log, 'a'); // spawn stdio accepts only fd/pipe
  const loop = async () => {
    if (await portBusy()) { setTimeout(loop, 10000); return; } // another instance serving -> idle patrol
    const child = spawn(process.execPath, selfArgs('--serve'), { stdio: ['ignore', fd, fd], windowsHide: true });
    child.on('exit', () => setTimeout(loop, 3000)); // crash -> respawn in 3s
  };
  loop();
}
function launch() {
  portBusy().then(busy => {
    if (busy) { openBrowser(); return; } // already running -> open browser only
    const fd = fs.openSync(FILE.log, 'a');
    const child = spawn(process.execPath, selfArgs('--supervise'), { detached: true, stdio: ['ignore', fd, fd], windowsHide: true });
    child.unref(); // serve opens browser on listen -> single tab
  });
}
function installAutostart() {
  const dst = autostartPath();
  if (!dst) {
    console.error('autostart is only supported on Windows (APPDATA is not set)');
    process.exit(1);
  }
  const run = SEA
    ? 'sh.Run """' + path.join(ROOT, 'tisreo.exe') + '"" --supervise", 0, False'
    : 'sh.Run "cmd /c node ""' + path.join(ROOT, 'server.js') + '"" --supervise", 0, False';
  const vbs = "' Auto-start TLC calculator server (generated by --install-autostart; do not edit).\r\n"
    + 'Set sh = CreateObject("WScript.Shell")\r\n' + run + '\r\n';
  fs.writeFileSync(dst, vbs, 'ascii');
  console.log('autostart installed: ' + dst);
}
function packAssets() {
  console.log('packed ' + Pack.build(Pack.entries()) + ' entries -> assets.pack');
}
function unpackAssets() {
  Pack.load();
  if (!Pack.map) { console.log('no assets.pack found'); return; }
  const n = Object.keys(Pack.map).length;
  for (const name of Object.keys(Pack.map)) {
    const dst = name.includes('/') ? path.join(ROOT, 'assets', name) : path.join(DATA, name); // bare names go back to data/
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, Pack.read(name));
  }
  Pack.close();
  fs.unlinkSync(FILE.pack);
  console.log('unpacked ' + n + ' entries, pack removed');
}

async function getStatus(root = ROOT, port = PORT) {
  const files = root === ROOT ? FILE : makeFiles(root);
  const store = createStore(files);
  const pack = createPack(files);
  const busy = await portBusy(port);
  let packEntries;
  try {
    pack.load();
    packEntries = pack.map ? Object.keys(pack.map).length : 0;
  } finally {
    pack.close();
  }
  const current = store.currentSave();
  let arch = null;
  try {
    if (fs.existsSync(files.archive)) arch = JSON.parse(fs.readFileSync(files.archive, 'utf8'));
  } catch (e) { /* Damaged archive should not crash status. */ }
  const vbs = autostartPath();
  const save = current.data;
  return {
    server: busy ? `listening :${port}` : 'down',
    autostart: Boolean(vbs && fs.existsSync(vbs)),
    packEntries,
    archiveHeroes: Array.isArray(arch?.heroes) ? arch.heroes.length : 0,
    saveDamaged: Boolean(current.damaged),
    saveHeroes: save && save.heroes ? save.heroes.length : 0,
    placed: save && save.assign ? Object.values(save.assign).filter(v => v != null).length : 0,
  };
}
function status() {
  getStatus().then(info => console.log(JSON.stringify(info, null, 1)));
}

// ================= HTTP server =================
function createAppServer(options = {}) {
  const root = options.root || ROOT;
  const files = root === ROOT ? FILE : makeFiles(root);
  const store = createStore(files);
  const pack = options.pack || (root === ROOT ? Pack : createPack(files));
  pack.load();
  const server = http.createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; img-src 'self' data: https://shaiyou-imgcdn.app.workbuddy.host; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    const activePort = server.address()?.port || options.port || PORT;
    if (req.headers.host !== `localhost:${activePort}` && req.headers.host !== `127.0.0.1:${activePort}`) {
      res.writeHead(403); res.end(); return;
    }
    const u = req.url.split('?')[0];
    if (u.startsWith('/api/')) {
      if (!allowAPI(req)) { sendJSON(res, { ok: false }, 403); return; }
      if (u === '/api/backups' && req.method === 'GET') {
        try { sendJSON(res, store.backupList()); }
        catch (e) { sendJSON(res, { ok: false }, 500); }
        return;
      }
      const restore = /^\/api\/backups\/(\d{13})$/.exec(u);
      if (restore && req.method === 'POST') {
        try {
          const file = store.backupPath(restore[1]);
          if (!fs.existsSync(file)) { sendJSON(res, { ok: false }, 404); return; }
          const d = JSON.parse(fs.readFileSync(file, 'utf8'));
          if (!validSave(d)) { sendJSON(res, { ok: false }, 400); return; }
          const { version, damaged } = store.currentSave();
          if (req.headers['if-match'] !== `"${version}"`) { sendJSON(res, { ok: false }, 409); return; }
          d.savedAt = Math.max(Date.now(), (damaged ? d.savedAt || 0 : version) + 1);
          if (damaged) {
            fs.writeFileSync(path.join(files.data, `damaged-${Date.now()}.json`), damaged, { flag: 'wx' });
            atomicWrite(files.save, JSON.stringify(d));
          } else store.writeSave(JSON.stringify(d));
          sendJSON(res, d);
        } catch (e) { sendJSON(res, { ok: false }, 500); }
        return;
      }
      if (u === '/api/data') {
        if (req.method === 'GET') {
          try {
            const current = store.currentSave();
            if (current.damaged) sendJSON(res, { damaged: true }, 422);
            else sendJSON(res, current.data);
          }
          catch (e) { sendJSON(res, { ok: false }, 500); }
          return;
        }
        if (req.method === 'POST') {
          const type = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
          if (type !== 'application/json' && type !== 'text/plain') { sendJSON(res, { ok: false }, 415); return; }
          let body = '';
          req.setEncoding('utf8');
          req.on('data', c => { body += c; if (body.length > 2e7) req.destroy(); });
          req.on('end', () => {
            let data;
            try { data = JSON.parse(body); }
            catch (e) { sendJSON(res, { ok: false }, 400); return; }
            if (!validSave(data)) {
              sendJSON(res, { ok: false }, 400); return;
            }
            try {
              const current = store.currentSave();
              if (current.damaged) { sendJSON(res, { damaged: true }, 422); return; }
              // Beacons cannot set If-Match. Check the version after the entire body arrives.
              const base = new URLSearchParams(req.url.split('?')[1]).get('base');
              if (current.data && JSON.stringify(current.data) === JSON.stringify(data)) {
                sendJSON(res, { ok: true }); return;
              }
              if (base !== String(current.version) || !(data.savedAt > current.version)) {
                sendJSON(res, { ok: false }, 409); return;
              }
              store.writeSave(body); sendJSON(res, { ok: true });
            }
            catch (e) { sendJSON(res, { ok: false }, 500); }
          });
          return;
        }
        res.writeHead(405); res.end(); return;
      }
      if (u === '/api/update-archive') {
        if (req.method !== 'POST') { res.writeHead(405); res.end(); return; }
        updateArchive(files).then(r => sendJSON(res, Object.assign({ ok: true }, r)))
          .catch(() => sendJSON(res, { ok: false, error: 'Catalogue refresh failed' }, 502));
        return;
      }
      res.writeHead(404); res.end(); return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
    if (u.startsWith('/data/')) { res.writeHead(403); res.end(); return; }
    if (u === '/shaiyou_archive.json') { sendFile(res, files.archive); return; } // explicit archive route
    if (assetPath.test(u)) {
      if (pack.map) pack.serve(u.slice(8), res);
      else sendFile(res, path.join(root, u));
      return;
    }
    if (u === '/' || publicFiles.has(u)) { sendFile(res, path.join(root, u === '/' ? 'index.html' : u)); return; }
    res.writeHead(404); res.end();
  });
  server.on('close', () => { if (pack !== Pack) pack.close(); });
  return server;
}
function serve() {
  createAppServer().listen(PORT, '127.0.0.1', () => {
    console.log('Tisreo calculator serving: ' + URL + '  (save: data/heroes_data.json, Ctrl+C to stop)');
    openBrowser();
  });
}

// ================= mode dispatch =================
// SEA argv=[exe, ...userArgs]; node argv=[node, script, ...userArgs]
if (require.main === module || SEA) {
  const mode = process.argv[2] || (SEA && (process.argv[1] || '').startsWith('--') ? process.argv[1] : undefined);
  if (mode === '--supervise') supervise();
  else if (mode === '--launch') launch();
  else if (mode === '--install-autostart') installAutostart();
  else if (mode === '--pack-assets') packAssets();
  else if (mode === '--unpack-assets') unpackAssets();
  else if (mode === '--update-archive') updateArchive().then(r => console.log(JSON.stringify(r))).catch(e => { console.error(e.message); process.exit(1); });
  else if (mode === '--status') status();
  else if (mode === '--serve') serve();
  else if (SEA) launch(); // exe double-click = launch entry (no lingering console)
  else serve();
}

module.exports = { createAppServer, createPack, getStatus, validSave, autostartPath };
