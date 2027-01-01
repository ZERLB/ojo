import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { deflateSync } from 'node:zlib';
import { addressOf, launch, look } from '../src/look.mjs';
import { changed, contrast, decode, measure } from '../src/pixels.mjs';

const page = (name) => fileURLToPath(new URL(`pages/${name}.html`, import.meta.url));
const told = (problems) => problems.map(({ check, level, selector, when }) => [check, level, selector.replace(/^.* > /, ''), when].filter(Boolean).join(' '));

describe('in a browser', { concurrency: 4 }, () => {
  let browser;
  before(async () => (browser = await launch()));
  after(() => browser?.close());

  it('asks again for a page that was aborted on its way', async () => {
    let asked = 0;
    const server = createServer((request, response) => {
      if (request.url !== '/') return response.writeHead(204).end();
      if (++asked === 1) return response.writeHead(204).end(); // Chrome calls this ERR_ABORTED
      response.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Here</title><p>Here');
    });
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    try {
      const { title } = await look(`http://127.0.0.1:${server.address().port}/`, { browser, sizes: [360], themes: ['light'] });
      assert.equal(title, 'Here');
      assert.equal(asked, 2);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });

  it('finds one of each', async () => {
    const { problems, title } = await look(page('broken'), { browser, sizes: [360], themes: ['light'] });
    assert.equal(title, 'Everything is broken here');
    assert.deepEqual(told(problems).filter((one) => !/^(request|script)/.test(one)).sort(), [
      'contrast error p#in-component',
      'contrast error p#on-photo',
      'contrast error p#pale',
      'covered error p#last',
      'covered warning button#hidden-button',
      'cut error button#buy',
      'cut error p#summary',
      'field warning input#small-field',
      'image error img#lost',
      'image warning img#blurry',
      'image warning img#stretched',
      'overlap error p#below',
      'sideways error table#prices',
      'spill error p#tag',
      'touch warning button.tiny:nth-of-type(1)',
      'viewport error',
    ]);
    assert.deepEqual(problems.filter(({ check }) => check === 'script').map(({ level, message }) => [level, message]), [['error', 'Error: Nobody caught this'], ['warning', 'Something went wrong']]);
    assert.ok(!problems.some(({ check }) => check === 'request'), 'the lost picture is told once');
    const by = (id) => problems.find(({ selector }) => selector.endsWith(id));
    assert.match(by('#prices').message, /^table#prices makes the page scroll sideways: it goes \d+ px past/);
    assert.match(by('#pale').message, /1\.88:1 and needs 4\.5:1 \(#b9bdc2 on #ffffff\)/);
    assert.equal(by('tiny:nth-of-type(1)').count, 2);
    for (const { check, fix } of problems) assert.ok(fix || check === 'script', `${check} says how to fix it`);
  });

  it('says nothing of a page that is right, in light, in dark, and with longer texts and larger letters', async () => {
    const { problems, views } = await look(page('fine'), { browser, stress: true });
    assert.deepEqual(problems, []);
    assert.equal(views.length, 6, 'three sizes, in light and dark');
  });

  it('scrolls the box that scrolls, and tells the dark from the light', async () => {
    const { problems, views } = await look(page('app'), { browser, sizes: [360], stress: true });
    assert.deepEqual(told(problems).sort(), ['contrast error p#far', 'contrast error p#night', 'spill error button#tight longer texts']);
    assert.deepEqual(problems.find(({ selector }) => selector === 'p#night').views, [{ width: 360, theme: 'dark' }]);
    assert.equal(views.length, 2);
  });

  it('looks at the page once a script has changed it', async () => {
    const { problems } = await look(page('app'), { browser, sizes: [360], themes: ['light'], script: 'document.querySelector("#open").click()' });
    assert.ok(told(problems).includes('contrast error p#in-dialog'));
    await assert.rejects(look(page('app'), { browser, sizes: [360], script: 'nothing.here' }), /The script of --do failed: ReferenceError/);
  });

  it('leaves out what it is told to', async () => {
    const some = { browser, sizes: [360], themes: ['light'] };
    const { problems } = await look(page('broken'), { ...some, only: ['contrast'], ignore: '#pale' });
    assert.deepEqual(told(problems).sort(), ['contrast error p#in-component', 'contrast error p#on-photo']);
    const rest = await look(page('broken'), { ...some, skip: ['contrast', 'script'] });
    assert.ok(rest.problems.length > 10 && !rest.problems.some(({ check }) => ['contrast', 'script'].includes(check)));
  });

  it('sees through a grain, and does not read what goes behind glass or what a window stops', async () => {
    const some = { browser, sizes: [360, 1280], themes: ['light'] };
    const shut = await look(page('window'), some);
    assert.deepEqual([told(shut.problems), shut.notes], [['contrast error p#pale'], []]);
    const open = await look(page('window'), { ...some, script: 'document.querySelector("#window").showModal()' });
    assert.deepEqual(told(open.problems), ['contrast error p#faint']);
    const menu = await look(page('window'), { ...some, script: 'document.querySelector("#menu").showPopover()' });
    assert.deepEqual([told(menu.problems), menu.notes], [['contrast error p#pale'], []], 'what an open menu covers waits behind it');
  });

  it('says when the page moves while it loads, and not when a script moves it later', async () => {
    const some = { browser, sizes: [360], themes: ['light'], only: ['jump'] };
    const { problems } = await look(page('late'), some);
    assert.deepEqual(told(problems), ['jump warning div#tall']);
    assert.match(problems[0].message, /jumps 260 px while the page loads \(a shift of 0\.\d+/);
    const later = await look(page('app'), { ...some, script: 'document.querySelector("#night").style.marginTop = "400px"' });
    assert.deepEqual(later.problems, []);
  });

  it('leaves out what was already known, and tells what is new', async () => {
    const some = { browser, sizes: [360], themes: ['light'] };
    const { names } = await look(page('broken'), some);
    const again = await look(page('broken'), { ...some, known: names });
    assert.deepEqual([again.problems, again.notes], [[], [`${names.length} that were already known are not here.`]]);
    const { problems } = await look(page('broken'), { ...some, known: names.filter((name) => name !== 'cut button#buy') });
    assert.deepEqual(told(problems), ['cut error button#buy']);
  });

  it('says what nobody can get to where nothing scrolls, and scrolls a body that does', async () => {
    const some = { browser, sizes: [360], themes: ['light'] };
    const free = await look(page('shell'), some);
    assert.deepEqual(told(free.problems), ['contrast error p#far'], 'body is the one that scrolls, and it was looked at to its end');
    for (const [how, end, fix] of [['locked', 'the screen', 'let body scroll'], ['walled', 'div.app', 'let div.app scroll']]) {
      const { problems } = await look(page('shell'), { ...some, script: `document.documentElement.className = "${how}"` });
      assert.deepEqual(told(problems), ['cut error button#pay'], how);
      assert.match(problems[0].message, new RegExp(`^“Pay now” cannot be reached: it starts \\d+ px below the end of ${end}, and nothing scrolls$`));
      assert.ok(problems[0].fix.startsWith(`${fix}: overflow-y: auto in place of hidden`), problems[0].fix);
      assert.deepEqual(problems[0].also.map(({ selector }) => selector), ['p#far'], 'not the sheet that waits below, nor the part that is closed');
    }
    const behind = await look(page('shell'), { ...some, script: 'document.documentElement.className = "locked curtain"' });
    assert.deepEqual(told(behind.problems), [], 'a notice over the whole screen stops the page on purpose');
  });

  it('says which controls show nothing, or too little, when the keyboard gets to them', async () => {
    const some = { browser, themes: ['light'], only: ['focus'] };
    const { problems: [none, faint, ...rest] } = await look(page('keys'), { ...some, sizes: [360, 1280] });
    assert.deepEqual(told([none, faint, ...rest]), ['focus error button.again:nth-of-type(1)', 'focus warning a#pale']);
    assert.deepEqual([none.count, none.also.map(({ selector }) => selector), none.views], [2, ['button#bare'], [{ width: 1280, theme: 'light' }]]);
    assert.match(none.message, /^“One more like it” shows nothing when the keyboard gets to it$/);
    assert.match(none.fix, /^it has outline: none and nothing in its place: :focus-visible \{ outline: 2px solid/);
    assert.match(faint.message, /shows where the keyboard is with a contrast of 1\.61:1 and needs 3:1$/);
    assert.deepEqual(faint.also.map(({ selector }) => selector), ['a#framed'], 'a mark that its box cuts');
    assert.deepEqual((await look(page('keys'), { ...some, sizes: [360] })).problems, [], 'a phone has no keyboard');
  });

  it('says so when a page does not open', () => assert.rejects(look('http://127.0.0.1:9/', { browser }), /did not open/));
});

describe('the command', { concurrency: 4 }, () => {
  const ojo = (...args) => new Promise((done) => execFile(process.execPath, [fileURLToPath(new URL('../bin/ojo.mjs', import.meta.url)), ...args], { env: { ...process.env, NO_COLOR: '1', GITHUB_STEP_SUMMARY: '' } }, (error, stdout, stderr) => done({ code: error?.code ?? 0, stdout, stderr })));

  it('ends with 1 when something is broken, and leaves a report with photos', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'ojo-test-'));
    try {
      const { code, stdout } = await ojo(page('broken'), '--sizes', '360', '--theme', 'light', '--report', folder);
      assert.equal(code, 1);
      assert.match(stdout, /✖ “Very pale letters” has a contrast of 1\.88:1/);
      const files = await readdir(folder);
      const html = await readFile(join(folder, 'index.html'), 'utf8');
      const photos = files.filter((file) => file.endsWith('.webp'));
      assert.ok(photos.length > 10 && photos.every((file) => html.includes(`src="${file}"`)));
      const { stdout: again } = await ojo(join(folder, 'index.html'));
      assert.match(again, /Nothing looks broken/, 'the report passes its own test');
    } finally {
      await rm(folder, { recursive: true });
    }
  });

  it('ends with 0 when nothing is, with JSON for a program', async () => {
    const { code, stdout } = await ojo(page('fine'), '--json', '--sizes', '1280', '--theme', 'dark');
    assert.equal(code, 0);
    assert.deepEqual(JSON.parse(stdout).pages.map(({ title, problems }) => [title, problems]), [['All of this is right', []]]);
  });

  it('follows the links of the site, and leaves alone the ones that do something', async () => {
    const { code, stdout } = await ojo(page('late'), '--sizes', '360', '--theme', 'light', '--only', 'contrast', '--follow', '9', '--json');
    assert.deepEqual([code, JSON.parse(stdout).pages.map(({ url }) => url.split('/').at(-1))], [1, ['late.html', 'window.html']]);
  });

  it('learns the problems of today, and leaves a summary where GitHub shows it', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'ojo-test-'));
    try {
      const [file, some] = [join(folder, 'known.json'), [page('broken'), '--sizes', '360', '--theme', 'light']];
      assert.equal((await ojo(...some, '--learn', file)).code, 0);
      assert.ok(JSON.parse(await readFile(file, 'utf8'))['broken.html'].includes('cut button#buy'));
      assert.equal((await ojo(...some, '--known', file)).code, 0);
      await ojo(...some, '--only', 'cut', '--summary', join(folder, 'summary.md'));
      assert.match(await readFile(join(folder, 'summary.md'), 'utf8'), /^### Everything is broken here\n[\s\S]*\| ✖ \| “[^|]+ is cut: \d+ px[^|]+\| [^|]*button#buy[^|]*\|/);
      assert.equal((await ojo(...some, '--known', join(folder, 'nothing.json'))).code, 2);
    } finally {
      await rm(folder, { recursive: true });
    }
  });

  it('ends with 2 and one line when it cannot look', async () => {
    for (const [args, why] of [[['--sizes', 'big', 'x.html'], /--sizes takes widths/], [['--only', 'colour', 'x.html'], /no check called colour/], [['--nothing'], /Unknown option/], [['not-here.example.invalid'], /did not open/]]) {
      const { code, stderr } = await ojo(...args);
      assert.equal(code, 2);
      assert.match(stderr, why);
      assert.equal(stderr.trim().split('\n').length, 1);
    }
  });
});

describe('the pixels', () => {
  it('measures the contrast as WCAG does', () => {
    assert.equal(contrast([0, 0, 0], [255, 255, 255]), 21);
    assert.equal(contrast([118, 118, 118], [255, 255, 255]).toFixed(2), '4.54');
  });

  it('reads a PNG with every kind of filter', () => {
    const [width, height] = [5, 10];
    const pixel = (x, y) => [x * 40, y * 25, (x * y * 7) % 256];
    const rows = Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => pixel(x, y)).flat());
    const raw = rows.flatMap((row, y) => {
      const filter = y % 5;
      const at = (r, i) => rows[r]?.[i] ?? 0;
      return [filter, ...row.map((value, i) => {
        const [left, up, corner] = [i > 2 ? row[i - 3] : 0, at(y - 1, i), i > 2 ? at(y - 1, i - 3) : 0];
        const [a, b, c] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)];
        return (value - [0, left, up, (left + up) >> 1, a <= b && a <= c ? left : b <= c ? up : corner][filter]) & 255;
      })];
    });
    const chunk = (type, data) => Buffer.concat([Buffer.from([0, 0, data.length >> 8, data.length & 255]), Buffer.from(type), data, Buffer.alloc(4)]);
    const png = Buffer.concat([Buffer.alloc(8), chunk('IHDR', Buffer.from([0, 0, 0, width, 0, 0, 0, height, 8, 2, 0, 0, 0])), chunk('IDAT', deflateSync(Buffer.from(raw))), chunk('IEND', Buffer.alloc(0))]);
    const image = decode(png);
    assert.deepEqual([image.width, image.height, [...image.data]], [width, height, rows.flat()]);
  });

  it('counts what changes from one photo to the next', () => {
    const photo = (...pixels) => ({ width: pixels.length, height: 1, channels: 3, data: Uint8Array.from(pixels.flat()) });
    const white = [255, 255, 255];
    assert.deepEqual(changed(photo(white, white, white), photo(white, [0, 0, 0], [250, 250, 250])), { pixels: 2, clear: 1, ratio: 21 });
    assert.deepEqual(changed(photo(white), photo(white)), { pixels: 0, clear: 0, ratio: 1 });
    assert.equal(changed(photo(white), photo(white, white)).pixels, Infinity);
  });

  it('proposes the closest color that can be read', () => {
    const image = { width: 10, height: 10, channels: 3, data: new Uint8Array(300).fill(255) };
    const line = { box: { left: 0, top: 0, right: 10, bottom: 10 }, color: [170, 170, 170, 1], need: 4.5 };
    const { ratio, ink, under, better } = measure(image, line);
    assert.deepEqual([ratio, ink, under], [2.32, '#aaaaaa', '#ffffff']);
    const color = better.match(/\w\w/g).map((part) => parseInt(part, 16));
    assert.ok(contrast(color, [255, 255, 255]) >= 4.5 && contrast(color, [255, 255, 255]) < 4.8, better);
    assert.equal(measure(image, { ...line, color: [90, 90, 90, 1] }), null);
  });
});

it('understands short addresses', () => {
  assert.equal(addressOf('localhost:3000/a'), 'http://localhost:3000/a');
  assert.equal(addressOf('example.com'), 'https://example.com/');
  assert.equal(addressOf('http://example.com/x'), 'http://example.com/x');
  assert.match(addressOf(page('fine')), /^file:.*fine\.html$/);
});

describe('a browser that never answers', () => {
  it('is closed, and says how to wait longer', { skip: process.platform === 'win32' }, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ojo-mute-'));
    const [mute, pid] = [join(dir, 'browser'), join(dir, 'pid')];
    await writeFile(mute, `#!/bin/sh\necho $$ > "${pid}"\nexec sleep 60\n`, { mode: 0o755 });
    process.env.OJO_PATIENCE = '0.5';
    try {
      await assert.rejects(launch(mute), /did not answer in 2 seconds.*OJO_PATIENCE/);
      const id = Number(await readFile(pid, 'utf8'));
      assert.throws(() => process.kill(id, 0), 'nothing is left running');
    } finally {
      delete process.env.OJO_PATIENCE;
      await rm(dir, { recursive: true, force: true });
    }
  });
});
