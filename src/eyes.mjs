/**
 * What looks at the page from inside. It travels to the browser as text, so it can use nothing from this file's outside.
 * Boxes are in pixels of the screen, as getBoundingClientRect gives them.
 */
export function eyes({ phone, ignore }) {
  const html = document.documentElement;
  const page = document.scrollingElement ?? html;
  const SKIP = /^(script|style|template|noscript|head|title|iframe|object|option|datalist)$/;
  const CONTROLS = ['a[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea', 'summary', ...['button', 'link', 'tab', 'menuitem', 'checkbox', 'radio', 'switch'].map((role) => `[role="${role}"]`)].join(', ');
  const TYPED = 'textarea, input:not([type]), ' + ['text', 'search', 'email', 'tel', 'url', 'password', 'number', 'date', 'time'].map((type) => `input[type="${type}"]`).join(', ');
  const FIELDS = `select, ${TYPED}`;
  const round = Math.round;
  const css = (el, pseudo) => getComputedStyle(el, pseudo);
  const up = (el) => el.assignedSlot ?? el.parentElement ?? el.getRootNode().host ?? null;
  const inside = (el, outer) => {
    for (let a = el; a; a = up(a)) if (a === outer) return true;
    return false;
  };
  const nearest = (el, test) => {
    for (let a = el; a && a !== document.body && a !== html; a = up(a)) if (test(a)) return a;
    return null;
  };
  const sticks = (el) => nearest(el, (a) => /fixed|sticky/.test(css(a).position));
  const shown = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  /** The next drawing. Without a screen, a browser with nothing to draw takes more than 100 ms to call back. */
  const frame = () => new Promise((done) => {
    requestAnimationFrame(done);
    setTimeout(done, 25);
  });

  /* ---- What the page has ---- */

  let list = null; // every element, from one question of the program to the next
  function all() {
    if (list) return list;
    const found = [];
    const walk = (node) => {
      for (const el of node.children) {
        if (SKIP.test(el.localName) || (ignore && el.matches(ignore))) continue;
        found.push(el);
        if (el.localName === 'svg') continue;
        if (el.shadowRoot) walk(el.shadowRoot);
        walk(el);
      }
    };
    walk(document.body);
    return (list = found);
  }
  const near = ({ top, bottom }) => bottom > 0 && top < innerHeight;

  /** The dialog that stops the rest of the page. What is outside of it cannot be pressed, on purpose. */
  const modal = () => all().findLast((el) => el.matches(':modal'));
  const stopped = (el, by) => (by && !inside(el, by)) || nearest(el, (a) => a.inert);

  const controls = (onScreen) => all().filter((el) => el.matches(CONTROLS) && !el.matches(':disabled, [aria-disabled="true"]') && (!onScreen || near(el.getBoundingClientRect())) && shown(el));

  /** The texts that an element holds itself, without those of its children. In a web component, they come through a slot. */
  const wordsOf = (el) =>
    [...(el.shadowRoot ?? el).childNodes]
      .flatMap((node) => (node.localName === 'slot' ? node.assignedNodes() : [node]))
      .filter((node) => node.nodeType === Node.TEXT_NODE && /[\p{L}\p{N}]/u.test(node.data));
  const range = document.createRange();
  function linesOf(el) {
    const lines = [];
    if (!el.firstChild) return lines;
    for (const node of wordsOf(el)) {
      range.selectNodeContents(node);
      for (const { left, top, right, bottom } of range.getClientRects()) {
        if (right - left < 1 || bottom - top < 1) continue;
        const last = lines.at(-1);
        if (last && Math.abs(last.top - top) < 1 && Math.abs(last.bottom - bottom) < 1) Object.assign(last, { left: Math.min(last.left, left), right: Math.max(last.right, right) });
        else lines.push({ left, top, right, bottom });
      }
    }
    return lines;
  }

  const texts = (onScreen) =>
    all().flatMap((el) => {
      const lines = linesOf(el);
      if (onScreen && !lines.some(near)) return [];
      const drawing = () => /icon|symbol/i.test(css(el).fontFamily); // fonts that draw an icon for a word
      return lines.length && shown(el) && !drawing() ? [{ el, lines }] : [];
    });

  /** What a field shows in place of its value. */
  function hint(el) {
    if (!el.placeholder || el.value || !shown(el)) return null;
    const [box, s] = [el.getBoundingClientRect(), css(el)];
    const [left, right] = [box.left + el.clientLeft + parseFloat(s.paddingLeft), box.right - el.clientLeft - parseFloat(s.paddingRight)];
    pen.font = s.font;
    const middle = el.localName === 'textarea' ? box.top + parseFloat(s.paddingTop) + parseFloat(s.fontSize) * 0.7 : (box.top + box.bottom) / 2;
    const half = parseFloat(s.fontSize) * 0.6;
    return { left, right, room: right - left, width: pen.measureText(el.placeholder).width, top: middle - half, bottom: middle + half };
  }

  /* ---- How to call it ---- */

  let scroller = page; // what moves when people scroll: the page, or a box that fills it
  const refs = [];
  const quote = (el) => {
    const text = (el.labels?.[0]?.textContent.trim() || el.placeholder || el.getAttribute('aria-label') || el.alt || el.innerText || wordsOf(el).map(({ data }) => data).join(' ') || el.title || '').replace(/\s+/g, ' ').trim();
    return text.length > 60 ? `${text.slice(0, 57).trimEnd()}…` : text;
  };
  const short = (el) => {
    const id = el.id && !/\d{3}|[^\w-]/.test(el.id) ? `#${el.id}` : '';
    return el.localName + (id || [...el.classList].filter((name) => /^[a-z][\w-]*$/i.test(name)).slice(0, 2).map((name) => `.${name}`).join(''));
  };
  function selector(el) {
    if (el === html || el === document.body) return el.localName;
    const parts = [];
    for (let a = el; a && a !== document.body && a !== html && parts.length < 5; a = a.parentElement) {
      const twins = [...(a.parentNode?.children ?? [])].filter((b) => b.localName === a.localName);
      const alike = twins.filter((b) => short(b) === short(a)).length > 1;
      parts.unshift(short(a) + (alike ? `:nth-of-type(${twins.indexOf(a) + 1})` : ''));
      if (el.getRootNode().querySelectorAll(parts.join(' > ')).length === 1) break;
    }
    return parts.join(' > ');
  }
  const subject = (text, el) => (text ? `“${text}”` : selector(el));
  /**
   * One problem. `says` goes on from the name of the element, or is a whole sentence when the page itself has it.
   * Those of the same `kind` are told together, and `weight` says which one is the worst.
   */
  const problem = (check, level, el, says, fix, { weight = 0, kind, text = el === html ? '' : quote(el) } = {}) => ({
    check, level, fix, text, weight,
    message: el === html ? says : `${subject(text, el)} ${says}`,
    selector: el === html ? '' : selector(el),
    kind: kind ?? [el.parentElement, el].map((part) => part && short(part).replace(/#.*/, '')).join('>'),
    ref: refs.push(el) - 1,
    y: scroller.scrollTop,
  });

  /* ---- Where things can be seen ---- */

  const pen = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  const known = new Map();
  /** Any CSS color as the browser paints it: red, green, blue and how solid it is. */
  function paint(color) {
    if (!known.has(color)) {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = color;
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
      known.set(color, [r, g, b, a / 255]);
    }
    return known.get(color);
  }

  const framed = (s) => s.transform !== 'none' || s.translate !== 'none' || s.filter !== 'none' || s.perspective !== 'none' || /paint|layout|strict|content/.test(s.contain);

  /**
   * The part of the screen where what is inside `el` can be seen, and who sets the limit on each side.
   * A box that scrolls sets none, because people can reach what it holds. `now` is what can be seen without that.
   */
  function reach(el) {
    const now = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    const clip = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity, x: null, y: null, now };
    let [freeX, freeY, placed, fixed] = [false, false, null, false];
    for (let a = el; a && a !== document.body && a !== html; a = up(a)) {
      const s = css(a);
      if (placed && !framed(s) && (placed === 'fixed' || s.position === 'static')) continue; // not the one that holds it
      placed = /absolute|fixed/.test(s.position) ? s.position : null;
      fixed ||= placed === 'fixed';
      clip.moves ||= s.transform !== 'none' || s.translate !== 'none' || s.animationName !== 'none';
      clip.fades ||= s.maskImage !== 'none';
      if (/^(inline|contents)$/.test(s.display) || (s.overflowX === 'visible' && s.overflowY === 'visible')) continue;
      if (a.clientWidth <= 2 || a.clientHeight <= 2) clip.nothing = true; // the usual way to leave a text only for screen readers
      const box = a.getBoundingClientRect();
      const [left, top] = [box.left + a.clientLeft, box.top + a.clientTop];
      if (s.overflowX !== 'visible') Object.assign(now, { left: Math.max(now.left, left), right: Math.min(now.right, left + a.clientWidth) });
      if (s.overflowY !== 'visible') Object.assign(now, { top: Math.max(now.top, top), bottom: Math.min(now.bottom, top + a.clientHeight) });
      if (/auto|scroll/.test(s.overflowX) && a.scrollWidth > a.clientWidth + 1) freeX = true;
      if (/auto|scroll/.test(s.overflowY) && a.scrollHeight > a.clientHeight + 1) freeY = true;
      if (!freeX && s.overflowX !== 'visible') {
        if (left > clip.left) clip.left = left;
        if (left + a.clientWidth < clip.right) [clip.right, clip.x] = [left + a.clientWidth, a];
      }
      if (!freeY && s.overflowY !== 'visible') {
        if (top > clip.top) clip.top = top;
        if (top + a.clientHeight < clip.bottom) [clip.bottom, clip.y] = [top + a.clientHeight, a];
      }
    }
    if (!freeX && (fixed || !sideways())) {
      clip.left = Math.max(clip.left, 0);
      if (html.clientWidth < clip.right) [clip.right, clip.x] = [html.clientWidth, html];
    }
    return clip;
  }

  /** How far the page moves sideways. */
  let wide = null;
  function sideways() {
    if (wide === null) {
      const start = page.scrollLeft;
      page.scrollLeft = 1e6;
      wide = page.scrollLeft;
      page.scrollLeft = -1e6;
      wide = Math.abs(page.scrollLeft) > wide ? page.scrollLeft : wide;
      page.scrollLeft = start;
    }
    return Math.abs(wide) > 1 ? wide : 0;
  }

  /** The closest box around a text that people can see: it has a color, a border or a shadow. */
  function boxOf(el) {
    for (let a = el; a && a !== document.body && a !== html; a = up(a)) {
      const s = css(a);
      if (s.display !== 'inline' && s.display !== 'contents') {
        if (s.overflowX !== 'visible' || s.overflowY !== 'visible') return null;
        const borders = ['Top', 'Right', 'Bottom', 'Left'].filter((side) => parseFloat(s[`border${side}Width`]) >= 1 && paint(s[`border${side}Color`])[3] > 0.15);
        const [color, behind] = [paint(s.backgroundColor), paint(css(nearest(up(a) ?? html, (b) => paint(css(b).backgroundColor)[3] > 0.5) ?? document.body).backgroundColor)];
        const colored = color[3] > 0.15 && (behind[3] < 0.5 ? Math.min(...color.slice(0, 3)) < 250 : color.slice(0, 3).some((c, i) => Math.abs(c - behind[i]) > 6));
        if (borders.length > 2 || colored || s.boxShadow !== 'none') return a;
      }
      if (/absolute|fixed/.test(s.position) || s.float !== 'none' || framed(s)) return null;
    }
    return null;
  }

  /* ---- Checks of the whole page ---- */

  function widthFix(el, isText) {
    const [s, parent] = [css(el), el.parentElement ? css(el.parentElement) : null];
    if (isText) return s.whiteSpaceCollapse !== 'collapse' ? 'give it overflow-x: auto' : s.textWrapMode === 'nowrap' ? 'let it wrap: remove white-space: nowrap' : 'let long words break: overflow-wrap: anywhere';
    if (/^(img|video|canvas|svg|iframe|embed)$/.test(el.localName)) return 'max-width: 100%';
    if (el.localName === 'table') return 'put it in a box with overflow-x: auto';
    if (el.localName === 'pre') return 'overflow-x: auto';
    if (/absolute|relative/.test(s.position) && (s.left !== 'auto' || s.right !== 'auto')) return `it is moved with position: ${s.position}: bring it in, or give its parent overflow: clip`;
    if (parent && /flex/.test(parent.display) && parent.flexWrap === 'nowrap' && el.parentElement.children.length > 1) return 'let the row wrap (flex-wrap: wrap), or let its parts shrink (min-width: 0)';
    if (parent && /grid/.test(parent.display)) return 'let the column shrink: minmax(0, 1fr), or min-width: 0 here';
    if (el.getBoundingClientRect().width === innerWidth) return 'width: 100% in place of 100vw';
    return 'max-width: 100%';
  }

  function checkWidth() {
    const extra = sideways();
    if (!extra) return [];
    page.scrollLeft = 0;
    const past = (box) => (extra < 0 ? -box.left : box.right - html.clientWidth);
    const guilty = [];
    for (const el of all()) {
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height || nearest(el, (a) => css(a).position === 'fixed')) continue;
      const parent = up(el);
      const top = !parent || parent === document.body || past(parent.getBoundingClientRect()) <= 1;
      const isText = past(box) <= 1;
      const by = isText ? Math.max(0, ...linesOf(el).map(past)) : top ? past(box) : 0;
      const clip = by > 1 && reach(isText ? el : parent ?? el);
      if (by > 1 && !clip.x && (clip.right === Infinity || clip.right > html.clientWidth + 1)) guilty.push({ el, by, isText });
    }
    guilty.sort((a, b) => b.by - a.by);
    const message = (by) => `makes the page scroll sideways: it goes ${round(by)} px past the edge of the screen`;
    if (!guilty.length) return [problem('sideways', 'error', html, `The page scrolls ${round(Math.abs(extra))} px sideways, and nothing that can be seen explains it`, 'look for an empty or hidden box that is wider than the screen')];
    return guilty.slice(0, 5).map(({ el, by, isText }) => problem('sideways', 'error', el, message(by), widthFix(el, isText), { weight: by, ...(!isText && { text: '' }) }));
  }

  function checkCut(guilty) {
    const problems = [];
    for (const { el, lines } of texts()) {
      const clip = reach(el);
      if (clip.nothing || clip.fades || guilty.has(el)) continue;
      let [x, y, seen, hidden] = [0, 0, 0, 0];
      for (const line of lines) {
        const [width, height] = [line.right - line.left, line.bottom - line.top];
        const [w, h] = [Math.min(line.right, clip.right) - Math.max(line.left, clip.left), Math.min(line.bottom, clip.bottom) - Math.max(line.top, clip.top)];
        if (w <= 1 || h <= height * 0.15) hidden += w > 1 ? 1 : 0;
        else {
          seen++;
          x = Math.max(x, width - w);
          y = Math.max(y, (height - h) / height);
        }
      }
      if (!seen) continue;
      const wanted = (side) => clip[side] && clip[side] !== html && (side === 'x' ? css(clip.x).textOverflow !== 'clip' : css(clip.y).webkitLineClamp !== 'none');
      if (x > 3 && clip.x && !wanted('x') && !clip.moves) {
        const edge = clip.x === html;
        problems.push(problem('cut', 'error', el, `is cut: ${round(x)} px of it cannot be seen${edge ? ', past the edge of the screen' : ''}`,
          css(el).textWrapMode === 'nowrap' ? 'let it wrap (white-space: normal), or end it with text-overflow: ellipsis' : edge ? 'let it wrap or shrink: max-width: 100%, and min-width: 0 in a row' : 'overflow-wrap: anywhere, or more room', { weight: x }));
      } else if ((y > 0.25 || hidden) && clip.y && !wanted('y')) {
        const small = clip.y.clientHeight < (lines[0].bottom - lines[0].top) * 5;
        problems.push(problem('cut', small ? 'error' : 'warning', el, hidden ? `is cut: ${hidden} of its ${lines.length} lines cannot be seen` : `is cut: ${round(y * 100)} % of a line cannot be seen`,
          `let ${clip.y === el ? 'it' : selector(clip.y)} grow: min-height in place of height`, { weight: y + hidden }));
      } else {
        const box = boxOf(el);
        if (!box) continue;
        const edge = box.getBoundingClientRect();
        const out = lines.filter((line) => line.right > 0 && line.left < edge.right && line.right > edge.left && line.right > clip.left && line.left < clip.right && line.bottom > clip.top && line.top < clip.bottom);
        const [byX, byY] = [Math.max(0, ...out.map((line) => Math.max(line.right - edge.right, edge.left - line.left))), Math.max(0, ...out.map((line) => Math.max(line.bottom - edge.bottom, edge.top - line.top) / (line.bottom - line.top)))];
        if (byX > 2 || byY > 0.3) {
          problems.push(problem('spill', 'error', el, `sticks out of its box${byX > 2 ? `: ${round(byX)} px` : ''}`,
            byX > 2 ? (css(el).textWrapMode === 'nowrap' ? 'let it wrap (white-space: normal), or let the box grow' : 'let long words break (overflow-wrap: anywhere), or let the box grow') : `let ${box === el ? 'it' : selector(box)} grow: min-height in place of height`, { weight: byX || byY }));
        }
      }
    }
    for (const el of all().filter((el) => el.matches(FIELDS))) {
      const text = hint(el);
      if (text && text.room > 20 && text.width > text.room + 4 && el.localName !== 'textarea') problems.push(problem('cut', 'warning', el, `is cut: ${round(text.width - text.room)} px of this hint cannot be seen`, 'a shorter placeholder, or a wider field', { weight: text.width - text.room, text: el.placeholder }));
    }
    return problems;
  }

  /** Who keeps the page from scrolling when there is more of it below the screen: html, body, or nobody. */
  function lock() {
    if (scroller !== page || page.scrollHeight <= page.clientHeight + 4) return null;
    const who = css(html).overflowY === 'visible' ? document.body : html; // without one of its own, html takes the overflow of body
    return /hidden|clip/.test(css(who).overflowY) ? who : null;
  }
  const screenful = (el) => {
    const box = el.getBoundingClientRect();
    return (Math.min(box.right, innerWidth) - Math.max(box.left, 0)) * (Math.min(box.bottom, innerHeight) - Math.max(box.top, 0)) > 0.4 * innerWidth * innerHeight;
  };
  /** Something that stays over most of the screen, such as a notice of cookies or an open menu: the page waits behind it, on purpose. */
  const curtain = () => under(innerWidth / 2, innerHeight / 2).map((el) => nearest(el, (a) => css(a).position === 'fixed')).find((el) => el && screenful(el));

  /**
   * What is below the end of a screen where nothing scrolls: nobody can get there. The end is that of the page, or that of
   * a box that fills the screen and cuts what does not fit. A menu or a sheet that waits out of the screen is not in the flow.
   */
  function checkBelow() {
    if (scroller !== page || modal()) return [];
    const locked = lock();
    const still = page.scrollHeight <= page.clientHeight + 4;
    if (!locked && !still) return [];
    const endOf = (box) => box.getBoundingClientRect().top + box.clientTop + box.clientHeight;
    const own = css(html).overflowY !== 'visible'; // body cuts what is in it only when html has an overflow of its own
    const wallOf = (el, top) => {
      for (let a = el; a && a !== html; a = up(a)) {
        const s = css(a);
        if (a !== el && (a !== document.body || own)) {
          if (/auto|scroll/.test(s.overflowY) && a.scrollHeight > a.clientHeight + 1) return null; // people get there
          if (/hidden|clip/.test(s.overflowY)) return still && screenful(a) && top >= endOf(a) - 1 ? a : null;
        }
        if (/absolute|fixed|sticky/.test(s.position) || framed(s) || s.animationName !== 'none') return null;
      }
      return locked && top >= innerHeight - 1 ? locked : null;
    };
    const [problems, over] = [[], curtain()];
    for (const el of new Set([...controls(), ...texts().map(({ el }) => el)])) {
      const box = el.getBoundingClientRect();
      if (box.width < 2 || box.height < 2 || (over && !inside(el, over))) continue;
      const wall = wallOf(el, box.top);
      if (!wall) continue;
      const [end, whole] = [wall === locked ? innerHeight : endOf(wall), wall === locked || wall === document.body];
      problems.push(problem('cut', 'error', el, `cannot be reached: it starts ${round(box.top - end)} px below the end of ${whole ? 'the screen' : selector(wall)}, and nothing scrolls`,
        `let ${whole ? wall.localName : selector(wall)} scroll: overflow-y: auto in place of ${css(wall).overflowY}`, { kind: 'below', weight: box.top - end + (el.matches(CONTROLS) ? 1e6 : 0) }));
    }
    return problems;
  }

  /** The size of the file. The one that the element gives is another when it has a srcset. */
  const fileSize = (el) => new Promise((done) => {
    const file = new Image();
    file.onload = file.onerror = () => done(file.naturalWidth || Infinity);
    setTimeout(done, 3000, Infinity);
    file.src = el.currentSrc;
  });

  async function checkImages() {
    const each = await Promise.all(all().filter((el) => el.localName === 'img' && shown(el)).map(checkImage));
    return each.flat();
  }

  async function checkImage(el) {
    const kind = (what) => `${what}|${short(el).replace(/#.*/, '')}`;
    if (el.complete && !el.naturalWidth && (el.currentSrc || el.getAttribute('src'))) return [{ ...problem('image', 'error', el, 'is a picture that does not load', `check its address: ${(el.currentSrc || el.src).slice(0, 120)}`, { kind: kind('lost') }), address: el.currentSrc || el.src }];
    const s = css(el);
    const [width, height] = [el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight), el.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom)];
    if (!el.naturalWidth || width < 24 || height < 24 || /\.svg|svg\+xml/.test(el.currentSrc)) return [];
    const stretch = width / height / (el.naturalWidth / el.naturalHeight);
    if (s.objectFit === 'fill' && Math.abs(Math.log(stretch)) > 0.06) return [problem('image', 'warning', el, `is a stretched picture: ${round((Math.max(stretch, 1 / stretch) - 1) * 100)} % too ${stretch > 1 ? 'wide' : 'tall'}`, 'object-fit: cover, or height: auto', { weight: Math.abs(Math.log(stretch)), kind: kind('stretched') })];
    let blur = (s.objectFit === 'contain' ? Math.min : Math.max)(width / el.naturalWidth, height / el.naturalHeight);
    if (blur <= 1.5) return [];
    const file = await fileSize(el);
    blur *= el.naturalWidth / file;
    return blur > 1.5 ? [problem('image', 'warning', el, `is a blurry picture: a file ${file} px wide, shown at ${round(width)} px`, 'use a larger file', { weight: blur, kind: kind('blurry') })] : [];
  }

  function checkPhone() {
    const problems = [];
    const tag = document.querySelector('meta[name="viewport" i]')?.content;
    if (!tag) problems.push(problem('viewport', 'error', html, 'Phones show this page as a tiny copy of the desktop one', '<meta name="viewport" content="width=device-width, initial-scale=1">'));
    else if (/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0*)?\s*(,|$)/.test(tag)) problems.push(problem('viewport', 'warning', html, 'People cannot zoom in', 'remove user-scalable and maximum-scale from the viewport tag'));
    for (const el of all()) {
      if (!el.matches(FIELDS) || !shown(el)) continue;
      const size = parseFloat(css(el).fontSize);
      if (size < 16) problems.push(problem('field', 'warning', el, `makes an iPhone zoom in when it is touched: its letters are ${+size.toFixed(1)} px`, 'font-size: 16px or more', { kind: 'field', weight: -size }));
    }
    // The rule of WCAG 2.2 for the size of what is touched: 24 px, or nothing else within 24 px.
    const areas = controls().map((el) => {
      const boxes = [el, ...(el.labels ?? [])].map((part) => part.getBoundingClientRect()).filter((box) => box.width && box.height);
      const larger = ['::before', '::after'].some((part) => css(el, part).position === 'absolute' && parseFloat(css(el, part).width) >= 24 && parseFloat(css(el, part).height) >= 24);
      const [left, top, right, bottom] = [Math.min(...boxes.map((b) => b.left)), Math.min(...boxes.map((b) => b.top)), Math.max(...boxes.map((b) => b.right)), Math.max(...boxes.map((b) => b.bottom))];
      return { el, left, top, right, bottom, x: (left + right) / 2, y: (top + bottom) / 2, small: !larger && (right - left < 23.5 || bottom - top < 23.5) };
    }).filter(({ left, right }) => right > left);
    for (const a of areas) {
      if (!a.small || reach(a.el).nothing) continue;
      if (css(a.el).display === 'inline') {
        const block = nearest(a.el, (part) => !/^(inline|contents)$/.test(css(part).display)) ?? document.body;
        const letters = (el) => el.textContent.replace(/[^\p{L}\p{N}]/gu, '').length;
        if (letters(block) - [...block.querySelectorAll('a, button')].reduce((sum, link) => sum + letters(link), 0) > 2) continue; // a link in a sentence
      }
      const close = areas.find((b) => b.el !== a.el && !inside(b.el, a.el) && !inside(a.el, b.el) && (b.small ? Math.hypot(a.x - b.x, a.y - b.y) < 24 : Math.hypot(Math.max(b.left - a.x, 0, a.x - b.right), Math.max(b.top - a.y, 0, a.y - b.bottom)) < 12));
      if (close) problems.push(problem('touch', 'warning', a.el, `is hard to touch: ${round(a.right - a.left)} × ${round(a.bottom - a.top)} px, and another one is right next to it`, 'at least 24 × 24 px, and 44 × 44 is comfortable: add padding', { kind: a.el.localName, weight: -(a.right - a.left) * (a.bottom - a.top) }));
    }
    return problems;
  }

  /** Go to a text and see whether it is painted there: some are only for a screen reader, or wait behind something else. */
  function painted(el) {
    el.scrollIntoView({ block: 'center' });
    page.scrollLeft = 0;
    const [{ now }, own] = [reach(el), el.getBoundingClientRect()]; // outside of its own box, a browser does not say whose the letters are
    return linesOf(el).some((line) => {
      const [left, right] = [Math.max(line.left, now.left, own.left), Math.min(line.right, now.right, own.right)];
      const [top, bottom] = [Math.max(line.top, now.top, own.top), Math.min(line.bottom, now.bottom, own.bottom)];
      return right - left > 1 && bottom - top > 1 && !hider(el, (left + right) / 2, (top + bottom) / 2);
    });
  }

  /* ---- Checks of what is on the screen ---- */

  const wear = (sheet, on) => {
    for (const root of [document, ...all().flatMap((el) => el.shadowRoot ?? [])]) {
      root.adoptedStyleSheets = [...root.adoptedStyleSheets.filter((other) => other !== sheet), ...(on ? [sheet] : [])];
    }
  };
  const sheet = (rules) => {
    const made = new CSSStyleSheet();
    made.replaceSync(rules);
    return made;
  };
  const calm = sheet('*, ::before, ::after { content-visibility: visible !important; scroll-behavior: auto !important; caret-color: transparent !important }');
  const solid = sheet('* { pointer-events: auto !important }');
  const blank = sheet('*, ::placeholder { -webkit-text-fill-color: transparent !important; transition: none !important }');

  /** Everything under a point, from the top down, going into web components. */
  function under(x, y, root = document) {
    return root.elementsFromPoint(x, y).filter((el) => el.getRootNode() === root).flatMap((el) => (el.shadowRoot ? [...under(x, y, el.shadowRoot), el] : [el]));
  }
  const filled = (s) => paint(s.backgroundColor)[3] > 0.8 || (s.backgroundImage !== 'none' && !/text/.test(s.backgroundClip));
  const covers = (el) => shown(el) && !films.has(el) && (/^(img|video|canvas)$/.test(el.localName) || filled(css(el)));
  /**
   * How a layer that stays while the page moves hides what goes behind it: 'whole', as a bar of glass does, or 'soft',
   * as a shade that ends in nothing. Nobody reads what is there.
   */
  function veil(el) {
    if (!shown(el) || films.has(el) || !sticks(el)) return null;
    const { width } = el.getBoundingClientRect();
    const parts = [css(el), ...['::before', '::after'].map((part) => css(el, part)).filter((s) => s.content !== 'none' && s.position === 'absolute' && parseFloat(s.width) > width * 0.9)]
      .filter((s) => s.backdropFilter !== 'none' || filled(s));
    if (!parts.length) return null;
    return parts.some((s) => s.maskImage === 'none' && !/rgba\([^)]*, 0(\.\d+)?\)|\/ 0(\.\d+)?\)/.test(s.backgroundImage)) ? 'whole' : 'soft';
  }
  /** The half of a shade that is next to the edge of the screen, where it is not so soft. */
  function deep(el, y) {
    const { top, bottom } = el.getBoundingClientRect();
    return top < innerHeight - bottom ? y < (top + bottom) / 2 : y > (top + bottom) / 2;
  }
  /** Who hides `el` at this point: nobody (null), or the one on top. */
  function hider(el, x, y) {
    for (const top of under(x, y)) {
      if (top === el) return null;
      const how = inside(el, top) ? null : veil(top);
      if (how ? how === 'whole' || deep(top, y) : covers(top)) return top;
    }
    return html;
  }
  /** Something soft is over it: its letters are not as pale as they look there. */
  function dimmed(el, x, y) {
    for (const top of under(x, y)) {
      if (top === el) return false;
      if (!inside(el, top) && veil(top)) return true;
    }
    return false;
  }
  /** Layers over the whole screen that let every press through, such as a grain or a glow: people see the page behind them. */
  const films = new Set();
  function findFilms() {
    films.clear();
    for (const el of all()) {
      const s = css(el);
      if (s.pointerEvents !== 'none' || !/fixed|absolute/.test(s.position) || el.innerText?.trim()) continue;
      const box = el.getBoundingClientRect();
      if (box.width * box.height > 0.5 * innerWidth * innerHeight && paint(s.backgroundColor)[3] <= 0.8) films.add(el);
    }
  }

  const pressed = new Map(); // the controls and the texts that were on the screen, and who covered them. Nobody, once seen
  const read = new Map();
  const seen = new WeakMap(); // the lines of each text that were already looked at
  /** What is open over the page for a while, such as a menu or a notice: what it covers waits behind it, on purpose. */
  const passing = (el) => {
    for (let a = el; a; a = up(a)) if (a.matches(':popover-open')) return true;
    return false;
  };
  const blocked = (watched, el, by) => {
    if (watched.get(el) !== null && !passing(by)) watched.set(el, by);
  };

  function lookControls() {
    const open = modal();
    for (const el of controls(true)) {
      if (stopped(el, open)) continue;
      const box = el.getBoundingClientRect();
      const clip = reach(el);
      if (clip.nothing || box.width < 4 || box.height < 4) continue;
      const points = [[0.5, 0.5], [0.2, 0.25], [0.8, 0.25], [0.2, 0.75], [0.8, 0.75]].map(([x, y]) => [box.left + box.width * x, box.top + box.height * y]);
      const [[x, y]] = points;
      if (x < clip.now.left || y < clip.now.top || x > clip.now.right || y > clip.now.bottom) continue;
      let by = null;
      const free = points.some(([x, y]) => {
        const [hit] = under(x, y);
        if (!hit || inside(hit, el) || inside(el, hit) || [...(el.labels ?? [])].some((label) => inside(hit, label))) return true;
        const link = nearest(hit, (a) => a.localName === 'a');
        if (el.href && link?.href === el.href) return true;
        by ??= sticks(hit) ?? hit;
        return false;
      });
      if (free) pressed.set(el, null);
      else blocked(pressed, el, by);
    }
  }

  function lookTexts() {
    const [now, news] = [[], []];
    const open = modal();
    for (const { el, lines } of texts(true)) {
      if (stopped(el, open)) continue;
      const s = css(el);
      const clip = reach(el);
      if (clip.nothing) continue;
      const done = seen.get(el) ?? new Set();
      seen.set(el, done);
      lines.forEach((line, i) => {
        const box = { left: Math.max(line.left, clip.now.left), top: Math.max(line.top, clip.now.top), right: Math.min(line.right, clip.now.right), bottom: Math.min(line.bottom, clip.now.bottom) };
        const [width, y] = [box.right - box.left, (box.top + box.bottom) / 2];
        if (width < 2 || box.bottom - box.top < Math.max(4, 0.6 * Math.min(line.bottom - line.top, Math.min(line.bottom, clip.bottom) - Math.max(line.top, clip.top)))) return;
        const points = [[0.5, 0], [0.1, -0.3], [0.9, -0.3], [0.1, 0.3], [0.9, 0.3]].map(([across, down]) => [box.left + width * across, y + (box.bottom - box.top) * down]);
        const by = points.map(([x, y]) => hider(el, x, y)).find(Boolean);
        if (by && sticks(by) && !sticks(el)) return blocked(read, el, sticks(by));
        if (by) return void read.set(el, null); // on purpose: one of several slides, or a panel that is closed
        read.set(el, null);
        now.push({ el, box });
        if (done.has(i) || points.some(([x, y]) => dimmed(el, x, y))) return;
        done.add(i);
        news.push({ el, box, s, color: s.webkitTextFillColor });
      });
    }
    for (const el of all()) {
      if (!el.matches(FIELDS) || seen.has(el) || stopped(el, open)) continue;
      const box = hint(el);
      if (!box || box.top < 0 || box.bottom > innerHeight || hider(el, (box.left + box.right) / 2, (box.top + box.bottom) / 2)) continue;
      seen.set(el, new Set());
      news.push({ el, box: { ...box, right: Math.min(box.right, box.left + box.width) }, s: css(el), color: css(el, '::placeholder').color, faint: css(el, '::placeholder').opacity, hint: el.placeholder });
    }
    return { now, news };
  }

  /** What the letters of a text need to be read: their color as it is painted, and the contrast that WCAG asks for. */
  function letters({ el, box, s, color, hint, faint = 1 }) {
    let [r, g, b, alpha] = paint(color);
    alpha *= faint;
    for (let a = el; a; a = up(a)) {
      const { opacity, filter, mixBlendMode } = css(a);
      if (a.matches(':disabled, [aria-disabled="true"], [aria-hidden="true"], [inert]') || /invert|brightness|contrast|grayscale|sepia|hue|saturate/.test(filter) || mixBlendMode !== 'normal') return null;
      alpha *= opacity;
    }
    if (alpha < 0.05 || el.closest('label')?.control?.disabled) return null;
    const size = parseFloat(s.fontSize);
    return { ref: refs.push(el) - 1, y: scroller.scrollTop, hint, box, color: [r, g, b, alpha], need: size >= 24 || (size >= 18.66 && s.fontWeight >= 700) ? 3 : 4.5 };
  }

  function checkOverlap(now) {
    const problems = [];
    now.sort((a, b) => a.box.top - b.box.top);
    now.forEach((a, i) => {
      for (let j = i + 1; j < now.length && now[j].box.top < a.box.bottom; j++) {
        const b = now[j];
        const [left, right] = [Math.max(a.box.left, b.box.left), Math.min(a.box.right, b.box.right)];
        const high = Math.min(a.box.bottom, b.box.bottom) - b.box.top;
        if (right - left < 4 || high < 0.4 * Math.min(a.box.bottom - a.box.top, b.box.bottom - b.box.top) || inside(a.el, b.el) || inside(b.el, a.el)) continue;
        if (!!sticks(a.el) !== !!sticks(b.el) || a.el.textContent === b.el.textContent || a.el.closest('[aria-hidden="true"]') || b.el.closest('[aria-hidden="true"]')) continue;
        const [x, y] = [(left + right) / 2, b.box.top + high / 2];
        if (hider(a.el, x, y) || hider(b.el, x, y)) continue;
        const loose = [b.el, a.el].map((el) => nearest(el, (part) => css(part).position === 'absolute' && !inside(el === a.el ? b.el : a.el, part))).find(Boolean);
        const [on, other] = [b.el, a.el];
        problems.push(problem('overlap', 'error', on, `is on top of ${subject(quote(other), other)}`, loose ? `${selector(loose)} is out of the flow (position: absolute): keep room for it, or put it back` : 'look for a negative margin, a fixed height or a transform', { weight: high, kind: `${short(on)}|${short(other)}` }));
      }
    });
    return problems;
  }

  /* ---- Where the keyboard is ---- */

  const stops = []; // one control of each kind that the keyboard stops at
  const holder = () => {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el;
  };
  const kindOf = (el) => [up(el), el].map((part) => part && short(part).replace(/#.*/, '')).join('>');

  /* ---- What the program asks for ---- */

  return {
    /** Load what only loads when somebody gets there, and go back to the top. */
    async wake() {
      wear(calm, true);
      await document.fonts.ready;
      if (page.scrollHeight <= page.clientHeight + 4) {
        const area = (el) => Math.min(el.clientWidth, innerWidth) * Math.min(el.clientHeight, innerHeight);
        const boxes = [document.body, ...all()].filter((el) => /auto|scroll/.test(css(el).overflowY) && el.scrollHeight > el.clientHeight + 4 && area(el) > 0.4 * innerWidth * innerHeight);
        scroller = boxes.sort((a, b) => area(b) - area(a))[0] ?? page;
      }
      for (let y = 0, i = 0; y < scroller.scrollHeight && i < 40; y += innerHeight * 0.8, i++) {
        scroller.scrollTop = y;
        await frame();
        await frame();
      }
      const waiting = [...document.images].filter((image) => !image.complete && image.checkVisibility()).map((image) => new Promise((done) => { image.onload = image.onerror = done; }));
      await Promise.race([Promise.all(waiting), new Promise((done) => setTimeout(done, 4000))]);
      scroller.scrollTop = 0;
      await this.still();
    },
    /** Take every animation to its end, and stop those that have none. */
    async still() {
      await frame(); // the page finds out that it moved
      await frame(); // and answers
      const moving = document.getAnimations().filter(({ timeline, playState }) => timeline === document.timeline && playState !== 'paused');
      for (const animation of moving) {
        try {
          if (animation.effect.getComputedTiming().endTime === Infinity) animation.pause();
          else animation.finish();
        } catch {} // it was cancelled meanwhile
      }
      if (moving.length) await frame();
    },
    /** What moved on its own while the page was loading: before `until`, in milliseconds, and with nobody touching it. */
    async jumps(until) {
      const list = await new Promise((done) => {
        setTimeout(done, 200, []);
        new PerformanceObserver((entries) => done(entries.getEntries())).observe({ type: 'layout-shift', buffered: true });
      });
      const early = list.filter(({ startTime, hadRecentInput }) => startTime < until && !hadRecentInput);
      const total = early.reduce((sum, { value }) => sum + value, 0);
      if (total < 0.1) return [];
      const how = ({ previousRect: a, currentRect: b }) => (a.width && b.width ? Math.hypot(b.left - a.left, b.top - a.top) : 0);
      const [worst] = early.flatMap(({ sources }) => [...sources]).filter(({ node }) => node?.isConnected).sort((a, b) => how(b) - how(a));
      const el = worst?.node instanceof Element ? worst.node : worst?.node.parentElement;
      const [far, score] = [worst ? round(how(worst)) : 0, `a shift of ${total.toFixed(2)}, and 0.1 is already too much`];
      const fix = 'keep the room of what arrives late: width and height in pictures, min-height in what a script fills';
      return [el && el !== document.body && far ? problem('jump', 'warning', el, `jumps ${far} px while the page loads (${score})`, fix, { weight: total, kind: 'jump' }) : problem('jump', 'warning', html, `The page moves while it loads (${score})`, fix, { weight: total, kind: 'jump' })];
    },
    /** The other pages of this site that it leads to. */
    links() {
      const folder = location.href.replace(/[^/]*([?#].*)?$/, '');
      return [...new Set(all().filter((el) => el.localName === 'a' && el.href && !el.hasAttribute('download')).map((el) => el.href.replace(/#.*/, '')))]
        .filter((href) => (location.protocol === 'file:' ? href.startsWith(folder) : href.startsWith(`${location.origin}/`)) && href !== location.href.replace(/#.*/, ''));
    },
    size: () => ({ title: document.title, height: scroller.scrollHeight, screen: scroller === page ? innerHeight : scroller.clientHeight }),
    async layout({ shape = false } = {}) {
      wide = list = null;
      scroller.scrollTop = 0;
      const width = checkWidth();
      const rest = shape ? [] : [...await checkImages(), ...(phone ? checkPhone() : [])];
      const cut = checkCut(new Set(width.map(({ ref }) => refs[ref])));
      const below = checkBelow();
      findFilms();
      wear(solid, true);
      const real = cut.filter(({ ref }) => refs[ref].matches(FIELDS) || painted(refs[ref]));
      wear(solid, false);
      scroller.scrollTop = 0;
      return [...width, ...real, ...below, ...rest];
    },
    async screen(y, { shape = false } = {}) {
      scroller.scrollTop = y;
      await this.still();
      list = null;
      if (!shape) lookControls();
      findFilms();
      wear(solid, true);
      const { now, news } = lookTexts();
      const problems = checkOverlap(now);
      wear(solid, false);
      return { problems, letters: shape ? [] : news.map(letters).filter(Boolean) };
    },
    blank: (on) => wear(blank, on),
    /** What nobody could see or press, wherever the page was. */
    covered() {
      const [problems, notes, wholes] = [[], [], new Set()];
      for (const [el, by] of [...pressed, ...read]) {
        if (!by || !el.isConnected || (pressed.get(el) && by !== pressed.get(el))) continue;
        const box = by.getBoundingClientRect();
        if (box.width * box.height > 0.5 * innerWidth * innerHeight) wholes.add(by);
        else {
          const [bar, control] = [sticks(by), el.matches(CONTROLS)];
          problems.push(problem('covered', bar ? 'error' : 'warning', el, `is under ${selector(by)}${control ? ', and cannot be pressed' : ''}`, bar ? `leave room for it: padding of ${round(box.height)} px where the page ends` : 'move one of them, or give this one a z-index', { kind: selector(by) }));
        }
      }
      for (const by of wholes) notes.push(`${selector(by)} covers most of the screen: what is under it was not looked at.`);
      return { problems, notes };
    },
    about: (list) => list.map(({ ref, hint }) => {
      const text = hint ?? quote(refs[ref]);
      return { selector: selector(refs[ref]), text, subject: subject(text, refs[ref]) };
    }),
    /** Bring something to the middle of the screen with a mark around it, and say what to photograph. */
    async mark(ref, y) {
      const el = refs[ref];
      if (sticks(el)) scroller.scrollTop = y;
      else el.scrollIntoView({ block: 'center' });
      page.scrollLeft = 0;
      await this.still();
      const boxes = el === html || el === document.body ? [] : [el.getBoundingClientRect(), ...linesOf(el)];
      const [left, top, right, bottom] = boxes.length ? [Math.min(...boxes.map((b) => b.left)), Math.min(...boxes.map((b) => b.top)), Math.max(...boxes.map((b) => b.right)), Math.max(...boxes.map((b) => b.bottom))] : [4, 4, innerWidth - 4, innerHeight - 4];
      const mark = document.createElement('div');
      mark.popover = 'manual';
      Object.assign(mark.style, { position: 'fixed', inset: 'auto', margin: 0, padding: 0, boxSizing: 'border-box', background: 'none', overflow: 'visible', pointerEvents: 'none', border: '2px solid #ff1f4b', borderRadius: '4px', boxShadow: '0 0 0 2px rgba(255, 255, 255, .9)', left: `${Math.max(2, left - 4)}px`, top: `${Math.max(2, top - 4)}px`, width: `${Math.min(innerWidth - 2, right + 4) - Math.max(2, left - 4)}px`, height: `${Math.min(innerHeight - 2, bottom + 4) - Math.max(2, top - 4)}px` });
      document.body.append(mark);
      mark.showPopover();
      this.unmark = () => mark.remove();
      const width = Math.min(innerWidth, Math.max(480, right - left + 160));
      const height = Math.min(innerHeight, Math.max(220, bottom - top + 120));
      const fit = (middle, size, room) => Math.max(0, Math.min(room - size, middle - size / 2));
      return { x: fit((left + right) / 2, width, innerWidth) + scrollX, y: fit((top + bottom) / 2, height, innerHeight) + scrollY, width, height, scale: 1 };
    },
    unmark() {},
    /** One control of each kind that the keyboard stops at. A field where people write is left out: it shows a caret. */
    keys() {
      list = null;
      const [open, kinds] = [modal(), new Set()];
      const some = controls().filter((el) => el.tabIndex >= 0 && !stopped(el, open) && !el.matches(TYPED) && !el.isContentEditable);
      const first = some.filter((el) => !kinds.has(kindOf(el)) && kinds.add(kindOf(el)));
      const named = some.filter((el) => !first.includes(el) && /^[a-z]+([-_][a-z]+)*$/.test(el.id)); // a name that somebody wrote: a style can be for it alone
      stops.splice(0, Infinity, ...[...first, ...named].slice(0, 32));
      return stops.length;
    },
    /**
     * Bring one to the screen without the keyboard on it, and say what to photograph: it, its label and a little around
     * them. Nothing when it cannot be seen there: the mark of the keyboard could not be seen either.
     */
    async aim(i) {
      const el = stops[i];
      holder()?.blur?.();
      if (!el.isConnected || !shown(el)) return null;
      if (sticks(el)) scroller.scrollTop = 0;
      else el.scrollIntoView({ block: 'center' });
      page.scrollLeft = 0;
      await this.still();
      const parts = [el, ...(el.labels ?? [])];
      const boxes = parts.map((part) => part.getBoundingClientRect()).filter((box) => box.width >= 4 && box.height >= 4);
      if (!boxes.length) return null;
      const [left, top, right, bottom] = [Math.min(...boxes.map((b) => b.left)), Math.min(...boxes.map((b) => b.top)), Math.max(...boxes.map((b) => b.right)), Math.max(...boxes.map((b) => b.bottom))];
      if (left < 0 || top < 0 || right > innerWidth || bottom > innerHeight) return null;
      const [hit] = under((boxes[0].left + boxes[0].right) / 2, (boxes[0].top + boxes[0].bottom) / 2);
      if (!hit || !parts.some((part) => inside(hit, part))) return null; // something is over it, or a box that is closed cuts it
      const [x, y] = [Math.max(0, left - 32), Math.max(0, top - 32)];
      return { clip: { x: x + scrollX, y: y + scrollY, width: Math.min(innerWidth, right + 32) - x, height: Math.min(innerHeight, bottom + 32) - y, scale: 1 }, around: 2 * (right - left + bottom - top) };
    },
    /** Give it the keyboard. It says whether it has an outline of its own, or nothing when it did not take the keyboard. */
    async key(i) {
      const el = stops[i];
      el.focus({ preventScroll: true });
      await this.still();
      return holder() === el ? { outline: css(el).outlineStyle !== 'none' && parseFloat(css(el).outlineWidth) > 0 } : null;
    },
    rest: () => void holder()?.blur?.(),
    /** One that showed nothing with the keyboard on it, or too little: `ratio` is the most that a pixel changed, and `clear` how many changed enough. */
    unseen(i, { pixels, clear, ratio }, outline) {
      const el = stops[i];
      const mark = ':focus-visible { outline: 2px solid; outline-offset: 2px }';
      if (!pixels) return problem('focus', 'error', el, 'shows nothing when the keyboard gets to it', outline ? `its outline cannot be seen: a box cuts it, or it has the color of what is behind. Draw it inside: outline-offset: -2px` : `it has outline: none and nothing in its place: ${mark}`, { kind: 'unseen' });
      return problem('focus', 'warning', el, ratio < 3 ? `shows where the keyboard is with a contrast of ${ratio}:1 and needs 3:1` : `shows where the keyboard is with a mark too small to see: ${clear} pixels`, `a mark that stands out from what is behind: ${mark}`, { kind: 'faint', weight: -ratio });
    },
    /** Longer texts, as in another language, or larger letters. `null` leaves the page as it was. */
    stress: (() => {
      const undo = [];
      const longer = (text) => {
        const word = text.trim();
        if (!/\p{L}{2}/u.test(word) || /[@/\d]/.test(word)) return text;
        const extra = Math.ceil(word.length * (word.length <= 10 ? 0.6 : word.length <= 30 ? 0.5 : 0.35));
        const more = `${word} `.repeat(2).slice(0, extra).trimEnd();
        return text.trimEnd() + (/\s/.test(word) ? ` ${more}` : more.toLowerCase());
      };
      return async function stress(kind) {
        list = null;
        for (const back of undo.splice(0)) back();
        if (kind === 'long') {
          for (const { el } of texts()) {
            for (const node of wordsOf(el)) {
              const { data } = node;
              node.data = longer(data);
              undo.push(() => (node.data = data));
            }
          }
        } else if (kind === 'big') {
          for (const [el, size] of texts().map(({ el }) => [el, parseFloat(css(el).fontSize)])) {
            const [value, priority] = [el.style.getPropertyValue('font-size'), el.style.getPropertyPriority('font-size')];
            el.style.setProperty('font-size', `${size * 1.5}px`, 'important');
            undo.push(() => el.style.setProperty('font-size', value, priority));
          }
        }
        await this.still();
      };
    })(),
  };
}
