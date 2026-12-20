const { app, BrowserWindow, dialog, ipcMain, session } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ALLOWED_HELPER_ACTIONS = new Set([
  'mio-sync',
  'patch-vbmeta',
  'art-regenerator',
  'apply-build-prop',
  'patch-init',
  'patch-mac',
]);

if (process.platform === 'linux') {
  app.commandLine.appendSwitch('disable-dev-shm-usage');
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
}

function logError(message) {
  console.error(`[MyPorter] ${message}`);
  try {
    const logDir = app.getPath('userData');
    fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(
      path.join(logDir, 'desktop.log'),
      `[${new Date().toISOString()}] ${message}\n`
    );
  } catch {
    // Ignore logging failures when filesystem is read-only
  }
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function createMainWindow() {
  const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    title: 'MyPorter — Portage de custom ROM',
    backgroundColor: '#F4F5F7',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  let shown = false;
  const showOnce = () => {
    if (!shown && !win.isDestroyed()) {
      shown = true;
      win.show();
    }
  };
  const showTimer = setTimeout(showOnce, 3000);
  win.once('ready-to-show', () => {
    clearTimeout(showTimer);
    showOnce();
  });
  win.on('closed', () => clearTimeout(showTimer));

  const showLoadError = (details) => {
    logError(details);
    showOnce();
    if (win.isDestroyed()) return;
    const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>MyPorter — Erreur de chargement</title></head><body style="font-family:system-ui,sans-serif;background:#F4F5F7;color:#111827;padding:48px;"><div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E7EB;border-radius:10px;padding:24px;"><h1 style="margin:0 0 8px;font-size:18px;">Impossible de charger l'interface MyPorter</h1><p style="margin:0 0 12px;color:#4B5563;font-size:14px;">Vérifiez que vous utilisez la dernière version du paquet .deb.</p><pre style="margin:0;padding:12px;background:#F9FAFB;border:1px solid #E5E7EB;border-radius:6px;font-size:12px;white-space:pre-wrap;color:#991B1B;">${escapeHtml(details)}</pre></div></body></html>`;
    win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => {});
  };

  win.webContents.on('did-fail-load', (_event, code, desc, url, isMainFrame) => {
    const msg = `did-fail-load (${code}): ${desc} @ ${url}`;
    if (isMainFrame && code !== -3) {
      showLoadError(msg);
    } else if (code !== -3) {
      logError(msg);
    }
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    logError(`render-process-gone: ${details.reason} (exit ${details.exitCode})`);
  });
  win.webContents.on('console-message', (event, level, message, line, sourceId) => {
    const isDetailsObj = typeof event === 'object' && event !== null && typeof event.message === 'string';
    const lvl = isDetailsObj ? event.level : level;
    const isError = lvl === 'error' || (typeof lvl === 'number' && lvl >= 3);
    if (isError) {
      const msg = isDetailsObj ? event.message : message;
      const src = isDetailsObj ? event.sourceId : sourceId;
      const ln = isDetailsObj ? event.lineNumber : line;
      logError(`renderer-error: ${msg} (${src}:${ln})`);
    }
  });

  if (isDev) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL).catch((err) => {
      showLoadError(`loadURL failed: ${err && err.message ? err.message : String(err)}`);
    });
  } else {
    const indexPath = path.join(__dirname, '../dist/index.html');
    win.loadFile(indexPath).catch((err) => {
      showLoadError(`loadFile failed (${indexPath}): ${err && err.message ? err.message : String(err)}`);
    });
  }
}

ipcMain.handle('myporter:pick-directory', async (_event, title) => {
  const result = await dialog.showOpenDialog({
    title: typeof title === 'string' ? title : 'Sélectionner un projet MIO Kitchen',
    properties: ['openDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

ipcMain.handle('myporter:run-privileged', async (_event, payload) => {
  const { action, projectPath, extraArgs } = payload || {};
  if (!ALLOWED_HELPER_ACTIONS.has(action)) {
    throw new Error(`Action privilégiée refusée : ${String(action)}`);
  }
  if (typeof projectPath !== 'string' || !path.isAbsolute(projectPath)) {
    throw new Error('Chemin absolu du projet MIO Kitchen requis.');
  }
  const safeArgs = Array.isArray(extraArgs)
    ? extraArgs.filter((item) => typeof item === 'string')
    : [];

  return new Promise((resolve, reject) => {
    execFile(
      'pkexec',
      ['/usr/lib/myporter/myporter-helper', action, '--project', projectPath, ...safeArgs],
      { timeout: 1000 * 60 * 30 },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(stderr || error.message));
          return;
        }
        resolve({ stdout, stderr });
      }
    );
  });
});

app.whenReady().then(() => {
  if (!process.env.VITE_DEV_SERVER_URL) {
    // Guarantee instant 100% offline startup (avoid DNS/HTTPS timeouts from external fonts)
    session.defaultSession.webRequest.onBeforeRequest(
      { urls: ['http://*/*', 'https://*/*'] },
      (_details, callback) => callback({ cancel: true })
    );
  }
  createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
