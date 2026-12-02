const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("quotaApp", {
  get: () => ipcRenderer.invoke("app:get"),
  save: (patch) => ipcRenderer.invoke("app:save", patch),
  refresh: (id) => ipcRenderer.invoke("app:refresh", id),
  reconnect: (id) => ipcRenderer.invoke("app:reconnect", id),
  pair: () => ipcRenderer.invoke("app:pair"),
  openExtension: () => ipcRenderer.invoke("app:extension"),
  openLogs: () =>
    ipcRenderer.invoke("app:logs-open").catch(() => {
      throw Error("logs.failed");
    }),
  clearLogs: () =>
    ipcRenderer.invoke("app:logs-clear").catch(() => {
      throw Error("logs.failed");
    }),
  openSettings: () => ipcRenderer.send("app:settings"),
  close: () => ipcRenderer.send("app:close"),
  petPreview: (id) => ipcRenderer.invoke("app:pet-preview", id),
  petImport: () => ipcRenderer.invoke("app:pet-import"),
  petDelete: (id) => ipcRenderer.invoke("app:pet-delete", id),
  subscribe: (handler) => {
    const listener = (_, value) => handler(value);
    ipcRenderer.on("app:update", listener);
    return () => ipcRenderer.removeListener("app:update", listener);
  },
});
