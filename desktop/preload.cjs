const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('myporterDesktop', {
  isDesktop: true,
  platform: process.platform,
  pickDirectory: (title) => ipcRenderer.invoke('myporter:pick-directory', title),
  runPrivileged: (action, projectPath, extraArgs = []) =>
    ipcRenderer.invoke('myporter:run-privileged', { action, projectPath, extraArgs }),
});
