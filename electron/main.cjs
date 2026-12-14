const { app, BrowserWindow, shell, dialog, ipcMain } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

let autoUpdater = null;
try {
  ({ autoUpdater } = require("electron-updater"));
} catch {
  autoUpdater = null;
}

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
  process.exit(0);
}

let mainWindow = null;
let serverProcess = null;
let activePort = 32100;

let updaterState = {
  status: "idle", // idle | checking | available | not-available | downloading | downloaded | error
  currentVersion: app.getVersion(),
  availableVersion: null,
  releaseNotes: null,
  progress: 0,
  message: "",
};

function broadcastUpdaterState(patch) {
  updaterState = { ...updaterState, ...patch };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("updater:status", updaterState);
  }
}

function setupAutoUpdater() {
  if (!autoUpdater) return;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on("checking-for-update", () => {
    broadcastUpdaterState({
      status: "checking",
      message: "正在连接 GitHub Releases 检查新版本...",
    });
  });

  autoUpdater.on("update-available", (info) => {
    const notes =
      typeof info.releaseNotes === "string"
        ? info.releaseNotes
        : Array.isArray(info.releaseNotes)
          ? info.releaseNotes.map((n) => n.note || "").join("\n")
          : null;
    broadcastUpdaterState({
      status: "available",
      availableVersion: info.version,
      releaseNotes: notes,
      progress: 0,
      message: `发现新版本 v${info.version}`,
    });
  });

  autoUpdater.on("update-not-available", () => {
    broadcastUpdaterState({
      status: "not-available",
      availableVersion: null,
      progress: 0,
      message: `当前已是最新版本 (v${app.getVersion()})`,
    });
  });

  autoUpdater.on("download-progress", (p) => {
    broadcastUpdaterState({
      status: "downloading",
      progress: Math.round(p.percent || 0),
      message: `正在下载更新 ${Math.round(p.percent || 0)}%`,
    });
  });

  autoUpdater.on("update-downloaded", (info) => {
    broadcastUpdaterState({
      status: "downloaded",
      availableVersion: info.version,
      progress: 100,
      message: `v${info.version} 已下载完成，点击重启即可完成升级`,
    });
  });

  autoUpdater.on("error", (err) => {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const isNoRelease =
      /No published versions on GitHub/i.test(rawMsg) ||
      /Cannot find latest\.yml/i.test(rawMsg) ||
      /\b404\b/.test(rawMsg);
    if (isNoRelease) {
      broadcastUpdaterState({
        status: "not-available",
        availableVersion: null,
        progress: 0,
        message: `当前已是最新版本 (v${app.getVersion()})`,
      });
      return;
    }
    broadcastUpdaterState({
      status: "error",
      message: rawMsg,
    });
  });
}

ipcMain.handle("updater:get-state", () => updaterState);

ipcMain.handle("updater:check", async () => {
  if (!autoUpdater || !app.isPackaged) {
    broadcastUpdaterState({
      status: "error",
      message: "开发模式不支持在线更新，请使用已安装的桌面客户端检查更新",
    });
    return updaterState;
  }
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : "检查更新失败";
    const isNoRelease =
      /No published versions on GitHub/i.test(rawMsg) ||
      /Cannot find latest\.yml/i.test(rawMsg) ||
      /\b404\b/.test(rawMsg);
    if (isNoRelease) {
      broadcastUpdaterState({
        status: "not-available",
        availableVersion: null,
        progress: 0,
        message: `当前已是最新版本 (v${app.getVersion()})`,
      });
    } else {
      broadcastUpdaterState({
        status: "error",
        message: rawMsg,
      });
    }
  }
  return updaterState;
});

ipcMain.handle("updater:download", async () => {
  if (!autoUpdater || !app.isPackaged) return updaterState;
  try {
    broadcastUpdaterState({
      status: "downloading",
      progress: 0,
      message: "正在开始下载更新包...",
    });
    await autoUpdater.downloadUpdate();
  } catch (err) {
    broadcastUpdaterState({
      status: "error",
      message: err instanceof Error ? err.message : "下载更新包失败",
    });
  }
  return updaterState;
});

ipcMain.handle("updater:install", () => {
  if (!autoUpdater || !app.isPackaged) return;
  stopNextServer();
  autoUpdater.quitAndInstall(false, true);
});

ipcMain.handle("window:set-theme", (_event, mode) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const isDark = mode === "dark";
  try {
    mainWindow.setBackgroundColor(isDark ? "#121512" : "#f4f3ee");
    if (typeof mainWindow.setTitleBarOverlay === "function") {
      mainWindow.setTitleBarOverlay({
        color: "#00000000",
        symbolColor: isDark ? "#e6ece1" : "#1c2218",
        height: 55,
      });
    }
  } catch {
    // Ignore platforms that do not support titleBarOverlay
  }
});

function findFreePort(startPort = 32100) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.on("error", () => {
      resolve(findFreePort(startPort + 1));
    });
    server.listen(startPort, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : startPort;
      server.close(() => resolve(port));
    });
  });
}

function waitForServer(port, timeoutMs = 25000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const ping = () => {
      const req = http.get(
        { hostname: "127.0.0.1", port, path: "/dashboard", timeout: 2000 },
        (res) => {
          res.resume();
          if (res.statusCode && res.statusCode < 500) {
            resolve();
          } else if (Date.now() - started > timeoutMs) {
            reject(new Error(`Server responded with ${res.statusCode}`));
          } else {
            setTimeout(ping, 250);
          }
        }
      );
      req.on("error", () => {
        if (Date.now() - started > timeoutMs) {
          reject(new Error("Timed out waiting for local server"));
        } else {
          setTimeout(ping, 250);
        }
      });
    };
    ping();
  });
}

function ensureUserDataDir() {
  const dataDir = path.join(app.getPath("userData"), "data");
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  // First-run convenience: migrate existing local workspace DB if present on this PC
  const targetDb = path.join(dataDir, "garmin-icu.db");
  if (!fs.existsSync(targetDb)) {
    const legacyDir = "E:\\garmin-icu-dashboard\\data";
    const legacyDb = path.join(legacyDir, "garmin-icu.db");
    const legacyKey = path.join(legacyDir, ".master.key");
    try {
      if (fs.existsSync(legacyDb)) {
        fs.copyFileSync(legacyDb, targetDb);
      }
      if (fs.existsSync(legacyKey)) {
        fs.copyFileSync(legacyKey, path.join(dataDir, ".master.key"));
      }
    } catch {
      // Ignore migration errors on other machines
    }
  }
  return dataDir;
}

function getStandaloneDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "standalone");
  }
  return path.join(__dirname, "..", "build-resources", "standalone");
}

function startNextServer(port, dataDir) {
  const standaloneDir = getStandaloneDir();
  const serverEntry = path.join(standaloneDir, "server.js");
  if (!fs.existsSync(serverEntry)) {
    throw new Error(`找不到服务入口文件：${serverEntry}`);
  }

  const child = spawn(process.execPath, [serverEntry], {
    cwd: standaloneDir,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      NODE_ENV: "production",
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      DATA_DIR: dataDir,
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  child.on("exit", (code) => {
    if (code && code !== 0) {
      console.error(`[server] exited with code ${code}`);
    }
  });

  return child;
}

function stopNextServer() {
  if (serverProcess && !serverProcess.killed) {
    try {
      serverProcess.kill();
    } catch {
      // ignore
    }
    serverProcess = null;
  }
}

function createWindow() {
  const iconPath = path.join(__dirname, "icon.ico");
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    title: "Garmin × Intervals.icu 统一训练与恢复看板",
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: "#f4f3ee",
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: "#00000000",
      symbolColor: "#1c2218",
      height: 55,
    },
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const splashHtml = `
    <!doctype html>
    <html lang="zh-CN">
      <head>
        <meta charset="utf-8" />
        <style>
          body {
            margin: 0; height: 100vh; display: flex; flex-direction: column;
            align-items: center; justify-content: center; gap: 14px;
            background: #f4f3ee; color: #1c2218;
            font-family: "Microsoft YaHei", "Segoe UI", sans-serif;
          }
          .logo {
            width: 56px; height: 56px; border-radius: 16px;
            background: linear-gradient(135deg, #5a9610, #396306);
            display: flex; align-items: center; justify-content: center;
            color: #fff; font-size: 24px; font-weight: 800;
            box-shadow: 0 10px 26px rgba(79,133,13,0.28);
          }
          .title { font-size: 16px; font-weight: 700; letter-spacing: 0.02em; }
          .sub { font-size: 12px; color: #5c6556; }
        </style>
      </head>
      <body>
        <div class="logo">G</div>
        <div class="title">Garmin × Intervals.icu 统一看板</div>
        <div class="sub">正在启动本地训练与生理数据引擎...</div>
      </body>
    </html>
  `;

  mainWindow.loadURL(
    `data:text/html;charset=utf-8,${encodeURIComponent(splashHtml)}`
  );
  mainWindow.once("ready-to-show", () => {
    if (mainWindow) mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(`http://127.0.0.1:${activePort}`)) {
      shell.openExternal(url);
      return { action: "deny" };
    }
    return { action: "allow" };
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  setupAutoUpdater();
  createWindow();
  try {
    const dataDir = ensureUserDataDir();
    activePort = await findFreePort(32100);
    serverProcess = startNextServer(activePort, dataDir);
    await waitForServer(activePort, 25000);
    if (mainWindow) {
      await mainWindow.loadURL(`http://127.0.0.1:${activePort}/dashboard`);
    }
    // Silent background update check 6s after launch in packaged desktop builds
    if (app.isPackaged && autoUpdater) {
      setTimeout(() => {
        autoUpdater.checkForUpdates().catch(() => {});
      }, 6000);
    }
  } catch (err) {
    dialog.showErrorBox(
      "启动失败",
      `本地服务未能正常启动：${err instanceof Error ? err.message : String(err)}`
    );
    app.quit();
  }
});

app.on("before-quit", () => {
  stopNextServer();
});

app.on("window-all-closed", () => {
  stopNextServer();
  if (process.platform !== "darwin") {
    app.quit();
  }
});
