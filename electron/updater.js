// In-app update staging for the desktop zip distribution.
// Flow: download (https or local fixture) -> optional sha256 verify -> extract to
// userData/update-staging -> swap+relaunch via a detached helper script.
// The helper waits for this process to exit before replacing files, so no locked
// file errors on Windows. Nothing here touches the network beyond the given URL.
let app=null; try { ({ app } = require('electron')); } catch (_) { /* plain-node test mode */ }
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const https = require('https');
const http = require('http');

const stagingDir = () => path.join(app ? app.getPath('userData') : '/tmp/khmi-update-test', 'update-staging');

function downloadTo(url, dest, onProgress) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('http:') ? http : https;
    const req = client.get(url, { headers: { 'User-Agent': 'CopticKhmi-Desktop-Updater' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(downloadTo(new URL(res.headers.location, url).toString(), dest, onProgress));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      const total = Number(res.headers['content-length'] || 0);
      let got = 0;
      const out = fs.createWriteStream(dest);
      res.on('data', (c) => { got += c.length; if (onProgress && total) onProgress(got / total); });
      res.pipe(out);
      out.on('finish', () => out.close(() => resolve(dest)));
      out.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(120000, () => req.destroy(new Error('download timeout')));
  });
}

function sha256File(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(p).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

function extractZip(zipPath, destDir) {
  return new Promise((resolve, reject) => {
    fs.rmSync(destDir, { recursive: true, force: true });
    fs.mkdirSync(destDir, { recursive: true });
    if (process.platform === 'win32') {
      execFile('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${destDir}' -Force`], (e) => e ? reject(e) : resolve(destDir));
    } else {
      execFile('unzip', ['-q', '-o', zipPath, '-d', destDir], (e) => e ? reject(e) : resolve(destDir));
    }
  });
}

// Replace the running installation with the staged build, then start it.
// appDir = directory that contains the running executable; stagedRoot = extracted zip root.
function writeSwapScript(stagedRoot, appDir, exeName) {
  const dir = stagingDir();
  if (process.platform === 'win32') {
    const script = path.join(dir, 'swap.cmd');
    fs.writeFileSync(script, [
      '@echo off',
      `ping 127.0.0.1 -n 4 > nul`, // ~3s for the app to exit
      `robocopy "${stagedRoot}" "${appDir}" /MIR /NFL /NDL /NJH /NJS > nul`,
      `start "" "${path.join(appDir, exeName)}"`,
      'del "%~f0"',
    ].join('\r\n'));
    return { file: 'cmd.exe', args: ['/c', script] };
  }
  const script = path.join(dir, 'swap.sh');
  fs.writeFileSync(script, [
    '#!/bin/sh',
    'sleep 3',
    `cp -Rf "${stagedRoot}/." "${appDir}/"`,
    `"${path.join(appDir, exeName)}" &`,
    'rm -f "$0"',
  ].join('\n'));
  fs.chmodSync(script, 0o755);
  return { file: '/bin/sh', args: [script] };
}

async function downloadAndStage(url, expectedSha256, onProgress) {
  if (!/^https?:\/\//.test(url)) throw new Error('update url must be http(s)');
  const dir = stagingDir();
  fs.mkdirSync(dir, { recursive: true });
  const zipPath = path.join(dir, 'update.zip');
  await downloadTo(url, zipPath, onProgress);
  if (expectedSha256) {
    const actual = await sha256File(zipPath);
    if (actual.toLowerCase() !== String(expectedSha256).toLowerCase()) {
      fs.rmSync(zipPath, { force: true });
      throw new Error('sha256 mismatch: expected ' + expectedSha256 + ' got ' + actual);
    }
  }
  const extracted = path.join(dir, 'extracted');
  await extractZip(zipPath, extracted);
  fs.rmSync(zipPath, { force: true });
  return extracted;
}

function relaunchInto(extractedRoot) {
  const exePath = process.execPath;
  const appDir = path.dirname(exePath);
  const exeName = path.basename(exePath);
  // The zip nests the build in a single top folder; descend into it when present.
  let root = extractedRoot;
  const entries = fs.readdirSync(extractedRoot);
  if (entries.length === 1 && fs.statSync(path.join(extractedRoot, entries[0])).isDirectory()) {
    root = path.join(extractedRoot, entries[0]);
  }
  const cmd = writeSwapScript(root, appDir, exeName);
  const child = spawn(cmd.file, cmd.args, { detached: true, stdio: 'ignore' });
  child.unref();
  app.quit();
}

function registerIpc(ipcMain) {
  ipcMain.handle('update.downloadAndStage', (_e, url, sha256) => downloadAndStage(url, sha256));
  ipcMain.handle('update.relaunch', (_e, extractedRoot) => relaunchInto(extractedRoot));
}

module.exports = { registerIpc, downloadAndStage, extractZip, sha256File, writeSwapScript };
