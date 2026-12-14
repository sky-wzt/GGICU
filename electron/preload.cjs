const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktopUpdater", {
  isDesktop: true,
  getState: () => ipcRenderer.invoke("updater:get-state"),
  checkForUpdates: () => ipcRenderer.invoke("updater:check"),
  downloadUpdate: () => ipcRenderer.invoke("updater:download"),
  quitAndInstall: () => ipcRenderer.invoke("updater:install"),
  onStatus: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on("updater:status", handler);
    return () => ipcRenderer.removeListener("updater:status", handler);
  },
});

contextBridge.exposeInMainWorld("desktopWindow", {
  setTheme: (mode) => ipcRenderer.invoke("window:set-theme", mode),
});
