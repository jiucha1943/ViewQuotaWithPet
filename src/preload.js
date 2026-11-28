const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("quotaApp", {
  get: () => ipcRenderer.invoke("app:get"),
  save: (patch) => ipcRenderer.invoke("app:save", patch),
  refresh: (id) => ipcRenderer.invoke("app:refresh", id),
  reconnect: (id) => ipcRenderer.invoke("app:reconnect", id),
  pair: () => ipcRenderer.invoke("app:pair"),
  openExtension: () => ipcRenderer.invoke("app:extension"),
  openSettings: () => ipcRenderer.send("app:settings"),
  close: () => ipcRenderer.send("app:close"),
  subscribe: (handler) => {
    const listener = (_, value) => handler(value);
    ipcRenderer.on("app:update", listener);
    return () => ipcRenderer.removeListener("app:update", listener);
  },
});
