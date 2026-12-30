#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
});

const DEFAULT_ROUTES = ['/'];
const DEFAULT_VIEWPORTS = ['1440x900', '390x844'];
const DEFAULT_TIMEOUT_MS = 15000;
export const TOOL_VERSION = '2.8.0';

export function formatUsage() {
  return [
    `arabic-rtl-qa v${TOOL_VERSION} — Standalone Arabic RTL & headless browser QA CLI`,
    '',
    'Usage:',
    '  arabic-rtl-qa --dir <static-root> [options]',
    '  arabic-rtl-qa --url <http://...>  [options]',
    '  node workflow/browser-qa.mjs --dir <static-root> --arabic-rtl',
    '',
    'Options:',
    '  --dir <path>                 Serve static build directory locally on ephemeral port',
    '  --url <http(s)://...>        Inspect an already-running local or staging URL',
    '  --arabic-rtl                 Enforce Arabic RTL layout checks (alias for --expect-rtl)',
    '  --expect-rtl[=true|false]    Assert dir="rtl" and zero RTL layout/overflow defects',
    '  --routes <r1,r2,...>         Comma-separated routes (default: /)',
    '  --viewports <WxH,...>        Comma-separated viewports (default: 1440x900,390x844)',
    '  --click <selector>           Click selector before asserting (repeatable)',
    '  --assert-selector <sel>      Assert selector exists and is visible (repeatable)',
    '  --assert-text <text>         Assert rendered text substring (repeatable)',
    '  --ignore-url-pattern <regex> Ignore matching console/network URLs (repeatable)',
    '  --browser <path>             Explicit Chromium/Chrome/Edge executable path',
    '  --timeout-ms <ms>            Per-navigation timeout in ms (default: 15000)',
    '  --json                       Emit structured JSON report to stdout',
    '  --cleanup-orphans            Reap dead-owner opencode-browser-qa processes & temp dirs',
    '  --no-sandbox                 Pass --no-sandbox to Chromium',
    '  --version, -v                Print tool version and exit',
    '  --help, -h                   Print this help message and exit',
  ].join('\n');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseViewport(spec) {
  const trimmed = String(spec || '').trim();
  const match = /^(\d+)x(\d+)$/i.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid viewport "${spec}". Expected "<width>x<height>", e.g. "1440x900".`);
  }
  const width = Number.parseInt(match[1], 10);
  const height = Number.parseInt(match[2], 10);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`Invalid viewport dimensions "${spec}". Width and height must be positive integers.`);
  }
  return { width, height, label: `${width}x${height}` };
}

export function parseCliArgs(argv) {
  const args = Array.isArray(argv) ? argv : [];
  const opts = {
    url: null,
    dir: null,
    browser: null,
    routes: [...DEFAULT_ROUTES],
    viewports: DEFAULT_VIEWPORTS.map(parseViewport),
    expectRtl: false,
    arabicRtl: false,
    help: false,
    version: false,
    clicks: [],
    assertSelectors: [],
    assertTexts: [],
    ignoreUrlPatterns: [],
    timeoutMs: DEFAULT_TIMEOUT_MS,
    json: false,
    cleanupOrphans: false,
    noSandbox: false,
  };

  let routesProvided = false;
  let viewportsProvided = false;

  const takeValue = (idx, flag, inlineValue) => {
    if (inlineValue !== undefined) {
      return { value: inlineValue, nextIndex: idx };
    }
    const next = args[idx + 1];
    if (next === undefined) {
      throw new Error(`Missing value for ${flag}`);
    }
    return { value: next, nextIndex: idx + 1 };
  };

  for (let i = 0; i < args.length; i++) {
    const raw = args[i];
    if (raw === '-h' || raw === '--help') {
      opts.help = true;
      return opts;
    }
    if (raw === '-v' || raw === '--version') {
      opts.version = true;
      continue;
    }
    if (!raw.startsWith('--')) {
      throw new Error(`Unexpected positional argument: ${raw}`);
    }
    const eqIdx = raw.indexOf('=');
    const flag = eqIdx === -1 ? raw : raw.slice(0, eqIdx);
    const inlineValue = eqIdx === -1 ? undefined : raw.slice(eqIdx + 1);

    switch (flag) {
      case '--url': {
        const res = takeValue(i, flag, inlineValue);
        opts.url = res.value;
        i = res.nextIndex;
        break;
      }
      case '--dir': {
        const res = takeValue(i, flag, inlineValue);
        opts.dir = res.value;
        i = res.nextIndex;
        break;
      }
      case '--browser': {
        const res = takeValue(i, flag, inlineValue);
        opts.browser = res.value;
        i = res.nextIndex;
        break;
      }
      case '--routes': {
        const res = takeValue(i, flag, inlineValue);
        const parsed = res.value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (parsed.length === 0) {
          throw new Error('--routes must contain at least one route.');
        }
        opts.routes = parsed;
        routesProvided = true;
        i = res.nextIndex;
        break;
      }
      case '--viewports': {
        const res = takeValue(i, flag, inlineValue);
        const parsed = res.value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .map(parseViewport);
        if (parsed.length === 0) {
          throw new Error('--viewports must contain at least one viewport.');
        }
        opts.viewports = parsed;
        viewportsProvided = true;
        i = res.nextIndex;
        break;
      }
      case '--expect-rtl': {
        if (inlineValue !== undefined) {
          opts.expectRtl = inlineValue !== 'false' && inlineValue !== '0';
        } else {
          opts.expectRtl = true;
        }
        break;
      }
      case '--arabic-rtl': {
        const enabled = inlineValue === undefined ? true : inlineValue !== 'false' && inlineValue !== '0';
        opts.arabicRtl = enabled;
        if (enabled) {
          opts.expectRtl = true;
        }
        break;
      }
      case '--click': {
        const res = takeValue(i, flag, inlineValue);
        if (!res.value) throw new Error('--click requires a non-empty selector.');
        opts.clicks.push(res.value);
        i = res.nextIndex;
        break;
      }
      case '--assert-selector': {
        const res = takeValue(i, flag, inlineValue);
        if (!res.value) throw new Error('--assert-selector requires a non-empty selector.');
        opts.assertSelectors.push(res.value);
        i = res.nextIndex;
        break;
      }
      case '--assert-text': {
        const res = takeValue(i, flag, inlineValue);
        if (!res.value) throw new Error('--assert-text requires a non-empty substring.');
        opts.assertTexts.push(res.value);
        i = res.nextIndex;
        break;
      }
      case '--ignore-url-pattern': {
        const res = takeValue(i, flag, inlineValue);
        if (!res.value) throw new Error('--ignore-url-pattern requires a non-empty regex.');
        try {
          new RegExp(res.value);
        } catch (err) {
          throw new Error(`Invalid regex for --ignore-url-pattern "${res.value}": ${err.message}`);
        }
        opts.ignoreUrlPatterns.push(res.value);
        i = res.nextIndex;
        break;
      }
      case '--timeout-ms': {
        const res = takeValue(i, flag, inlineValue);
        const ms = Number.parseInt(res.value, 10);
        if (!Number.isFinite(ms) || ms <= 0 || String(ms) !== String(res.value).trim()) {
          throw new Error(`Invalid --timeout-ms "${res.value}". Expected positive integer.`);
        }
        opts.timeoutMs = ms;
        i = res.nextIndex;
        break;
      }
      case '--json': {
        opts.json = inlineValue === undefined ? true : inlineValue !== 'false' && inlineValue !== '0';
        break;
      }
      case '--cleanup-orphans': {
        opts.cleanupOrphans = inlineValue === undefined ? true : inlineValue !== 'false' && inlineValue !== '0';
        break;
      }
      case '--no-sandbox': {
        opts.noSandbox = inlineValue === undefined ? true : inlineValue !== 'false' && inlineValue !== '0';
        break;
      }
      default:
        throw new Error(`Unknown CLI flag: ${flag}`);
    }
  }

  if (opts.help || opts.version || opts.cleanupOrphans) {
    return opts;
  }

  if (Boolean(opts.url) === Boolean(opts.dir)) {
    throw new Error('Specify exactly one of --url <http://...> or --dir <static-root>.');
  }

  if (opts.url) {
    let parsedUrl;
    try {
      parsedUrl = new URL(opts.url);
    } catch {
      throw new Error(`Invalid --url "${opts.url}".`);
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new Error(`--url must use http: or https: protocol (got ${parsedUrl.protocol}).`);
    }
  }

  if (!routesProvided) {
    opts.routes = [...DEFAULT_ROUTES];
  }
  if (!viewportsProvided) {
    opts.viewports = DEFAULT_VIEWPORTS.map(parseViewport);
  }

  return opts;
}

function isExecutableFile(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    if (process.platform !== 'win32') {
      fs.accessSync(filePath, fs.constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

function findPlaywrightChromium(platform = process.platform) {
  const candidates = [];
  if (platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const pwRoot = path.join(localAppData, 'ms-playwright');
    if (fs.existsSync(pwRoot)) {
      let entries = [];
      try {
        entries = fs.readdirSync(pwRoot, { withFileTypes: true });
      } catch {
        entries = [];
      }
      const dirs = entries
        .filter((e) => e.isDirectory() && e.name.startsWith('chromium-'))
        .map((e) => e.name)
        .sort()
        .reverse();
      for (const dirName of dirs) {
        const base = path.join(pwRoot, dirName);
        let subEntries = [];
        try {
          subEntries = fs.readdirSync(base, { withFileTypes: true });
        } catch {
          subEntries = [];
        }
        for (const sub of subEntries) {
          if (sub.isDirectory() && sub.name.startsWith('chrome-win')) {
            candidates.push(path.join(base, sub.name, 'chrome.exe'));
          }
        }
      }
      const shellDirs = entries
        .filter((e) => e.isDirectory() && e.name.startsWith('chromium_headless_shell-'))
        .map((e) => e.name)
        .sort()
        .reverse();
      for (const dirName of shellDirs) {
        const base = path.join(pwRoot, dirName);
        let subEntries = [];
        try {
          subEntries = fs.readdirSync(base, { withFileTypes: true });
        } catch {
          subEntries = [];
        }
        for (const sub of subEntries) {
          if (sub.isDirectory() && sub.name.startsWith('chrome-headless-shell-win')) {
            candidates.push(path.join(base, sub.name, 'chrome-headless-shell.exe'));
          }
        }
      }
    }
  } else {
    const cacheRoots = [path.join(os.homedir(), '.cache', 'ms-playwright')];
    if (platform === 'darwin') {
      cacheRoots.push(path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'));
    }
    for (const pwRoot of cacheRoots) {
      if (!fs.existsSync(pwRoot)) continue;
      let entries = [];
      try {
        entries = fs.readdirSync(pwRoot, { withFileTypes: true });
      } catch {
        entries = [];
      }
      const dirs = entries
        .filter((e) => e.isDirectory() && e.name.startsWith('chromium-'))
        .map((e) => e.name)
        .sort()
        .reverse();
      for (const dirName of dirs) {
        const base = path.join(pwRoot, dirName);
        let subEntries = [];
        try {
          subEntries = fs.readdirSync(base, { withFileTypes: true });
        } catch {
          subEntries = [];
        }
        for (const sub of subEntries) {
          if (!sub.isDirectory()) continue;
          if (platform === 'darwin' && sub.name.startsWith('chrome-mac')) {
            candidates.push(
              path.join(base, sub.name, 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
              path.join(base, sub.name, 'Chromium.app', 'Contents', 'MacOS', 'Chromium')
            );
          } else if (sub.name.startsWith('chrome-linux')) {
            candidates.push(path.join(base, sub.name, 'chrome'));
          }
        }
      }
      const shellDirs = entries
        .filter((e) => e.isDirectory() && e.name.startsWith('chromium_headless_shell-'))
        .map((e) => e.name)
        .sort()
        .reverse();
      for (const dirName of shellDirs) {
        const base = path.join(pwRoot, dirName);
        let subEntries = [];
        try {
          subEntries = fs.readdirSync(base, { withFileTypes: true });
        } catch {
          subEntries = [];
        }
        for (const sub of subEntries) {
          if (!sub.isDirectory()) continue;
          if (sub.name.startsWith('chrome-headless-shell-')) {
            candidates.push(path.join(base, sub.name, 'chrome-headless-shell'));
          }
        }
      }
    }
  }
  return candidates;
}

export function discoverBrowserCandidates(cliBrowserPath = null) {
  if (cliBrowserPath) {
    const resolved = path.resolve(cliBrowserPath);
    if (isExecutableFile(resolved)) {
      return [resolved];
    }
    throw new Error(`Specified --browser binary not found or not executable: ${cliBrowserPath}`);
  }

  const found = [];
  const seen = new Set();
  const addIfUsable = (candidate) => {
    if (!candidate) return;
    const resolved = path.resolve(candidate);
    if (!isExecutableFile(resolved)) return;
    const real = resolveRealPathSafe(resolved);
    const key = process.platform === 'win32' ? real.toLowerCase() : real;
    if (seen.has(key)) return;
    seen.add(key);
    found.push(resolved);
  };

  const envCandidates = [process.env.OPENCODE_BROWSER_BIN, process.env.CHROME_PATH].filter(Boolean);
  for (const candidate of envCandidates) {
    addIfUsable(candidate);
  }

  const platform = process.platform;
  const standardPaths = [];

  if (platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    standardPaths.push(
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Chromium', 'Application', 'chrome.exe'),
      path.join(localAppData, 'Chromium', 'Application', 'chrome.exe')
    );
  } else if (platform === 'darwin') {
    standardPaths.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    );
  } else {
    standardPaths.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/microsoft-edge',
      '/snap/bin/chromium'
    );
  }

  standardPaths.push(...findPlaywrightChromium(platform));

  for (const candidate of standardPaths) {
    addIfUsable(candidate);
  }

  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const exeNames =
    platform === 'win32'
      ? ['chrome.exe', 'msedge.exe']
      : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'];
  for (const dir of pathDirs) {
    for (const exe of exeNames) {
      addIfUsable(path.join(dir, exe));
    }
  }

  if (found.length === 0) {
    throw new Error(
      'No Chrome, Edge, or Chromium browser binary found. Pass --browser <path> or set OPENCODE_BROWSER_BIN / CHROME_PATH.'
    );
  }
  return found;
}

export function discoverBrowserBinary(cliBrowserPath) {
  return discoverBrowserCandidates(cliBrowserPath)[0];
}

export function isPathInsideRoot(rootDir, targetPath) {
  const normalizedRoot = path.resolve(rootDir);
  const normalizedTarget = path.resolve(targetPath);
  const rel = path.relative(normalizedRoot, normalizedTarget);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export async function startStaticServer(rootDir) {
  if (!rootDir) {
    throw new Error('Static server rootDir is required.');
  }
  const absRoot = path.resolve(rootDir);
  if (!fs.existsSync(absRoot) || !fs.statSync(absRoot).isDirectory()) {
    throw new Error(`Static root directory does not exist or is not a directory: ${rootDir}`);
  }
  const realRoot = fs.realpathSync(absRoot);

  const server = http.createServer((req, res) => {
    try {
      const rawUrl = req.url || '/';
      if (rawUrl.includes('\0')) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      const rawPathOnly = rawUrl.split('?')[0].split('#')[0];
      let decodedPath;
      try {
        decodedPath = decodeURIComponent(rawPathOnly);
      } catch {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      if (decodedPath.includes('\0') || decodedPath.includes('\\')) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      const rawSegments = rawPathOnly.split('/');
      const decodedSegments = decodedPath.split('/');
      if (rawSegments.includes('..') || decodedSegments.includes('..')) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      const relSegments = decodedSegments.filter((seg) => seg.length > 0 && seg !== '.');
      let candidate = path.resolve(realRoot, ...relSegments);

      if (!isPathInsideRoot(realRoot, candidate)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      if (!fs.existsSync(candidate)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const realCandidate = fs.realpathSync(candidate);
      if (!isPathInsideRoot(realRoot, realCandidate)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      let fileToServe = realCandidate;
      const stat = fs.statSync(fileToServe);
      if (stat.isDirectory()) {
        const indexCandidate = path.join(fileToServe, 'index.html');
        if (!fs.existsSync(indexCandidate)) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not Found');
          return;
        }
        const realIndex = fs.realpathSync(indexCandidate);
        if (!isPathInsideRoot(realRoot, realIndex) || !fs.statSync(realIndex).isFile()) {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Forbidden');
          return;
        }
        fileToServe = realIndex;
      } else if (!stat.isFile()) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      const ext = path.extname(fileToServe).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const body = fs.readFileSync(fileToServe);
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
      });
      res.end(body);
    } catch {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end('Internal Server Error');
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const url = `http://127.0.0.1:${port}`;

  const close = () =>
    new Promise((resolve) => {
      try {
        server.close(() => resolve());
        server.closeAllConnections?.();
      } catch {
        resolve();
      }
    });

  return { server, url, port, rootDir: realRoot, close };
}

function httpRequestJson(targetUrl, method = 'GET', timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const req = http.request(targetUrl, { method, timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode && res.statusCode >= 400) {
          const err = new Error(`HTTP ${res.statusCode} from ${targetUrl}: ${text}`);
          err.statusCode = res.statusCode;
          reject(err);
          return;
        }
        try {
          resolve(JSON.parse(text));
        } catch (err) {
          reject(new Error(`Invalid JSON from ${targetUrl}: ${err.message}`));
        }
      });
    });
    req.on('timeout', () => {
      req.destroy(new Error(`Request timeout (${timeoutMs}ms) for ${targetUrl}`));
    });
    req.on('error', reject);
    req.end();
  });
}

class CdpClient {
  constructor(wsUrl, timeoutMs) {
    this.wsUrl = wsUrl;
    this.defaultTimeoutMs = timeoutMs;
    this.nextId = 1;
    this.pending = new Map();
    this.eventHandlers = new Map();
    this.ws = null;
    this.closed = false;
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      const timer = setTimeout(() => {
        reject(new Error(`Timed out connecting to CDP WebSocket (${this.defaultTimeoutMs}ms)`));
      }, this.defaultTimeoutMs);

      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      });

      ws.addEventListener('error', (event) => {
        clearTimeout(timer);
        const err = event?.error || new Error('CDP WebSocket error');
        this.rejectAllPending(err);
        reject(err);
      });

      ws.addEventListener('close', () => {
        this.closed = true;
        this.rejectAllPending(new Error('CDP WebSocket closed'));
      });

      ws.addEventListener('message', (event) => {
        let msg;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (typeof msg.id === 'number') {
          const entry = this.pending.get(msg.id);
          if (entry) {
            this.pending.delete(msg.id);
            clearTimeout(entry.timer);
            if (msg.error) {
              entry.reject(new Error(`CDP error (${entry.method}): ${msg.error.message || JSON.stringify(msg.error)}`));
            } else {
              entry.resolve(msg.result || {});
            }
          }
        } else if (msg.method) {
          const handlers = this.eventHandlers.get(msg.method);
          if (handlers) {
            for (const fn of [...handlers]) {
              try {
                fn(msg.params || {});
              } catch {
                // Ignore handler errors to avoid breaking message dispatch.
              }
            }
          }
        }
      });
    });
  }

  rejectAllPending(err) {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(err);
      this.pending.delete(id);
    }
  }

  on(method, handler) {
    if (!this.eventHandlers.has(method)) {
      this.eventHandlers.set(method, new Set());
    }
    this.eventHandlers.get(method).add(handler);
    return () => {
      this.eventHandlers.get(method)?.delete(handler);
    };
  }

  send(method, params = {}, timeoutMs = this.defaultTimeoutMs) {
    if (!this.ws || this.closed || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`Cannot send CDP command "${method}": WebSocket is not open`));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP command "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, { method, resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    this.closed = true;
    this.rejectAllPending(new Error('CDP client closed'));
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
    }
  }
}

function readDevToolsActivePort(userDataDir) {
  const portFile = path.join(userDataDir, 'DevToolsActivePort');
  if (!fs.existsSync(portFile)) return null;
  try {
    const raw = fs.readFileSync(portFile, 'utf8').trim();
    const lines = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (lines.length < 2) return null;
    const port = Number.parseInt(lines[0], 10);
    if (!Number.isFinite(port) || port <= 0) return null;
    return { port, wsPath: lines[1], wsUrl: `ws://127.0.0.1:${port}${lines[1]}` };
  } catch {
    return null;
  }
}

const activeBrowserHandles = new Set();
let signalHandlersInstalled = false;

function isPidAliveLocal(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildBrowserLaunchArgs(
  userDataDir,
  headlessFlag,
  { noSandbox = false, platform = process.platform } = {}
) {
  const args = [
    headlessFlag,
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--disable-background-networking',
    '--disable-sync',
    '--disable-crash-reporter',
    '--no-crash-upload',
    '--metrics-recording-only',
    '--mute-audio',
  ];
  if (platform === 'win32') {
    args.push('--do-not-de-elevate');
  }
  if (noSandbox) {
    args.push('--no-sandbox');
  }
  args.push('about:blank');
  return args;
}

export function matchesUserDataDirCommandLine(commandLine, userDataDir) {
  if (!commandLine || !userDataDir) return false;
  const cmdLower = String(commandLine).toLowerCase();
  if (!cmdLower.includes('--user-data-dir')) return false;

  const dirNorm = String(userDataDir).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const cmdNorm = cmdLower.replace(/\\/g, '/');
  if (dirNorm && cmdNorm.includes(dirNorm)) return true;

  const baseLower = path.win32.basename(String(userDataDir).replace(/\//g, '\\')).toLowerCase();
  if (/^opencode-browser-qa-[a-z0-9_-]{4,}$/i.test(baseLower)) {
    const boundaryRe = new RegExp(`(?:^|[\\\\/"'\\s=])${escapeRegExp(baseLower)}(?:$|[\\\\/"'\\s])`, 'i');
    if (boundaryRe.test(cmdLower)) return true;
  }
  return false;
}

function killPidTreeSync(pid, platform = process.platform) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return;
  if (platform === 'win32') {
    try {
      spawnSync('taskkill.exe', ['/T', '/F', '/PID', String(n)], {
        stdio: 'ignore',
        windowsHide: true,
        timeout: 5000,
      });
    } catch {
      try {
        process.kill(n, 'SIGKILL');
      } catch {
        // ignore
      }
    }
    return;
  }
  try {
    process.kill(-n, 'SIGKILL');
  } catch {
    try {
      process.kill(n, 'SIGKILL');
    } catch {
      // ignore
    }
  }
}

function killBrowsersByUserDataDirSync(userDataDir, platform = process.platform) {
  if (!userDataDir) return [];
  const killedPids = [];
  if (platform === 'win32') {
    const baseName = path.win32.basename(String(userDataDir).replace(/\//g, '\\'));
    const psScript = [
      "$dirNorm = ($env:OCF_TARGET_USER_DATA_DIR -replace '\\\\','/').TrimEnd('/').ToLowerInvariant()",
      "$base = $env:OCF_TARGET_BASENAME.ToLowerInvariant()",
      "$hasQaBase = $base -match '^opencode-browser-qa-[a-z0-9_-]{4,}$'",
      "$names = @('chrome.exe','msedge.exe','chrome-headless-shell.exe','chromium.exe')",
      "$procs = Get-CimInstance Win32_Process | Where-Object { ($names -contains $_.Name.ToLowerInvariant()) -and $_.CommandLine -and ($_.CommandLine.ToLowerInvariant().Contains('--user-data-dir')) }",
      "$pids = @()",
      "foreach ($p in $procs) {",
      "  $cl = $p.CommandLine.ToLowerInvariant()",
      "  $clNorm = $cl -replace '\\\\','/'",
      "  $hit = ($dirNorm -and $clNorm.Contains($dirNorm))",
      "  if (-not $hit -and $hasQaBase) {",
      "    $pat = '(?:^|[\\\\/\"''\\s=])' + [regex]::Escape($base) + '(?:$|[\\\\/\"''\\s])'",
      "    $hit = ($cl -match $pat)",
      "  }",
      "  if ($hit) {",
      "    $pids += [int]$p.ProcessId",
      "    Start-Process -FilePath 'taskkill.exe' -ArgumentList @('/T','/F','/PID', [string]$p.ProcessId) -NoNewWindow -Wait -ErrorAction SilentlyContinue | Out-Null",
      "  }",
      "}",
      "if ($pids.Count -gt 0) { Write-Output ($pids -join ',') }",
    ].join('; ');
    try {
      const res = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
        env: { ...process.env, OCF_TARGET_USER_DATA_DIR: String(userDataDir), OCF_TARGET_BASENAME: baseName },
        encoding: 'utf8',
        windowsHide: true,
        timeout: 15000,
      });
      if (res.status === 0 && res.stdout) {
        for (const tok of String(res.stdout).trim().split(',')) {
          const id = Number.parseInt(tok.trim(), 10);
          if (Number.isInteger(id) && id > 0) killedPids.push(id);
        }
      }
    } catch {
      // best-effort sweep
    }
    return killedPids;
  }

  try {
    const res = spawnSync('ps', ['-eo', 'pid=,comm=,args='], { encoding: 'utf8', timeout: 5000 });
    if (res.status === 0 && res.stdout) {
      for (const line of String(res.stdout).split(/\r?\n/)) {
        const m = /^\s*(\d+)\s+(\S+)\s+(.*)$/.exec(line);
        if (!m) continue;
        const pid = Number.parseInt(m[1], 10);
        const comm = m[2].toLowerCase();
        const cmdArgs = m[3];
        if (!/(?:chrome|chromium|msedge|headless_shell)/.test(comm)) continue;
        if (!matchesUserDataDirCommandLine(cmdArgs, userDataDir)) continue;
        try {
          process.kill(pid, 'SIGKILL');
          killedPids.push(pid);
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // best-effort sweep
  }
  return killedPids;
}

function cleanupAllActiveBrowsersSync() {
  for (const handle of [...activeBrowserHandles]) {
    try {
      if (handle.child && handle.child.pid) {
        killPidTreeSync(handle.child.pid);
      }
      if (handle.userDataDir) {
        killBrowsersByUserDataDirSync(handle.userDataDir);
      }
    } catch {
      // ignore during shutdown
    } finally {
      activeBrowserHandles.delete(handle);
    }
  }
}

function installSignalHandlersOnce() {
  if (signalHandlersInstalled) return;
  signalHandlersInstalled = true;
  const signals = process.platform === 'win32' ? ['SIGINT', 'SIGTERM', 'SIGBREAK'] : ['SIGINT', 'SIGTERM'];
  for (const sig of signals) {
    process.once(sig, () => {
      cleanupAllActiveBrowsersSync();
      process.exit(130);
    });
  }
  process.once('exit', () => {
    cleanupAllActiveBrowsersSync();
  });
}

export function shouldReapOrphanUserDataDir(
  dirPath,
  { isPidAliveFn = isPidAliveLocal, nowMs = Date.now(), legacyGraceMs = 60_000 } = {}
) {
  if (!dirPath || !fs.existsSync(dirPath)) return true;
  const ownerFile = path.join(dirPath, '.owner.pid');
  try {
    if (fs.existsSync(ownerFile)) {
      const raw = fs.readFileSync(ownerFile, 'utf8').trim();
      const ownerPid = Number.parseInt(raw, 10);
      if (Number.isInteger(ownerPid) && ownerPid > 0) {
        return !isPidAliveFn(ownerPid);
      }
    }
  } catch {
    // fall through to mtime grace
  }
  try {
    const stat = fs.statSync(dirPath);
    return nowMs - stat.mtimeMs >= legacyGraceMs;
  } catch {
    return true;
  }
}

function extractBrowserQaDirFromCmd(commandLine, tmpDir) {
  const m = /--user-data-dir=(?:"([^"]+)"|'([^']+)'|(\S+))/i.exec(String(commandLine || ''));
  if (!m) return null;
  const raw = m[1] || m[2] || m[3] || '';
  if (!/opencode-browser-qa-[a-z0-9_-]{4,}/i.test(raw)) return null;
  const baseMatch = /(opencode-browser-qa-[a-z0-9_-]{4,})/i.exec(raw);
  if (tmpDir && baseMatch) {
    const joined = path.join(tmpDir, baseMatch[1]);
    if (fs.existsSync(joined)) return joined;
  }
  return raw;
}

export function cleanupOrphanedBrowserQaProcesses({
  tmpDir = os.tmpdir(),
  isPidAliveFn = isPidAliveLocal,
  nowMs = Date.now(),
  legacyGraceMs = 60_000,
} = {}) {
  const killedPids = [];
  const removedDirs = [];
  const seenPids = new Set();

  if (process.platform === 'win32') {
    const psScript = [
      "$names = @('chrome.exe','msedge.exe','chrome-headless-shell.exe','chromium.exe')",
      "$procs = @(Get-CimInstance Win32_Process | Where-Object { ($names -contains $_.Name.ToLowerInvariant()) -and $_.CommandLine -and $_.CommandLine.ToLowerInvariant().Contains('--user-data-dir') -and $_.CommandLine.ToLowerInvariant().Contains('opencode-browser-qa-') } | Select-Object ProcessId, CommandLine)",
      "if ($procs.Count -gt 0) { $procs | ConvertTo-Json -Compress }",
    ].join('; ');
    try {
      const res = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 15000,
      });
      if (res.status === 0 && res.stdout && res.stdout.trim()) {
        const parsed = JSON.parse(res.stdout.trim());
        const list = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of list) {
          const pid = Number(item && item.ProcessId);
          const cmd = String((item && item.CommandLine) || '');
          if (!Number.isInteger(pid) || pid <= 0 || seenPids.has(pid)) continue;
          const dir = extractBrowserQaDirFromCmd(cmd, tmpDir);
          if (!dir || shouldReapOrphanUserDataDir(dir, { isPidAliveFn, nowMs, legacyGraceMs })) {
            killPidTreeSync(pid, 'win32');
            seenPids.add(pid);
            killedPids.push(pid);
          }
        }
      }
    } catch {
      // best-effort orphan process scan
    }
  } else {
    try {
      const res = spawnSync('ps', ['-eo', 'pid=,comm=,args='], { encoding: 'utf8', timeout: 5000 });
      if (res.status === 0 && res.stdout) {
        for (const line of String(res.stdout).split(/\r?\n/)) {
          const m = /^\s*(\d+)\s+(\S+)\s+(.*)$/.exec(line);
          if (!m) continue;
          const pid = Number.parseInt(m[1], 10);
          const comm = m[2].toLowerCase();
          const cmdArgs = m[3];
          if (!/(?:chrome|chromium|msedge|headless_shell)/.test(comm)) continue;
          if (!cmdArgs.includes('--user-data-dir') || !/opencode-browser-qa-/i.test(cmdArgs)) continue;
          if (seenPids.has(pid)) continue;
          const dir = extractBrowserQaDirFromCmd(cmdArgs, tmpDir);
          if (!dir || shouldReapOrphanUserDataDir(dir, { isPidAliveFn, nowMs, legacyGraceMs })) {
            killPidTreeSync(pid, process.platform);
            seenPids.add(pid);
            killedPids.push(pid);
          }
        }
      }
    } catch {
      // best-effort orphan process scan
    }
  }

  try {
    if (tmpDir && fs.existsSync(tmpDir)) {
      for (const entry of fs.readdirSync(tmpDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || !entry.name.startsWith('opencode-browser-qa-')) continue;
        const fullDir = path.join(tmpDir, entry.name);
        if (!shouldReapOrphanUserDataDir(fullDir, { isPidAliveFn, nowMs, legacyGraceMs })) continue;
        try {
          fs.rmSync(fullDir, { recursive: true, force: true });
          if (!fs.existsSync(fullDir)) removedDirs.push(fullDir);
        } catch {
          // locked by external process; ignore
        }
      }
    }
  } catch {
    // best-effort temp dir scan
  }

  return { killedPids, removedDirs };
}

export async function killProcessTree(child, userDataDir = null, deps = {}) {
  const platform = deps.platform || process.platform;
  const killPidTreeFn = deps.killPidTree || ((pid) => killPidTreeSync(pid, platform));
  const killByDirFn = deps.killByUserDataDir || ((dir) => killBrowsersByUserDataDirSync(dir, platform));

  if (child && child.pid) {
    if (platform === 'win32') {
      try {
        killPidTreeFn(child.pid);
      } catch {
        try {
          child.kill?.('SIGKILL');
        } catch {
          // ignore
        }
      }
    } else if (deps.killPidTree) {
      killPidTreeFn(child.pid);
    } else {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        try {
          child.kill?.('SIGTERM');
        } catch {
          // ignore
        }
      }
      await sleep(250);
      if (child.exitCode === null) {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          try {
            child.kill?.('SIGKILL');
          } catch {
            // ignore
          }
        }
      }
    }
  }

  // Always sweep by userDataDir even if the launcher exited prematurely (e.g., Windows Chrome re-launch fork)
  if (userDataDir) {
    try {
      killByDirFn(userDataDir);
    } catch {
      // best-effort
    }
  }

  for (const h of [...activeBrowserHandles]) {
    if ((child && h.child === child) || (userDataDir && h.userDataDir === userDataDir)) {
      activeBrowserHandles.delete(h);
    }
  }
}

async function removeDirWithRetry(dirPath) {
  if (!dirPath) return;
  for (let attempt = 0; attempt < 15; attempt++) {
    try {
      fs.rmSync(dirPath, { recursive: true, force: true });
      return;
    } catch {
      await sleep(120);
    }
  }
  try {
    fs.rmSync(dirPath, { recursive: true, force: true });
  } catch {
    // best-effort cleanup
  }
}

async function launchHeadlessBrowser(browserBin, userDataDir, headlessFlag, timeoutMs, noSandbox = false) {
  installSignalHandlersOnce();
  const args = buildBrowserLaunchArgs(userDataDir, headlessFlag, {
    noSandbox,
    platform: process.platform,
  });

  const child = spawn(browserBin, args, {
    stdio: ['ignore', 'ignore', 'pipe'],
    detached: process.platform !== 'win32',
    windowsHide: true,
  });
  activeBrowserHandles.add({ child, userDataDir });

  let stderrBuffer = '';
  let exitCode = null;
  let exitSignal = null;
  let exited = false;
  let spawnError = null;

  child.on('error', (err) => {
    spawnError = err;
  });
  child.stderr.on('data', (chunk) => {
    stderrBuffer += chunk.toString('utf8');
  });
  child.on('exit', (code, signal) => {
    exited = true;
    exitCode = code;
    exitSignal = signal;
  });

  const deadline = Date.now() + timeoutMs;
  let wsEndpoint = null;
  try {
    while (Date.now() < deadline) {
      if (spawnError) {
        throw new Error(`Failed to launch browser (${headlessFlag}): ${spawnError.message}`);
      }
      const match = /DevTools listening on (ws:\/\/[^\s]+)/i.exec(stderrBuffer);
      if (match) {
        const parsed = new URL(match[1]);
        wsEndpoint = { port: Number.parseInt(parsed.port, 10), wsUrl: match[1] };
        break;
      }
      const activePort = readDevToolsActivePort(userDataDir);
      if (activePort) {
        wsEndpoint = activePort;
        break;
      }
      if (exited) {
        throw new Error(
          `Browser exited prematurely (${headlessFlag}, code=${exitCode}, signal=${exitSignal}): ${stderrBuffer.slice(-600)}`
        );
      }
      await sleep(50);
    }

    if (!wsEndpoint) {
      throw new Error(`Timed out waiting for browser DevTools endpoint (${timeoutMs}ms). stderr: ${stderrBuffer.slice(-600)}`);
    }
  } catch (err) {
    await killProcessTree(child, userDataDir);
    throw err;
  }

  return { child, wsEndpoint, getStderr: () => stderrBuffer };
}

async function acquirePageWebSocketUrl(port, timeoutMs) {
  const baseHttp = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const list = await httpRequestJson(`${baseHttp}/json/list`, 'GET', 2000);
      if (Array.isArray(list)) {
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
      try {
        const created = await httpRequestJson(`${baseHttp}/json/new?about:blank`, 'PUT', 2000);
        if (created?.webSocketDebuggerUrl) return created.webSocketDebuggerUrl;
      } catch (err) {
        if (err?.statusCode === 405) {
          const created = await httpRequestJson(`${baseHttp}/json/new?about:blank`, 'GET', 2000);
          if (created?.webSocketDebuggerUrl) return created.webSocketDebuggerUrl;
        }
      }
    } catch {
      // retry until deadline
    }
    await sleep(75);
  }
  throw new Error(`Unable to acquire CDP page WebSocket target on port ${port}`);
}

function buildTargetUrl(baseUrl, route) {
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
  const normalizedRoute = route.startsWith('/') ? route : `/${route}`;
  return new URL(normalizedRoute, `${normalizedBase}/`).toString();
}

function shouldIgnoreUrl(url, compiledIgnoreRegexes) {
  if (!url) return false;
  for (const re of compiledIgnoreRegexes) {
    re.lastIndex = 0;
    if (re.test(url)) return true;
  }
  return false;
}

function formatRemoteObject(obj) {
  if (!obj) return '';
  if (Object.prototype.hasOwnProperty.call(obj, 'value')) {
    return typeof obj.value === 'string' ? obj.value : JSON.stringify(obj.value);
  }
  return obj.description || obj.type || '';
}

async function resetPageBlank(cdp) {
  let done = false;
  let resolveWait;
  const waited = new Promise((r) => {
    resolveWait = r;
  });
  const unsub = cdp.on('Page.loadEventFired', () => {
    if (!done) {
      done = true;
      resolveWait();
    }
  });
  try {
    await cdp.send('Page.navigate', { url: 'about:blank' }, 3000);
    await Promise.race([waited, sleep(500)]);
  } catch {
    // ignore reset errors
  } finally {
    done = true;
    unsub();
  }
}

async function runSingleCheck(cdp, targetUrl, viewport, options, compiledIgnoreRegexes) {
  await resetPageBlank(cdp);

  const check = {
    route: options.route,
    viewport: viewport.label,
    url: targetUrl,
    ok: true,
    rtlOk: options.expectRtl ? false : null,
    overflow: { overflow: false, scrollWidth: 0, innerWidth: viewport.width },
    consoleErrors: [],
    pageErrors: [],
    logErrors: [],
    networkFailures: [],
    httpErrors: [],
    brokenImages: [],
    unappliedUtilityClasses: [],
    mojibakeHits: [],
    interactionErrors: [],
    assertionErrors: [],
    errors: [],
  };

  let active = true;
  const requestUrls = new Map();
  let loadResolve = null;
  let loadReject = null;
  const loadPromise = new Promise((resolve, reject) => {
    loadResolve = resolve;
    loadReject = reject;
  });
  loadPromise.catch(() => {});
  const loadTimer = setTimeout(() => {
    loadReject(new Error(`Timed out waiting for page load (${options.timeoutMs}ms): ${targetUrl}`));
  }, options.timeoutMs);

  const unsubscribers = [
    cdp.on('Page.loadEventFired', () => {
      if (active) {
        clearTimeout(loadTimer);
        loadResolve();
      }
    }),
    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (!active || params.type !== 'error') return;
      const text = (params.args || []).map(formatRemoteObject).filter(Boolean).join(' ') || 'console.error';
      check.consoleErrors.push(text);
    }),
    cdp.on('Runtime.exceptionThrown', (params) => {
      if (!active) return;
      const details = params.exceptionDetails || {};
      const msg = details.exception?.description || details.text || 'Uncaught exception';
      check.pageErrors.push(msg);
    }),
    cdp.on('Log.entryAdded', (params) => {
      if (!active) return;
      const entry = params.entry || {};
      if (entry.level !== 'error') return;
      if (entry.url && shouldIgnoreUrl(entry.url, compiledIgnoreRegexes)) return;
      check.logErrors.push(entry.url ? `${entry.text} (${entry.url})` : entry.text || 'Browser log error');
    }),
    cdp.on('Network.requestWillBeSent', (params) => {
      if (!active) return;
      if (params.requestId && params.request?.url) {
        requestUrls.set(params.requestId, params.request.url);
      }
    }),
    cdp.on('Network.loadingFailed', (params) => {
      if (!active) return;
      const reqUrl = requestUrls.get(params.requestId) || '';
      if (reqUrl.startsWith('data:') || shouldIgnoreUrl(reqUrl, compiledIgnoreRegexes)) return;
      if (params.canceled) return;
      check.networkFailures.push({
        url: reqUrl,
        type: params.type || 'Other',
        errorText: params.errorText || 'loadingFailed',
        canceled: Boolean(params.canceled),
      });
    }),
    cdp.on('Network.responseReceived', (params) => {
      if (!active) return;
      const resp = params.response || {};
      const respUrl = resp.url || '';
      if (resp.status < 400) return;
      if (respUrl.startsWith('data:') || shouldIgnoreUrl(respUrl, compiledIgnoreRegexes)) return;
      check.httpErrors.push({
        url: respUrl,
        status: resp.status,
        statusText: resp.statusText || '',
        type: params.type || 'Other',
      });
    }),
  ];

  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const navResult = await cdp.send('Page.navigate', { url: targetUrl });
    if (navResult.errorText) {
      clearTimeout(loadTimer);
      loadReject(new Error(`Navigation failed (${navResult.errorText}): ${targetUrl}`));
    }
    await loadPromise;

    // Wait for fonts, pending images, and initial render settle.
    await cdp.send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        if (document.fonts && document.fonts.ready) {
          await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
        }
        const pendingImgs = Array.from(document.images || []).filter((img) => img.getAttribute('src') && !img.complete);
        if (pendingImgs.length > 0) {
          await Promise.race([
            Promise.all(pendingImgs.map((img) => new Promise((r) => {
              img.addEventListener('load', r, { once: true });
              img.addEventListener('error', r, { once: true });
            }))),
            new Promise((r) => setTimeout(r, 1500))
          ]);
        }
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`,
    });
    await sleep(150);

    // Click interactions (if any).
    for (const selector of options.clicks) {
      const clickPrep = await cdp.send('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          let el = null;
          try {
            el = document.querySelector(${JSON.stringify(selector)});
          } catch (err) {
            return { invalidSelector: true, error: err && err.message ? err.message : String(err) };
          }
          if (!el) return { found: false, visible: false };
          el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          const visible = rect.width > 0 && rect.height > 0 &&
            style.visibility !== 'hidden' &&
            style.display !== 'none' &&
            Number.parseFloat(style.opacity || '1') > 0;
          return {
            found: true,
            visible,
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2
          };
        })()`,
      });

      if (clickPrep?.exceptionDetails) {
        const details = clickPrep.exceptionDetails;
        const msg = details.exception?.description || details.text || 'Runtime.evaluate exception';
        check.interactionErrors.push(`Click preparation error (${selector}): ${msg}`);
        continue;
      }

      const info = clickPrep?.result?.value;
      if (!info || typeof info !== 'object' || Array.isArray(info)) {
        check.interactionErrors.push(`Click preparation returned missing or non-object result (${selector})`);
        continue;
      }

      if (info.invalidSelector) {
        check.interactionErrors.push(`Invalid click selector (${selector}): ${info.error || 'SyntaxError'}`);
      } else if (!info.found) {
        check.interactionErrors.push(`Click target not found: ${selector}`);
      } else if (!info.visible) {
        check.interactionErrors.push(`Click target not visible: ${selector}`);
      } else {
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: info.x, y: info.y });
        await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: info.x, y: info.y, button: 'left', clickCount: 1 });
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: info.x, y: info.y, button: 'left', clickCount: 1 });
        const settleBudget = Math.min(3000, options.timeoutMs);
        const settleDeadline = Date.now() + settleBudget;
        while (Date.now() < settleDeadline) {
          const pollRes = await cdp.send('Runtime.evaluate', {
            returnByValue: true,
            expression: `(() => {
              if (document.readyState !== 'complete') return { done: false };
              const sels = ${JSON.stringify(options.assertSelectors)};
              const texts = ${JSON.stringify(options.assertTexts)};
              for (const sel of sels) {
                try {
                  if (!document.querySelector(sel)) return { done: false };
                } catch {
                  return { done: true };
                }
              }
              const bodyText = document.body ? document.body.innerText : '';
              for (const txt of texts) {
                if (!bodyText.includes(txt)) return { done: false };
              }
              return { done: true };
            })()`,
          });
          if (pollRes?.exceptionDetails || pollRes?.result?.value?.done) {
            break;
          }
          await sleep(50);
        }
        const postClickRes = await cdp.send('Runtime.evaluate', {
          awaitPromise: true,
          returnByValue: true,
          expression: `new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`,
        });
        if (postClickRes?.exceptionDetails) {
          const details = postClickRes.exceptionDetails;
          const msg = details.exception?.description || details.text || 'Runtime.evaluate exception';
          check.interactionErrors.push(`Post-click settle error (${selector}): ${msg}`);
        }
      }
    }

    // Trigger off-screen lazy images and wait briefly before final DOM evaluation.
    await cdp.send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const imgs = Array.from(document.images || []);
        let scrolled = false;
        for (const img of imgs) {
          if (img.getAttribute('src') && img.loading === 'lazy' && !img.complete) {
            img.loading = 'eager';
            img.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
            scrolled = true;
          }
        }
        if (scrolled) {
          window.scrollTo(0, 0);
        }
        const pendingImgs = imgs.filter((img) => img.getAttribute('src') && !img.complete);
        if (pendingImgs.length > 0) {
          await Promise.race([
            Promise.all(pendingImgs.map((img) => new Promise((r) => {
              img.addEventListener('load', r, { once: true });
              img.addEventListener('error', r, { once: true });
            }))),
            new Promise((r) => setTimeout(r, 1500))
          ]);
        }
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`,
    });

    // Evaluate DOM checks & post-click (or direct) assertions.
    const evalRes = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const ignoreSources = ${JSON.stringify(options.ignoreUrlPatterns)};
        const ignoreRegexes = ignoreSources.map((p) => new RegExp(p));
        const isIgnored = (u) => Boolean(u) && ignoreRegexes.some((re) => { re.lastIndex = 0; return re.test(u); });

        const brokenImages = [];
        for (const img of Array.from(document.querySelectorAll('img'))) {
          const rawSrc = img.getAttribute('src');
          const resolvedSrc = img.currentSrc || img.src || '';
          if (isIgnored(resolvedSrc) || isIgnored(rawSrc || '')) continue;
          if (!rawSrc || (img.complete && img.naturalWidth === 0) || (!img.complete && img.loading !== 'lazy')) {
            brokenImages.push({ src: rawSrc || '', resolvedSrc, alt: img.getAttribute('alt') || '' });
          }
        }

        const scrollWidth = document.documentElement.scrollWidth;
        const innerWidth = window.innerWidth;
        const overflow = scrollWidth > innerWidth + 1;

        const expectRtl = ${JSON.stringify(options.expectRtl)};
        const dirAttr = document.documentElement.getAttribute('dir');
        const computedDir = getComputedStyle(document.documentElement).direction;
        const rtlOk = expectRtl ? (dirAttr === 'rtl' || computedDir === 'rtl') : null;

        const missingSelectors = [];
        const invalidSelectors = [];
        for (const sel of ${JSON.stringify(options.assertSelectors)}) {
          try {
            if (!document.querySelector(sel)) {
              missingSelectors.push(sel);
            }
          } catch (err) {
            invalidSelectors.push({ selector: sel, error: err && err.message ? err.message : String(err) });
          }
        }

        const bodyText = document.body ? document.body.innerText : '';
        const missingTexts = [];
        for (const txt of ${JSON.stringify(options.assertTexts)}) {
          if (!bodyText.includes(txt)) {
            missingTexts.push(txt);
          }
        }

        const unappliedUtilityClasses = [];
        const twUtilityRe = /^(?:items-|justify-|gap-|grid-cols-|space-[xy]-|p-\\d|px-\\d|py-\\d|mt-\\d|mb-\\d|mx-|rounded-(?:sm|md|lg|xl|2xl|3xl|full)$|bg-|text-(?:xs|sm|base|lg|xl|2xl|3xl|4xl|center|left|right)|(?:sm|md|lg|xl):)/;
        const classedEls = Array.from(document.querySelectorAll('body [class]')).slice(0, 300);
        for (const el of classedEls) {
          if (unappliedUtilityClasses.length >= 15) break;
          const clsList = Array.from(el.classList || []);
          if (clsList.includes('hidden')) continue;
          const hasTw = clsList.some((c) => twUtilityRe.test(c));
          if (!hasTw) continue;
          const cs = getComputedStyle(el);
          const disp = (cs.display || '').toLowerCase();
          if (disp === 'none') continue;
          const hasOverride = (re) => clsList.some((c) => re.test(c));
          let miss = null;
          if (clsList.includes('flex') && !disp.includes('flex')) {
            miss = { expected: 'display:flex', actual: disp };
          } else if (clsList.includes('grid') && !disp.includes('grid')) {
            miss = { expected: 'display:grid', actual: disp };
          } else if (clsList.some((c) => /^grid-cols-[2-9]\\d*$/.test(c)) && !hasOverride(/(?:^|:)grid-cols-1$/)) {
            const tracks = String(cs.gridTemplateColumns || '').trim().split(/\\s+/).filter(Boolean);
            if (!cs.gridTemplateColumns || cs.gridTemplateColumns === 'none' || tracks.length < 2) {
              miss = { expected: 'grid-cols>=2', actual: cs.gridTemplateColumns || 'none' };
            }
          } else if ((disp.includes('flex') || disp.includes('grid')) && clsList.some((c) => /^gap-[1-9]\\d*$/.test(c)) && !hasOverride(/(?:^|:)gap-0$/)) {
            const cg = cs.columnGap || 'normal';
            const rg = cs.rowGap || 'normal';
            if ((cg === 'normal' || parseFloat(cg) === 0) && (rg === 'normal' || parseFloat(rg) === 0)) {
              miss = { expected: 'gap>0', actual: rg + '/' + cg };
            }
          } else if (clsList.some((c) => /^p-[1-9]\\d*$/.test(c)) && !hasOverride(/(?:^|:)p-0$/)) {
            if (parseFloat(cs.paddingTop) === 0 && parseFloat(cs.paddingLeft) === 0) {
              miss = { expected: 'padding>0', actual: '0px' };
            }
          } else if (clsList.some((c) => /^px-[1-9]\\d*$/.test(c)) && !hasOverride(/(?:^|:)px-0$/)) {
            if (parseFloat(cs.paddingLeft) === 0 && parseFloat(cs.paddingRight) === 0) {
              miss = { expected: 'padding-x>0', actual: '0px' };
            }
          } else if (clsList.some((c) => /^py-[1-9]\\d*$/.test(c)) && !hasOverride(/(?:^|:)py-0$/)) {
            if (parseFloat(cs.paddingTop) === 0 && parseFloat(cs.paddingBottom) === 0) {
              miss = { expected: 'padding-y>0', actual: '0px' };
            }
          } else if (clsList.some((c) => /^rounded-(?:sm|md|lg|xl|2xl|3xl|full)$/.test(c)) && !hasOverride(/(?:^|:)rounded-none$/)) {
            if (parseFloat(cs.borderTopLeftRadius) === 0) {
              miss = { expected: 'border-radius>0', actual: '0px' };
            }
          }
          if (miss) {
            unappliedUtilityClasses.push({ tag: el.tagName.toLowerCase(), ...miss, sample: clsList.slice(0, 5).join(' ') });
          }
        }

        const mojibakeRe = /(?:\u00f0\u0178|\u00ef\u00bf\u00bd|(?:\u00d8[\u0080-\u00bf]|\u00d9[\u0080-\u00bf]){2,})/g;
        const mojibakeSet = new Set();
        for (const mm of bodyText.matchAll(mojibakeRe)) {
          if (mm[0]) mojibakeSet.add(mm[0].slice(0, 24));
          if (mojibakeSet.size >= 5) break;
        }

        return {
          brokenImages,
          overflow: { overflow, scrollWidth, innerWidth },
          rtlOk,
          dirAttr,
          computedDir,
          missingSelectors,
          invalidSelectors,
          missingTexts,
          unappliedUtilityClasses,
          mojibakeHits: Array.from(mojibakeSet)
        };
      })()`,
    });

    if (evalRes?.exceptionDetails) {
      const details = evalRes.exceptionDetails;
      const msg = details.exception?.description || details.text || 'DOM evaluation exception';
      throw new Error(`DOM evaluation failed: ${msg}`);
    }

    const dom = evalRes?.result?.value;
    if (!dom || typeof dom !== 'object' || Array.isArray(dom)) {
      throw new Error('DOM evaluation returned missing or non-object result');
    }

    check.brokenImages = Array.isArray(dom.brokenImages) ? dom.brokenImages : [];
    check.overflow = dom.overflow && typeof dom.overflow === 'object' ? dom.overflow : check.overflow;
    check.rtlOk = dom.rtlOk ?? check.rtlOk;
    check.unappliedUtilityClasses = Array.isArray(dom.unappliedUtilityClasses) ? dom.unappliedUtilityClasses : [];
    check.mojibakeHits = Array.isArray(dom.mojibakeHits) ? dom.mojibakeHits : [];

    for (const inv of Array.isArray(dom.invalidSelectors) ? dom.invalidSelectors : []) {
      check.assertionErrors.push(`Invalid selector (${inv.selector}): ${inv.error || 'SyntaxError'}`);
    }
    for (const sel of Array.isArray(dom.missingSelectors) ? dom.missingSelectors : []) {
      check.assertionErrors.push(`Missing selector: ${sel}`);
    }
    for (const txt of Array.isArray(dom.missingTexts) ? dom.missingTexts : []) {
      check.assertionErrors.push(`Missing text: ${txt}`);
    }
  } catch (err) {
    check.errors.push(err.message);
  } finally {
    clearTimeout(loadTimer);
    active = false;
    for (const unsub of unsubscribers) unsub();
  }

  if (check.overflow.overflow) {
    check.errors.push(`Horizontal overflow: scrollWidth (${check.overflow.scrollWidth}) > innerWidth (${check.overflow.innerWidth}) + 1`);
  }
  if (options.expectRtl && check.rtlOk !== true) {
    check.errors.push('RTL check failed: documentElement dir attribute and computed direction are not "rtl"');
  }
  for (const err of check.consoleErrors) check.errors.push(`Console error: ${err}`);
  for (const err of check.pageErrors) check.errors.push(`Uncaught page error: ${err}`);
  for (const err of check.logErrors) check.errors.push(`Browser log error: ${err}`);
  for (const nf of check.networkFailures) check.errors.push(`Network failure (${nf.errorText}): ${nf.url || nf.type}`);
  for (const he of check.httpErrors) check.errors.push(`HTTP ${he.status}: ${he.url}`);
  for (const bi of check.brokenImages) check.errors.push(`Broken image: ${bi.src || bi.resolvedSrc || '<missing src>'}`);
  if (check.unappliedUtilityClasses.length >= 3) {
    check.errors.push(`Unapplied CSS utility classes detected (${check.unappliedUtilityClasses.length} elements have Tailwind-style utility classes with unstyled computed layout/spacing/radius — install/import Tailwind CSS or replace with defined CSS classes)`);
  }
  if (check.mojibakeHits.length > 0) {
    check.errors.push(`Encoding corruption (mojibake) detected in rendered text (${check.mojibakeHits.slice(0, 3).join(', ')})`);
  }
  for (const ie of check.interactionErrors) check.errors.push(ie);
  for (const ae of check.assertionErrors) check.errors.push(ae);

  check.ok = check.errors.length === 0;
  return check;
}

export async function launchFirstWorkingBrowser(
  candidates,
  {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    noSandbox = false,
    launcher = launchHeadlessBrowser,
    killTreeFn = null,
    createTempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-browser-qa-')),
    removeTempDir = removeDirWithRetry,
  } = {}
) {
  const list = Array.isArray(candidates) ? candidates.filter(Boolean) : [];
  if (list.length === 0) {
    throw new Error(
      'No Chrome, Edge, or Chromium browser binary found. Pass --browser <path> or set OPENCODE_BROWSER_BIN / CHROME_PATH.'
    );
  }
  const errors = [];
  for (const candidate of list) {
    const isHeadlessShell = /(?:^|[\\/])chrome-headless-shell(?:\.exe)?$/i.test(candidate);
    const flags = isHeadlessShell ? ['--headless'] : ['--headless=new', '--headless'];
    for (const headlessFlag of flags) {
      const userDataDir = createTempDir();
      try {
        if (userDataDir && fs.existsSync(userDataDir)) {
          fs.writeFileSync(path.join(userDataDir, '.owner.pid'), String(process.pid), 'utf8');
        }
      } catch {
        // ignore if test mock returns virtual path
      }
      try {
        const launched = await launcher(candidate, userDataDir, headlessFlag, timeoutMs, noSandbox);
        return { browserBin: candidate, launched, tempUserDataDir: userDataDir };
      } catch (err) {
        errors.push(`${candidate} (${headlessFlag}): ${err && err.message ? err.message : String(err)}`);
        const cleanupFn = killTreeFn || (launcher === launchHeadlessBrowser ? killProcessTree : null);
        if (cleanupFn) {
          await cleanupFn(null, userDataDir);
        }
        await removeTempDir(userDataDir);
      }
    }
  }
  throw new Error(`All browser candidates failed to launch:\n- ${errors.join('\n- ')}`);
}

export async function runBrowserQa(rawOptions) {
  const opts = {
    url: rawOptions?.url || null,
    dir: rawOptions?.dir || null,
    browser: rawOptions?.browser || null,
    routes: Array.isArray(rawOptions?.routes) && rawOptions.routes.length > 0 ? rawOptions.routes : [...DEFAULT_ROUTES],
    viewports:
      Array.isArray(rawOptions?.viewports) && rawOptions.viewports.length > 0
        ? rawOptions.viewports.map((v) => (typeof v === 'string' ? parseViewport(v) : v))
        : DEFAULT_VIEWPORTS.map(parseViewport),
    expectRtl: Boolean(rawOptions?.expectRtl),
    clicks: Array.isArray(rawOptions?.clicks) ? rawOptions.clicks : [],
    assertSelectors: Array.isArray(rawOptions?.assertSelectors) ? rawOptions.assertSelectors : [],
    assertTexts: Array.isArray(rawOptions?.assertTexts) ? rawOptions.assertTexts : [],
    ignoreUrlPatterns: Array.isArray(rawOptions?.ignoreUrlPatterns) ? rawOptions.ignoreUrlPatterns : [],
    timeoutMs: rawOptions?.timeoutMs || DEFAULT_TIMEOUT_MS,
    noSandbox: Boolean(rawOptions?.noSandbox || process.env.OPENCODE_BROWSER_NO_SANDBOX === 'true'),
  };

  if (opts.help || opts.version || opts.cleanupOrphans) {
    return opts;
  }

  if (Boolean(opts.url) === Boolean(opts.dir)) {
    throw new Error('Specify exactly one of url or dir.');
  }

  const compiledIgnoreRegexes = opts.ignoreUrlPatterns.map((p) => new RegExp(p));
  const browserCandidates = discoverBrowserCandidates(opts.browser);
  let browserBin = browserCandidates[0];

  let staticServer = null;
  let tempUserDataDir = null;
  let browserProc = null;
  let cdp = null;

  try {
    try {
      cleanupOrphanedBrowserQaProcesses({ legacyGraceMs: 120_000 });
    } catch {
      // best-effort startup cleanup
    }
    let baseUrl = opts.url;
    if (opts.dir) {
      staticServer = await startStaticServer(opts.dir);
      baseUrl = staticServer.url;
    }

    const launchRes = await launchFirstWorkingBrowser(browserCandidates, {
      timeoutMs: opts.timeoutMs,
      noSandbox: opts.noSandbox,
    });
    browserBin = launchRes.browserBin;
    tempUserDataDir = launchRes.tempUserDataDir;
    const launched = launchRes.launched;

    browserProc = launched.child;
    const pageWsUrl = await acquirePageWebSocketUrl(launched.wsEndpoint.port, opts.timeoutMs);
    cdp = new CdpClient(pageWsUrl, opts.timeoutMs);
    await cdp.connect();

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Log.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });

    const checks = [];
    for (const route of opts.routes) {
      const targetUrl = buildTargetUrl(baseUrl, route);
      for (const viewport of opts.viewports) {
        const result = await runSingleCheck(
          cdp,
          targetUrl,
          viewport,
          { ...opts, route },
          compiledIgnoreRegexes
        );
        checks.push(result);
      }
    }

    const passed = checks.filter((c) => c.ok).length;
    const failed = checks.length - passed;
    return {
      ok: failed === 0,
      browser: browserBin,
      baseUrl,
      routes: opts.routes,
      viewports: opts.viewports.map((v) => v.label),
      checks,
      summary: { total: checks.length, passed, failed },
    };
  } finally {
    if (cdp) {
      try {
        await cdp.send('Browser.close', {}, 2000);
      } catch {
        // best-effort graceful shutdown before tree kill
      }
      cdp.close();
    }
    if (browserProc || tempUserDataDir) {
      await killProcessTree(browserProc, tempUserDataDir);
    }
    if (tempUserDataDir) {
      await removeDirWithRetry(tempUserDataDir);
    }
    if (staticServer) {
      await staticServer.close();
    }
  }
}

function formatHumanReport(result) {
  const lines = [];
  lines.push(`Browser QA: ${result.ok ? 'PASS' : 'FAIL'} (${result.summary.passed}/${result.summary.total} checks passed)`);
  lines.push(`Browser: ${result.browser}`);
  lines.push(`Base URL: ${result.baseUrl}`);
  for (const check of result.checks) {
    lines.push(`[${check.ok ? 'PASS' : 'FAIL'}] ${check.route} @ ${check.viewport} (${check.url})`);
    for (const err of check.errors) {
      lines.push(`  - ${err}`);
    }
  }
  return lines.join('\n');
}

async function main() {
  let wantsJson = process.argv.slice(2).some((a) => a === '--json' || a.startsWith('--json=true'));
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    wantsJson = opts.json;
    if (opts.help) {
      process.stdout.write(`${formatUsage()}\n`);
      process.exitCode = 0;
      return;
    }
    if (opts.version) {
      if (opts.json) {
        process.stdout.write(`${JSON.stringify({ name: 'arabic-rtl-qa', version: TOOL_VERSION })}\n`);
      } else {
        process.stdout.write(`arabic-rtl-qa ${TOOL_VERSION}\n`);
      }
      process.exitCode = 0;
      return;
    }
    if (opts.cleanupOrphans) {
      const cleanup = cleanupOrphanedBrowserQaProcesses();
      if (opts.json) {
        process.stdout.write(`${JSON.stringify({ ok: true, ...cleanup }, null, 2)}\n`);
      } else {
        process.stdout.write(
          `Orphan cleanup: killed ${cleanup.killedPids.length} process(es), removed ${cleanup.removedDirs.length} temp dir(s).\n`
        );
      }
      process.exitCode = 0;
      return;
    }
    const result = await runBrowserQa(opts);
    if (opts.json) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      process.stdout.write(`${formatHumanReport(result)}\n`);
    }
    process.exitCode = result.ok ? 0 : 1;
  } catch (err) {
    if (wantsJson) {
      process.stdout.write(`${JSON.stringify({ ok: false, error: err.message }, null, 2)}\n`);
    } else {
      process.stderr.write(`[FAIL] browser-qa: ${err.message}\n`);
    }
    process.exitCode = 1;
  }
}

function resolveRealPathSafe(filePath) {
  try {
    return fs.realpathSync(filePath);
  } catch {
    return path.resolve(filePath);
  }
}

const isMainModule = (() => {
  if (!process.argv[1]) return false;
  const selfReal = resolveRealPathSafe(fileURLToPath(import.meta.url));
  const argReal = resolveRealPathSafe(process.argv[1]);
  return process.platform === 'win32'
    ? selfReal.toLowerCase() === argReal.toLowerCase()
    : selfReal === argReal;
})();

if (isMainModule) {
  await main();
}
