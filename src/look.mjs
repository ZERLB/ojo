import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch } from './chrome.mjs';
import { eyes } from './eyes.mjs';
import { changed, decode, measure } from './pixels.mjs';

export const CHECKS = {
  sideways: 'The page scrolls sideways',
  cut: 'Text that is cut',
  overlap: 'Text on top of text',
  spill: 'Text out of its box',
  covered: 'Something covers it',
  contrast: 'Hard to read',
  focus: 'Nothing shows where the keyboard is',
  image: 'Pictures',
  touch: 'Hard to touch',
  field: 'Fields that make an iPhone zoom',
  viewport: 'The page on a phone',
  jump: 'The page moves while it loads',
  request: 'Files that did not arrive',
  script: 'Errors in the console',
};
const LEVELS = ['error', 'warning'];
const STRESS = { long: 'longer texts', big: 'larger letters' };
const heightOf = (width) => (width < 600 ? 740 : width < 1000 ? 1024 : 800);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** `localhost:3000`, `example.com`, `page.html` or a whole address. */
export function addressOf(target) {
  if (/^(https?|file|data):/i.test(target)) return target;
  if (existsSync(target)) return pathToFileURL(resolve(target)).href;
  const local = /^(localhost|127\.|0\.0\.0\.0|\[::1\]|192\.168\.|10\.|[\w-]+:\d)/i.test(target);
  return new URL(`${local ? 'http' : 'https'}://${target}`).href;
}

/** A page open in a tab, with our eyes in it. They live in a world of their own: the page cannot see them. */
async function open(tab, url, { width, theme, ignore, cookies = [], script, wait = 0, timeout = 30000 }) {
  const height = heightOf(width);
  const phone = width < 600;
  const problems = [];
  const going = new Map();
  let [loaded, quietSince] = [false, Date.now()];
  const stop = tab.on((event, data) => {
    if (event === 'Page.loadEventFired') loaded = true;
    else if (event === 'Network.requestWillBeSent') {
      if (!/EventSource|WebSocket|Ping/.test(data.type)) going.set(data.requestId, { url: data.request.url, type: data.type, since: Date.now() });
    } else if (event === 'Network.responseReceived' && data.response.status >= 400) {
      failed(data.response.url, data.type, `answered ${data.response.status}`);
    } else if (event === 'Network.loadingFinished' || event === 'Network.loadingFailed') {
      const request = going.get(data.requestId);
      if (event === 'Network.loadingFailed' && request && !data.canceled) failed(request.url, request.type, data.blockedReason ? `was blocked (${data.blockedReason})` : `did not arrive (${data.errorText.replace('net::', '')})`);
      going.delete(data.requestId);
      quietSince = Date.now();
    } else if (event === 'Runtime.exceptionThrown') {
      const { exception, text, url: from, lineNumber } = data.exceptionDetails;
      complained(exception?.description?.split('\n')[0] ?? text, 'error', from && `${from}:${lineNumber + 1}`);
    } else if (event === 'Runtime.consoleAPICalled' && data.type === 'error') {
      complained(data.args.map((arg) => arg.value ?? arg.description ?? '').join(' ').split('\n')[0], 'warning');
    } else if (event === 'Log.entryAdded' && data.entry.level === 'error' && data.entry.source !== 'network') {
      complained(data.entry.text, 'warning', data.entry.url);
    }
  });
  const add = (check, level, message, more) => problems.push({ check, level, message, fix: '', text: '', selector: '', weight: 0, ...more });
  const failed = (address, type, why) => {
    if (/favicon\.ico$|^(blob|chrome-extension):/.test(address)) return;
    const vital = /Document|Script|Stylesheet|Image|Font/.test(type) && (() => { try { return new URL(address).host === new URL(url).host; } catch { return false; } })();
    add('request', vital ? 'error' : 'warning', `${type === 'Document' ? 'The page' : `A file (${type.toLowerCase()})`} ${why}`, { selector: address.slice(0, 200), kind: address.replace(/[?#].*/, ''), address });
  };
  const complained = (message, level, from = '') => add('script', level, message.slice(0, 300), { selector: from, kind: message.slice(0, 80) });

  await Promise.all(['Page', 'Runtime', 'Network', 'Log'].map((domain) => tab.send(`${domain}.enable`)));
  await tab.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
  await tab.send('Emulation.setTouchEmulationEnabled', { enabled: phone });
  await tab.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  for (const cookie of cookies) {
    const [name, ...value] = cookie.split('=');
    await tab.send('Network.setCookie', { name, value: value.join('='), url });
  }

  /** Until the page loads and almost half a second goes by without a new file. A request that never ends does not count. */
  const quiet = async () => {
    const until = Date.now() + 8000;
    const busy = () => !loaded || Date.now() - quietSince < 400 || [...going.values()].some(({ since }) => Date.now() - since < 2500);
    while (busy() && Date.now() < until) await sleep(25);
  };
  const { errorText, frameId } = await tab.send('Page.navigate', { url });
  if (errorText) throw new Error(`${url} did not open: ${errorText.replace('net::', '')}`);
  while (!loaded && Date.now() - quietSince < timeout) await sleep(50);
  await quiet();
  const { result: { value: settled } } = await tab.send('Runtime.evaluate', { expression: 'performance.now()', returnByValue: true });
  if (script) {
    const { exceptionDetails } = await tab.send('Runtime.evaluate', { expression: `(async () => {${script}\n})()`, awaitPromise: true, userGesture: true });
    if (exceptionDetails) throw new Error(`The script of --do failed: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
    await sleep(100);
    await quiet();
  }
  await sleep(wait);

  const { executionContextId } = await tab.send('Page.createIsolatedWorld', { frameId, worldName: 'ojo' });
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await tab.send('Runtime.evaluate', { expression, contextId: executionContextId, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  await evaluate(`void (globalThis.ojo = (${eyes})(${JSON.stringify({ phone, ignore })}))`);
  const ask = (name, ...args) => evaluate(`ojo.${name}(${args.map((arg) => JSON.stringify(arg)).join(', ')})`);
  const photo = async (options = {}) => Buffer.from((await tab.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, ...options })).data, 'base64');
  const press = async (key, code) => {
    for (const type of ['rawKeyDown', 'keyUp']) await tab.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
  };
  const jumps = await ask('jumps', settled);
  await ask('wake');
  return { problems, jumps, ask, photo, press, stop };
}

/** Everything that can be seen at one width, in light and, if the page changes, in dark. */
async function lookAt(browser, url, width, options) {
  const tab = await browser.tab();
  const all = { found: [], views: [], notes: new Set(), title: '', links: [] };
  let face = null; // the first screen in the first theme
  try {
    for (const theme of options.themes) {
      const view = { width, theme };
      let seen;
      for (let attempt = 1; !seen; attempt++) {
        try {
          seen = await lookOnce(tab, url, view, face, { ...options, wait: (options.wait ?? 0) + 2000 * (attempt - 1) });
        } catch (error) {
          // Some pages load themselves again after a moment, with our eyes in them or before they arrive.
          if (attempt === 3 || !/context|collected|navigated|ERR_ABORTED/i.test(error.message)) throw error;
        }
      }
      if (seen.same) break;
      face ??= seen.face;
      all.title = seen.title;
      all.links.push(...seen.links);
      all.views.push({ ...view, height: heightOf(width) });
      all.found.push(...seen.found.map((problem) => ({ ...problem, ...view })));
      seen.notes.forEach((note) => all.notes.add(note));
    }
  } finally {
    await tab.close();
  }
  return all;
}

async function lookOnce(tab, url, view, face, options) {
  const { themes, stress, depth, photos, skip, known } = options;
  const { width, theme } = view;
  const [found, notes] = [[], []];
  const page = await open(tab, url, { ...options, ...view });
  try {
    const first = await page.photo();
    if (face?.equals(first)) return { same: true };
    const add = (problems, when) => found.push(...problems.filter(({ check }) => !skip.includes(check)).map((problem) => {
      const name = nameOf({ ...problem, when });
      return { ...problem, when, name, old: known.has(name) };
    }));
    const size = await page.ask('size');
    const step = Math.ceil(size.screen / 2); // half a screen: what a bar covers in one place can be seen in the next
    const steps = Array.from({ length: Math.max(1, Math.ceil((size.height - size.screen) / step) + 1) }, (_, i) => i * step);
    if (steps.length > depth * 2) notes.push(`At ${width} px, only the first ${depth} screens of ${Math.ceil(size.height / size.screen)} were looked at (--depth).`);
    steps.length = Math.min(steps.length, depth * 2);

    add(page.jumps);
    add(await page.ask('layout'));
    for (const y of steps) {
      const { problems, letters } = await page.ask('screen', y);
      add(problems);
      if (letters.length && !skip.includes('contrast')) add(await pale(page, letters));
    }
    const covered = await page.ask('covered');
    add(covered.problems);
    notes.push(...covered.notes);
    if (photos) await photograph(page, found, photos, view);

    for (const when of theme === themes[0] ? stress : []) {
      const usual = new Set(found.map(({ check, selector }) => check + selector));
      await page.ask('stress', when);
      const strained = await page.ask('layout', { shape: true });
      for (const y of steps) strained.push(...(await page.ask('screen', y, { shape: true })).problems);
      add(strained.filter(({ check, selector }) => !usual.has(check + selector)), when);
      if (photos) await photograph(page, found.filter((one) => one.when === when), photos, view);
      await page.ask('stress', null);
    }
    if (width === options.desk && !skip.includes('focus')) {
      add(await keyboard(page));
      if (photos) await photograph(page, found.filter(({ check }) => check === 'focus'), photos, view);
    }
    add(page.problems);
    return { found, notes, title: size.title, face: first, links: await page.ask('links') };
  } finally {
    page.stop();
  }
}

/** The texts that can hardly be told from what is behind them, on a photo of the screen without its letters. */
async function pale(page, letters) {
  await page.ask('blank', true);
  const image = decode(await page.photo());
  await page.ask('blank', false);
  const found = letters.map((line) => ({ ...line, ...measure(image, line) })).filter(({ ratio }) => ratio);
  if (!found.length) return [];
  const about = await page.ask('about', found.map(({ ref, hint }) => ({ ref, hint })));
  return found.map(({ ref, y, need, ratio, ink, under, better, varied }, i) => {
    const { selector, text, subject } = about[i];
    return {
      check: 'contrast',
      level: ratio < (need === 3 ? 2 : 3) ? 'error' : 'warning',
      message: `${subject} has a contrast of ${ratio}:1 and needs ${need}:1 (${ink} on ${varied ? 'a picture, about ' : ''}${under})`,
      fix: better && !varied ? `use ${better} for the letters` : 'darken or lighten what is behind the letters',
      kind: varied ? selector : `${ink}|${under}`,
      weight: -ratio,
      selector, text, ref, y,
    };
  });
}

/**
 * The controls that show nothing, or almost nothing, when the keyboard gets to them: a photo before, and another with the
 * keyboard on it. A mark is seen when enough pixels change: as many as a line along a sixth of its edge, and 120 at most.
 */
async function keyboard(page) {
  const found = [];
  const count = await page.ask('keys');
  if (count) await page.press('Tab', 9); // a real key: some pages draw their mark only once they have seen one
  for (let i = 0; i < count; i++) {
    const place = await page.ask('aim', i);
    if (!place) continue;
    const before = await page.photo({ clip: place.clip });
    const took = await page.ask('key', i);
    const after = took && (await page.photo({ clip: place.clip }));
    await page.ask('rest');
    if (!took) continue;
    const change = before.equals(after) ? { pixels: 0, clear: 0, ratio: 1 } : changed(decode(before), decode(after));
    if (change.clear < Math.min(120, Math.max(12, place.around / 6))) found.push(await page.ask('unseen', i, change, took.outline));
  }
  return found;
}

const groupOf = ({ check, kind, when }) => [check, when, kind].join('|');

/** A photo of the worst problem of each kind. */
async function photograph(page, problems, photos, view) {
  const worst = new Map();
  for (const problem of problems.filter(({ old }) => !old)) {
    const group = groupOf(problem);
    if (problem.ref !== undefined && !(problem.weight <= (worst.get(group) ?? photos.get(group))?.weight)) worst.set(group, problem);
  }
  for (const [group, { ref, y, weight, selector }] of worst) {
    if (photos.size >= 60 && !photos.has(group)) continue;
    photos.set(group, { ...photos.get(group), weight });
    const clip = await page.ask('mark', ref, y);
    photos.set(group, { weight, data: await page.photo({ format: 'webp', quality: 80, optimizeForSpeed: false, clip }), width: Math.round(clip.width), height: Math.round(clip.height), view, selector });
    await page.ask('unmark');
  }
}

/** What makes a problem the same one tomorrow: the check and the place, and not how many pixels. */
const nameOf = ({ check, selector, message, kind, when }) => [check, when && `with ${STRESS[when]}`, { script: message, request: kind }[check] ?? selector].filter(Boolean).join(' ');

/** The same problem at several sizes, or in several places, is told once. */
function gather(found, photos) {
  const groups = new Map();
  for (const problem of found) {
    const key = groupOf(problem);
    const group = groups.get(key) ?? groups.set(key, { worst: problem, places: new Map(), views: new Map(), level: problem.level }).get(key);
    if (problem.weight > group.worst.weight) group.worst = problem;
    if (LEVELS.indexOf(problem.level) < LEVELS.indexOf(group.level)) group.level = problem.level;
    if (!group.places.has(problem.selector)) group.places.set(problem.selector, problem.text);
    group.views.set(`${problem.width} ${problem.theme}`, { width: problem.width, theme: problem.theme });
  }
  const order = Object.keys(CHECKS);
  return [...groups]
    .map(([key, { worst, places, views, level }]) => ({
      check: worst.check,
      level,
      selector: worst.selector,
      text: worst.text,
      message: worst.message,
      fix: worst.fix,
      ...(worst.address && { address: worst.address }),
      ...(worst.when && { when: STRESS[worst.when] }),
      count: places.size,
      also: [...places].filter(([selector]) => selector !== worst.selector).slice(0, 9).map(([selector, text]) => ({ selector, text })),
      views: [...views.values()].sort((a, b) => a.width - b.width || b.theme.localeCompare(a.theme)),
      ...(photos?.get(key)?.data && { photo: photos.get(key) }),
    }))
    .sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || order.indexOf(a.check) - order.indexOf(b.check) || b.count - a.count);
}

/**
 * Look at a page and tell what looks broken.
 *
 *     const { problems } = await look('http://localhost:3000');
 */
export async function look(target, { sizes = [360, 768, 1280], themes = ['light', 'dark'], stress = false, skip = [], only = null, depth = 12, photos = false, known = [], chrome, browser, ...rest } = {}) {
  const url = addressOf(target);
  const own = browser ?? (await launch(chrome));
  const album = photos ? new Map() : null;
  const desk = Math.max(...sizes.filter((width) => width >= 600)); // where the keyboard is looked at: its mark does not change with the width
  const settings = { ...rest, themes, depth, desk, photos: album, known: new Set(known), stress: stress ? Object.keys(STRESS) : [], skip: only ? Object.keys(CHECKS).filter((check) => !only.includes(check)) : skip };
  try {
    const tries = await Promise.allSettled(sizes.map((width) => lookAt(own, url, width, settings)));
    const seen = tries.flatMap(({ value }) => value ?? []);
    if (!seen.length) throw tries[0].reason;
    const missed = tries.flatMap(({ reason }, i) => (reason ? `At ${sizes[i]} px the page could not be looked at: ${reason.message}` : []));
    const all = seen.flatMap(({ found }) => found);
    const problems = gather(all.filter(({ old }) => !old), album);
    const left = new Set(all.filter(({ old }) => old).map(({ name }) => name)).size;
    const lost = new Set(problems.filter(({ check }) => check === 'image').map(({ address }) => address)); // told once, as a picture
    return {
      url,
      title: seen[0].title,
      views: seen.flatMap(({ views }) => views),
      problems: problems.filter(({ check, address }) => check !== 'request' || !lost.has(address)),
      notes: [...new Set([...missed, ...seen.flatMap(({ notes }) => [...notes]), ...(left ? [`${left} that ${left === 1 ? 'was' : 'were'} already known ${left === 1 ? 'is' : 'are'} not here.`] : [])])],
      names: [...new Set(all.map(({ name }) => name))].sort(),
      links: [...new Set(seen.flatMap(({ links }) => links))],
    };
  } finally {
    if (!browser) await own.close();
  }
}

export { findChrome, launch } from './chrome.mjs';
