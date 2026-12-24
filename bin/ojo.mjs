#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { CHECKS, launch, look } from '../src/look.mjs';
import { report } from '../src/report.mjs';
import { say } from '../src/say.mjs';

const HELP = `
ojo finds what looks broken in a web page, at every size, in light and dark.

  ojo <address or file> [more…]

  --sizes 360,768,1280   widths of the screen, in pixels
  --theme light          only light, or only dark. Both by default
  --stress               try it with longer texts and with larger letters too
  --report [folder]      a page with a photo of each problem (ojo-report)
  --json                 the result as JSON
  --skip contrast,touch  checks to leave out
  --only cut,overlap     the only checks to do
  --ignore ".ads"        parts of the page to leave out (a CSS selector)
  --do open-menu.js      run this in the page first: log in, open a menu…
  --cookie name=value    open the page with a cookie. It can be repeated
  --wait 500             wait this long, in milliseconds, once the page has loaded
  --depth 12             how many screens down to look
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
      ...Object.fromEntries(['sizes', 'theme', 'report', 'skip', 'only', 'ignore', 'do', 'wait', 'depth', 'chrome'].map((name) => [name, { type: 'string' }])),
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

const pages = [];
let browser;
try {
  const script = on.do && (await readFile(on.do, 'utf8'));
  browser = await launch(on.chrome);
  for (const target of targets) {
    pages.push(await look(target, {
      browser, sizes, script, stress: on.stress, ignore: on.ignore, cookies: on.cookie,
      themes: on.theme ? [on.theme] : ['light', 'dark'], skip: list(on.skip) ?? [], only: list(on.only), photos: !!on.report,
      depth: Number(on.depth ?? 12), wait: Number(on.wait ?? 0),
    }));
    if (!on.json) console.log(say(pages.at(-1)));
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
if (on.json) console.log(JSON.stringify({ pages }, null, 2));
const broken = pages.flatMap(({ problems }) => problems).some(({ level }) => level === 'error' || on.strict);
process.exitCode = broken ? 1 : 0;
