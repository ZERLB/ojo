import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

const MAC = ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser', 'Google Chrome for Testing', 'Google Chrome Canary'];
const WINDOWS = ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe'];
const LINUX = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'];

/** The browsers that Puppeteer and Playwright download, newest first. */
function downloaded() {
  const inside = {
    darwin: ['chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium'],
    win32: ['chrome-win64\\chrome.exe', 'chrome-win\\chrome.exe'],
  }[process.platform] ?? ['chrome-linux64/chrome', 'chrome-linux/chrome'];
  const caches = [
    join(homedir(), '.cache/puppeteer/chrome'),
    { darwin: join(homedir(), 'Library/Caches/ms-playwright'), win32: join(process.env.LOCALAPPDATA ?? '', 'ms-playwright') }[process.platform] ?? join(homedir(), '.cache/ms-playwright'),
  ];
  return caches.filter((cache) => existsSync(cache)).flatMap((cache) =>
    readdirSync(cache)
      .filter((name) => !name.includes('headless'))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      .flatMap((name) => inside.map((path) => join(cache, name, path)))
  );
}

/** Any Chrome, Edge, Brave or Chromium of this computer. `CHROME_PATH` goes first. */
export function findChrome() {
  const installed = {
    darwin: () => MAC.flatMap((name) => ['/Applications', join(homedir(), 'Applications')].map((dir) => `${dir}/${name}.app/Contents/MacOS/${name}`)),
    win32: () => ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA'].flatMap((dir) => WINDOWS.map((path) => join(process.env[dir] ?? '', path))),
  }[process.platform] ?? (() => LINUX.flatMap((name) => (process.env.PATH ?? '').split(delimiter).map((dir) => join(dir, name))));
  const found = [process.env.CHROME_PATH, ...installed(), ...downloaded()].find((path) => path && existsSync(path));
  if (!found) throw new Error('No Chrome, Edge, Brave or Chromium was found. Install one, or say where it is with CHROME_PATH or --chrome.');
  return found;
}

// Seconds that an answer is waited for. The first one is longer: a busy computer takes its time to start a browser.
const PATIENCE = 45;
const patience = (first) => (Number(process.env.OJO_PATIENCE) || PATIENCE) * (first ? 4 : 1);
const FLAGS = [
  '--headless', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio',
  '--disable-extensions', '--disable-sync', '--disable-component-update', '--disable-background-networking', '--disable-default-apps',
  '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
  '--disable-gpu-vsync', '--disable-frame-rate-limit', // a photo in 50 ms, and not in 220
  '--force-color-profile=srgb', '--password-store=basic', '--use-mock-keychain',
];

/**
 * Start a browser with an empty profile of its own and talk to it through a pipe: no port is opened.
 * Gives `{ send, tab, close }`.
 */
export async function launch(path = findChrome()) {
  const profile = await mkdtemp(join(tmpdir(), 'ojo-'));
  const root = process.getuid?.() === 0 ? ['--no-sandbox'] : []; // Chrome refuses to start as root with it
  const chrome = spawn(path, [...FLAGS, ...root, `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const [input, output] = [chrome.stdio[3], chrome.stdio[4]];
  const calls = new Map();
  const listeners = new Map();
  let gone = null;
  let count = 0;

  const exited = new Promise((resolve) => {
    const end = (why) => {
      gone ??= new Error(why);
      for (const { reject } of calls.values()) reject(gone);
      calls.clear();
      resolve();
    };
    chrome.once('error', (error) => end(`The browser did not start: ${error.message}`));
    chrome.once('exit', () => end('The browser closed.'));
  });
  input.on('error', () => {}); // told by `exit`

  let pending = [];
  output.on('data', (chunk) => {
    let from = 0;
    for (let end; (end = chunk.indexOf(0, from)) !== -1; from = end + 1) {
      const message = JSON.parse(Buffer.concat([...pending, chunk.subarray(from, end)]).toString());
      pending = [];
      if (message.id) {
        const call = calls.get(message.id);
        calls.delete(message.id);
        if (message.error) call?.reject(new Error(`${call.method}: ${message.error.message}`));
        else call?.resolve(message.result);
      } else {
        for (const listen of listeners.get(message.sessionId) ?? []) listen(message.method, message.params);
      }
    }
    if (from < chunk.length) pending.push(chunk.subarray(from));
  });

  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      if (gone) return reject(gone);
      const id = ++count;
      const seconds = patience(id === 1);
      const timer = setTimeout(() => {
        calls.delete(id);
        reject(new Error(`The browser did not answer in ${seconds} seconds (${method}). If the computer is busy, give it more with OJO_PATIENCE.`));
      }, seconds * 1000);
      const end = (settle) => (value) => {
        clearTimeout(timer);
        settle(value);
      };
      calls.set(id, { method, resolve: end(resolve), reject: end(reject) });
      input.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });

  /** A tab in a window of its own: a browser slows down the tabs that are behind another one. */
  const tab = async () => {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', newWindow: true });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    listeners.set(sessionId, new Set());
    return {
      send: (method, params) => send(method, params, sessionId),
      on(listen) {
        listeners.get(sessionId).add(listen);
        return () => listeners.get(sessionId)?.delete(listen);
      },
      async close() {
        listeners.delete(sessionId);
        await send('Target.closeTarget', { targetId }).catch(() => {});
      },
    };
  };

  const close = async () => {
    send('Browser.close').catch(() => {});
    const timer = setTimeout(() => chrome.kill('SIGKILL'), 3000);
    await exited;
    clearTimeout(timer);
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
  };

  await send('Browser.getVersion').catch(async (error) => {
    chrome.kill('SIGKILL'); // one that never answered would stay running
    await exited;
    await rm(profile, { recursive: true, force: true }).catch(() => {});
    throw error;
  });
  return { send, tab, close };
}
