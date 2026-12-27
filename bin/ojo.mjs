#!/usr/bin/env node
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { addressOf, CHECKS, launch, look } from '../src/look.mjs';
import { report } from '../src/report.mjs';
import { say, summary } from '../src/say.mjs';

const HELP = `
ojo finds what looks broken in a web page, at every size, in light and dark.

  ojo <address or file> [more…]

  --sizes 360,768,1280   widths of the screen, in pixels
  --theme light          only light, or only dark. Both by default
  --follow 20            go on to the pages of the same site that it links to, up to 20 in all
  --stress               try it with longer texts and with larger letters too
  --report [folder]      a page with a photo of each problem (ojo-report)
  --summary result.md    the result in Markdown. In GitHub Actions it goes to the page of the run by itself
  --json                 the result as JSON
  --skip contrast,touch  checks to leave out
  --only cut,overlap     the only checks to do
  --ignore ".ads"        parts of the page to leave out (a CSS selector)
  --do open-menu.js      run this in the page first: log in, open a menu…
  --cookie name=value    open the page with a cookie. It can be repeated
  --wait 500             wait this long, in milliseconds, once the page has loaded
  --depth 12             how many screens down to look
  --learn known.json     write down the problems of today, and end with 0
  --known known.json     leave out the ones written there, and tell only the new ones
  --strict               warnings count as errors for the exit code
  --chrome <path>        the browser to use

Checks: ${Object.keys(CHECKS).join(', ')}.
It ends with 0 when nothing is broken, 1 when something is, and 2 when it could not look.
`;

const list = (text) => text?.split(',').map((part) => part.trim()).filter(Boolean);
const fail = (message) => {
  console.error(`ojo: ${message}`);
  process.exit(2);
};

let options;
try {
  // `--report` works alone or with a folder.
  const args = process.argv.slice(2).flatMap((arg, i, all) => (arg === '--report' && (all[i + 1] ?? '-').startsWith('-') ? ['--report', 'ojo-report'] : [arg]));
  options = parseArgs({
    args,
    allowPositionals: true,
    options: {
      ...Object.fromEntries(['sizes', 'theme', 'report', 'skip', 'only', 'ignore', 'do', 'wait', 'depth', 'chrome', 'follow', 'learn', 'known', 'summary'].map((name) => [name, { type: 'string' }])),
      ...Object.fromEntries(['stress', 'json', 'strict', 'help', 'version'].map((name) => [name, { type: 'boolean' }])),
      cookie: { type: 'string', multiple: true },
    },
  });
} catch (error) {
  fail(`${error.message.split('. ')[0]}. Try ojo --help`);
}
const { values: on, positionals: targets } = options;
if (on.version) {
  console.log(JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version);
  process.exit();
}
if (on.help || !targets.length) {
  console.log(HELP);
  process.exit(on.help ? 0 : 2);
}
const sizes = list(on.sizes)?.map(Number) ?? [360, 768, 1280];
if (sizes.some((size) => !(size >= 200 && size <= 4000))) fail('--sizes takes widths from 200 to 4000, such as 360,1280');
if (on.theme && !['light', 'dark'].includes(on.theme)) fail('--theme is light or dark');
const wrong = [...(list(on.skip) ?? []), ...(list(on.only) ?? [])].find((check) => !CHECKS[check]);
if (wrong) fail(`there is no check called ${wrong}. They are ${Object.keys(CHECKS).join(', ')}`);

const follow = Number(on.follow ?? 0);
if (!(follow >= 0 && follow <= 500)) fail('--follow takes how many pages to look at, up to 500');
/** The page without its server, so that what is learned in one computer is known in another. */
const pathOf = (url) => (url.startsWith('file:') ? url.split('/').at(-1) : new URL(url).pathname + new URL(url).search);
// A page that a link opens can do something: these ones close the session or delete.
const RISKY = /(log|sign)[-_]?(out|off)|delete|remove|destroy|unsubscribe|cerrar[-_]?sesion|salir|eliminar|borrar/i;
const FILE = /\.(?!html?$|php$|aspx?$|jsp$)[a-z]\w{1,4}$/i;

const pages = [];
let browser;
try {
  const known = on.known ? JSON.parse(await readFile(on.known, 'utf8')) : {};
  const script = on.do && (await readFile(on.do, 'utf8'));
  browser = await launch(on.chrome);
  const queue = targets.map((target) => ({ target, url: addressOf(target) }));
  const asked = new Set(queue.map(({ url }) => url.replace(/#.*/, '')));
  for (const { target, url } of queue) {
    pages.push(await look(target, {
      known: known[pathOf(url)],
      browser, sizes, script, stress: on.stress, ignore: on.ignore, cookies: on.cookie,
      themes: on.theme ? [on.theme] : ['light', 'dark'], skip: list(on.skip) ?? [], only: list(on.only), photos: !!on.report,
      depth: Number(on.depth ?? 12), wait: Number(on.wait ?? 0),
    }));
    if (!on.json) console.log(say(pages.at(-1)));
    for (const link of pages.at(-1).links) {
      if (queue.length >= follow) break;
      if (asked.has(link) || RISKY.test(pathOf(link)) || FILE.test(new URL(link).pathname)) continue;
      asked.add(link);
      queue.push({ target: link, url: link });
    }
  }
} catch (error) {
  await browser?.close();
  fail(error.message);
}
await browser.close();

if (on.report) {
  await mkdir(on.report, { recursive: true });
  let number = 0;
  for (const problem of pages.flatMap(({ problems }) => problems)) {
    if (!problem.photo) continue;
    const { data, weight, ...photo } = problem.photo;
    problem.photo = { file: `${String(++number).padStart(2, '0')}-${problem.check}.webp`, ...photo };
    await writeFile(join(on.report, problem.photo.file), data);
  }
  await writeFile(join(on.report, 'index.html'), report(pages));
  if (!on.json) console.log(`  ${join(on.report, 'index.html')} has a photo of each one.\n`);
}
if (on.learn) {
  const names = pages.map(({ url, names }) => [pathOf(url), names]).filter(([, names]) => names.length);
  await writeFile(on.learn, `${JSON.stringify(Object.fromEntries(names), null, 2)}\n`);
  if (!on.json) console.log(`  ${on.learn} has the ${names.flatMap(([, names]) => names).length} of today. From now on: --known ${on.learn}\n`);
}
const page = on.summary ?? process.env.GITHUB_STEP_SUMMARY;
if (page) await appendFile(page, summary(pages));
if (on.json) console.log(JSON.stringify({ pages: pages.map(({ links, names, ...page }) => page) }, null, 2));
else if (pages.length > 1) console.log(`  ${pages.length} pages, ${pages.filter(({ problems }) => problems.length).length} with something to look at.\n`);
const broken = pages.flatMap(({ problems }) => problems).some(({ level }) => level === 'error' || on.strict);
process.exitCode = broken && !on.learn ? 1 : 0;
