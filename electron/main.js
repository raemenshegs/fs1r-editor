// Electron shell for the FS1R Editor. Loads the bundled page and allows Web MIDI with SysEx.
const { app, BrowserWindow, session, shell, Menu, ipcMain, net } = require("electron");
const path = require("path");

const ALLOWED = new Set(["midi", "midiSysex"]);

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1000, minHeight: 640,
    title: "FS1R Editor",
    backgroundColor: "#0e1116",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, "preload.js") },
  });
  win.loadFile(path.join(__dirname, "..", "dist", "fs1r-editor.html"));
  // Open external links in the default browser, not inside the app
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
}

// AI requests from the page go through here. Only these hosts: the two cloud APIs over https (2-minute
// timeout), or Ollama on this Mac (10 minutes, local models can be slow).
const AI_HOSTS = new Set(["api.anthropic.com", "api.groq.com"]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
ipcMain.handle("fs1r:http", async (_e, { url, headers, body, method = "POST" }) => {
  const u = new URL(url), local = u.protocol === "http:" && LOCAL_HOSTS.has(u.hostname);
  if (!local && (u.protocol !== "https:" || !AI_HOSTS.has(u.hostname))) throw new Error("Blocked host: " + u.hostname);
  if (method !== "POST" && !(local && method === "GET")) throw new Error("Blocked method");
  const res = await net.fetch(url, { method, headers, body: method === "GET" ? undefined : body, signal: AbortSignal.timeout(local ? 600000 : 120000) });
  return { status: res.status, headers: Object.fromEntries(res.headers), text: await res.text() };
});

app.whenReady().then(() => {
  // Grant MIDI + SysEx to our own page only; refuse everything else
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(ALLOWED.has(permission)));
  session.defaultSession.setPermissionCheckHandler((wc, permission) => ALLOWED.has(permission));
  if (process.platform === "darwin") Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: "appMenu" }, { role: "editMenu" }, { role: "viewMenu" }, { role: "windowMenu" },
  ]));
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
