// Electron shell for the FS1R Editor. Loads the bundled page and allows Web MIDI with SysEx.
const { app, BrowserWindow, session, shell, Menu } = require("electron");
const path = require("path");

const ALLOWED = new Set(["midi", "midiSysex"]);

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1000, minHeight: 640,
    title: "FS1R Editor",
    backgroundColor: "#0e1116",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, "..", "dist", "fs1r-editor.html"));
  // Open external links in the default browser, not inside the app
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
}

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
