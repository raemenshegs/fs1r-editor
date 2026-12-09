// Gives the page one narrow capability: HTTPS POSTs to the AI providers, made by the main process
// (so they aren't subject to browser cross-origin rules). Nothing else from Node is exposed.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("fs1r", {
  http: (req) => ipcRenderer.invoke("fs1r:http", req),
});
