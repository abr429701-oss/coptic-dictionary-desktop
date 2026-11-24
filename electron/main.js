const { app, BrowserWindow, shell, Menu, session } = require('electron');
const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');

const MIME = { '.html':'text/html', '.js':'text/javascript', '.json':'application/json', '.png':'image/png',
  '.jpg':'image/jpeg', '.svg':'image/svg+xml', '.ttf':'font/ttf', '.otf':'font/otf', '.wav':'audio/wav',
  '.mp3':'audio/mpeg', '.ogg':'audio/ogg', '.ico':'image/x-icon', '.wasm':'application/wasm', '.css':'text/css' };

// Streams a Google Drive file same-origin (Chromium blocks the cross-origin Drive redirect for <video>).
function proxyDrive(id, req, res, hops = 0) {
  fetchDrive(`https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`, req, res, 0);
}
function fetchDrive(url, req, res, hops) {
  if (hops > 6) { res.writeHead(502); return res.end(); }
  const headers = { 'User-Agent': 'Mozilla/5.0' };
  if (req.headers.range) headers.Range = req.headers.range;
  https.get(url, { headers }, (up) => {
    if ([301, 302, 303, 307, 308].includes(up.statusCode) && up.headers.location) {
      up.resume();
      return fetchDrive(new URL(up.headers.location, url).toString(), req, res, hops + 1);
    }
    const h = { 'Accept-Ranges': 'bytes', 'Content-Type': 'video/mp4' };
    for (const k of ['content-length', 'content-range']) if (up.headers[k]) h[k] = up.headers[k];
    const ct = up.headers['content-type'] || '';
    if (/audio\//.test(ct)) h['Content-Type'] = ct;
    res.writeHead(up.statusCode, h);
    up.pipe(res);
    req.on('close', () => up.destroy());
  }).on('error', () => { res.writeHead(502); res.end(); });
}

function startServer(root) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const gm = req.url.match(/^\/gdrive\/([A-Za-z0-9_-]+)/);
      if (gm) return proxyDrive(gm[1], req, res);
      let p = decodeURIComponent(req.url.split('?')[0]);
      let f = path.normalize(path.join(root, p));
      if (!f.startsWith(root)) { res.writeHead(403); return res.end(); }
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(root, 'index.html');
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv.address().port));
  });
}

async function createWindow() {
  const root = path.join(__dirname, '..', 'dist');
  const port = await startServer(root);
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ['https://drive.google.com/uc*'] },
    (details, cb) => {
      const m = details.url.match(/[?&]id=([A-Za-z0-9_-]+)/);
      if (m && /export=download/.test(details.url)) return cb({ redirectURL: `http://127.0.0.1:${port}/gdrive/${m[1]}` });
      cb({});
    });
  const win = new BrowserWindow({
    width: 1200, height: 850, minWidth: 420, minHeight: 600,
    backgroundColor: '#070202', title: 'Coptic ⲭⲏⲙⲓ',
    icon: path.join(__dirname, '..', 'assets', 'images', 'icon.png'),
    webPreferences: { contextIsolation: true, autoplayPolicy: 'no-user-gesture-required' },
  });
  Menu.setApplicationMenu(null);
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.loadURL(`http://127.0.0.1:${port}/`);
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
