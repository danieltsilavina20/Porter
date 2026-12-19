const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const { execFile } = require('node:child_process');
const path = require('node:path');

const ALLOWED_HELPER_ACTIONS = new Set([
  'mio-sync',
  'patch-vbmeta',
  'art-regenerator',
  'apply-build-prop',
  'patch-mac',
]);

if (process.platform === 'linux') {
  app.commandLine.appendSwitch('disable-dev-shm-usage');
}

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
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

  win.webContents.on('did-fail-load', (_event, code, desc, url) => {
    console.error(`[MyPorter] did-fail-load (${code}): ${desc} @ ${url}`);
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error(`[MyPorter] render-process-gone: ${details.reason} (exit ${details.exitCode})`);
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'));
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
  createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
