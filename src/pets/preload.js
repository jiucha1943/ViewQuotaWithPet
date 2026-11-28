const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("petApp", {
  get: () => ipcRenderer.invoke("pet:get"),
  pointer: (kind, hit) => ipcRenderer.send("pet:pointer", kind, Boolean(hit)),
  subscribe: (fn) => {
    const listener = (_, value) => fn(value);
    ipcRenderer.on("pet:update", listener);
    return () => ipcRenderer.removeListener("pet:update", listener);
  },
});
