import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const docsDir = path.join(rootDir, "docs");
const outDir = process.argv[2] || path.join(rootDir, ".tmp_holo_frames");
const desktopPreviewDir = process.argv[3] || "";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
};

function findBrowserExecutable() {
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("No Chrome or Edge executable found.");
}

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || "/").split("?")[0];
      const rel = urlPath === "/" ? "/index.html" : urlPath;
      const abs = path.normalize(path.join(docsDir, rel));
      if (!abs.startsWith(docsDir) || !fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(abs).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
      fs.createReadStream(abs).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
  }

  connect() {
    return new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve);
      this.ws.addEventListener("error", reject);
      this.ws.addEventListener("message", (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) rej(new Error(msg.error.message));
          else res(msg.result);
        } else if (msg.method) {
          this.events.push(msg);
        }
      });
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    this.ws.close();
  }
}

async function waitForDebuggerUrl(port, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      const page = list.find((item) => item.type === "page" && item.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      // Browser still starting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Timed out waiting for headless browser DevTools target.");
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const userDataDir = path.join(outDir, "_chrome_profile");
  fs.mkdirSync(userDataDir, { recursive: true });

  const { server, port } = await startStaticServer();
  const cdpPort = 9244;
  const browserExe = findBrowserExecutable();

  const browser = spawn(
    browserExe,
    [
      "--headless=new",
      "--disable-gpu-sandbox",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--no-first-run",
      "--no-default-browser-check",
      `--user-data-dir=${userDataDir}`,
      `--remote-debugging-port=${cdpPort}`,
      "--window-size=320,420",
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  try {
    const wsUrl = await waitForDebuggerUrl(cdpPort);
    const cdp = new CDPClient(wsUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 300,
      height: 396,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const targetUrl = `http://127.0.0.1:${port}/index.html?embed=1`;
    await cdp.send("Page.navigate", { url: targetUrl });

    // Wait for Three.js + FACE_CLOUD initialization
    let ready = false;
    for (let i = 0; i < 60; i++) {
      const evalRes = await cdp.send("Runtime.evaluate", {
        expression: "Boolean(window.__HOLO_DEBUG__ && window.__HOLO_DEBUG__.getCount() > 0)",
        returnByValue: true,
      });
      if (evalRes?.result?.value) {
        ready = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!ready) throw new Error("HologramEngine did not initialize in headless WebGL.");

    // Report any JS exceptions if present
    const exceptions = cdp.events.filter((e) => e.method === "Runtime.exceptionThrown");
    if (exceptions.length > 0) {
      throw new Error(`Browser runtime error: ${JSON.stringify(exceptions[0])}`);
    }

    // Capture 72 frames across the full 22.5s 5-phase lifecycle
    const totalFrames = 72;
    const cycleTotal = 22.5;
    for (let i = 0; i < totalFrames; i++) {
      const cycleT = (i / totalFrames) * cycleTotal;
      await cdp.send("Runtime.evaluate", {
        expression: `window.__HOLO_DEBUG__.setFrame(${cycleT.toFixed(3)}, ${cycleT.toFixed(3)})`,
      });
      // Give Chromium a moment to present the rendered WebGL frame
      await cdp.send("Runtime.evaluate", {
        expression: "new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))",
        awaitPromise: true,
      });
      const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
      const fname = path.join(outDir, `frame_${String(i).padStart(3, "0")}.png`);
      fs.writeFileSync(fname, Buffer.from(shot.data, "base64"));
    }
    console.log(`Captured ${totalFrames} WebGL frames -> ${outDir}`);

    // Optional full-HUD desktop capture for visual verification
    if (desktopPreviewDir) {
      fs.mkdirSync(desktopPreviewDir, { recursive: true });
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1280,
        height: 760,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/index.html` });
      await new Promise((r) => setTimeout(r, 900));
      for (const [tag, cyc] of [
        ["phase1_void", 1.2],
        ["phase2_attract", 5.2],
        ["phase3_reconstruct", 8.5],
        ["phase4_front", 9.8],
        ["phase4_side", 12.1],
        ["phase5_dissolve", 19.8],
      ]) {
        await cdp.send("Runtime.evaluate", {
          expression: `window.__HOLO_DEBUG__.setFrame(${cyc}, ${cyc})`,
        });
        await cdp.send("Runtime.evaluate", {
          expression: "new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))",
          awaitPromise: true,
        });
        const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(path.join(desktopPreviewDir, `${tag}.png`), Buffer.from(shot.data, "base64"));
      }
      console.log(`Saved desktop HUD inspection captures -> ${desktopPreviewDir}`);
    }

    cdp.close();
  } finally {
    browser.kill();
    server.close();
    await new Promise((r) => setTimeout(r, 400));
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // Ignore transient Windows file lock on headless profile cleanup
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
