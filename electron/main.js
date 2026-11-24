const { app, BrowserWindow, shell, Menu } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

const MIME = { '.html':'text/html', '.js':'text/javascript', '.json':'application/json', '.png':'image/png',
  '.jpg':'image/jpeg', '.svg':'image/svg+xml', '.ttf':'font/ttf', '.otf':'font/otf', '.wav':'audio/wav',
  '.mp3':'audio/mpeg', '.ogg':'audio/ogg', '.ico':'image/x-icon', '.wasm':'application/wasm', '.css':'text/css' };

function startServer(root) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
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
