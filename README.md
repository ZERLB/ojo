# ojo

**Finds what looks broken in any web page, and says how to fix it.** It looks at the page as people see it: on a phone, a tablet and a computer, in light and dark. It needs no baseline, no configuration and no dependencies.

*Ojo* means “eye” in Spanish, and it is also what people say for “watch out!”.

[![The report of a bakery's page. A table makes the page scroll sideways, a button is cut, a label is on top of a title and an address sticks out of its box: each one has a photo with a mark around it, and a way to fix it](./docs/report.webp)](https://zerlb.github.io/ojo/)

That is [a page with ten mistakes](https://zerlb.github.io/ojo/bakery.html), and [its whole report](https://zerlb.github.io/ojo/).

## Try it

```sh
npx --allow-git=root github:ZERLB/ojo http://localhost:3000
```

It takes an address, a file such as `index.html`, or several of them. You need Node 22.13 or later, and any Chrome, Edge, Brave or Chromium: ojo finds the one that you have and opens it with an empty profile, without a window. The result stays in your computer. It works on macOS, Windows and Linux.

To have it always at hand: `npm install --global --allow-git=root github:ZERLB/ojo`.

## What it finds

| Check | What is wrong |
| --- | --- |
| `sideways` | The page scrolls sideways. It says which element does it and by how many pixels |
| `cut` | Text that is cut by its box or by the edge of the screen, hints that do not fit in their field, and what nobody can get to because it is below a screen where nothing scrolls |
| `overlap` | Text on top of other text |
| `spill` | Text that sticks out of its button, card or cell |
| `covered` | The end of the page under a fixed bar, and buttons that cannot be pressed because something is over them |
| `contrast` | Letters that are hard to read, also on photos, gradients and glass. It proposes the closest color that works |
| `focus` | Buttons and links that show nothing when the keyboard gets to them, or a mark too pale to see |
| `image` | Pictures that do not load, are stretched or are blurry |
| `touch` | Things that are too small and too close together for a finger |
| `field` | Fields that make an iPhone zoom in |
| `viewport` | A page that phones show as a tiny desktop, or that does not let people zoom in |
| `jump` | A page that moves while it loads, and pushes down what people were about to read or press |
| `request` | Files that did not arrive |
| `script` | Errors in the console |

A problem that repeats is told once, with how many times and at which sizes.

## Use it

```sh
ojo http://localhost:3000 http://localhost:3000/pricing   # several pages
ojo http://localhost:3000 --follow 20                     # and the pages that it links to
ojo index.html --report                                   # a page with a photo of each problem
ojo index.html --stress                                   # and with longer texts and larger letters
ojo index.html --sizes 320,390,1440 --theme dark
ojo index.html --do open-the-menu.js                      # run a script in the page, and then look
ojo index.html --ignore ".ads" --skip touch,field
```

`--stress` answers two questions that are easy to forget: what happens when the page is translated to a longer language, and what happens to those who read with letters at 150 %.

`--do` is for what is behind something: the script can log in, open a menu or fill a form, and may use `await`. `--cookie name=value` opens a page that asks for a session.

`--follow` goes on to the other pages of the same site, up to as many as you say. It only opens links, and it leaves alone the ones that sound like closing a session or deleting something.

`ojo --help` has the rest.

### In your checks

It ends with 0 when nothing is broken, 1 when something is, and 2 when it could not look. Warnings do not count, unless you add `--strict`. The machines of GitHub Actions already have Chrome:

```yaml
- run: npx --allow-git=root github:ZERLB/ojo http://localhost:3000 --report
```

What it finds is also written in the page of the run. Anywhere else, `--summary result.md` leaves the same text in a file.

### In a project that already has problems

Write down the ones of today, keep that file with your code, and from then on only the new ones count:

```sh
ojo http://localhost:3000 --follow 20 --learn ojo-known.json
ojo http://localhost:3000 --follow 20 --known ojo-known.json
```

When you have fixed some, learn again.

### In your tests

```js
import { look } from 'ojo';

const { problems } = await look('http://localhost:3000', { sizes: [360, 1280] });
assert.deepEqual(problems.filter(({ level }) => level === 'error'), []);
```

### With an AI agent

An agent writes interfaces that it cannot see. This, in its `AGENTS.md` or `CLAUDE.md`, gives it eyes:

```md
After you change an interface, and before you say that it is done, run
`npx --allow-git=root github:ZERLB/ojo <address> --report --json`.
Open the photos in `ojo-report/`, fix what is broken, and run it again until it ends with 0.
```

For the agents that read skills, such as Claude Code and Codex, copy the folder [skills/ojo](./skills/ojo) into theirs.

## How it looks

- **It moves through the page half a screen at a time**, as a person does. So it knows what a bar covers in one place and shows in the next, and it waits for the pictures that load on the way.
- **Contrast is measured on the screen.** It takes a photo of the page without its letters, and compares each line with the pixels that are behind it. That is how it can read a title on a photo.
- **It asks the browser what is on top.** Text that is hidden on purpose, behind another slide or in a closed panel, is not a problem. Neither is what a window stops while it is open, what a menu covers while it is open, nor what passes behind a bar of glass.
- **It moves the keyboard from one control to the next**, with a photo before and another after. When no pixel changes, nothing shows where the keyboard is, whatever the styles say. It does that at the widest size, with one control of each kind, and not in the fields where people write, which show a caret.
- **It knows where nothing scrolls.** In the shell of an app, what is left below the screen cannot be reached. A sheet or a menu that waits out of the screen, a part that is closed and a page behind a notice are not told.
- **It leaves alone what somebody wanted that way:** ellipses, `line-clamp`, text for screen readers, carousels, boxes that scroll, texts that fade, and disabled buttons.
- **Animations are taken to their end**, so two looks at the same page say the same.

When it is wrong about something, `--ignore` leaves that part out. [Tell me](https://github.com/ZERLB/ojo/issues) too, so that it learns.

## What it does not do

It does not know what you wanted: a button in the wrong place that is well drawn is fine for it. It does not press anything by itself, it does not go into iframes, and it sees the page as Chrome draws it, not as Safari or Firefox do. It is not an audit of accessibility either: [axe](https://github.com/dequelabs/axe-core) looks at the code behind the page, and ojo at what is on the screen. They go well together.

## En español

**Ojo encuentra lo que se ve mal en una página y dice cómo arreglarlo.** La mira como la ve la gente: en teléfono, tableta y computadora, en claro y en oscuro. No hay que darle nada con qué comparar, ni configurarlo, ni instalar otra cosa.

```sh
npx --allow-git=root github:ZERLB/ojo http://localhost:3000 --report
```

Encuentra páginas que se mueven de lado, textos cortados, encimados, fuera de su caja o tapados por una barra, lo que quedó abajo de una pantalla que no se desplaza, letras que casi no se leen (también sobre fotos), botones y enlaces que no muestran dónde está el teclado, imágenes rotas, estiradas o borrosas, botones muy chicos para el dedo, campos que hacen zoom en el iPhone, páginas que brincan mientras cargan, archivos que no llegaron y errores de la consola. Con `--report` deja una página con la foto de cada problema, con `--stress` prueba además con textos más largos y letras más grandes, y con `--follow 20` sigue a las demás páginas del sitio. Si el proyecto ya tenía problemas, `--learn` los apunta y `--known` avisa sólo de los nuevos.

Sirve para revisar una página antes de publicarla, para ponerla en las pruebas automáticas (termina en 1 si algo está mal) y para que un agente de IA vea lo que hizo.

## Tests

`npm test` runs them in a real browser. One page has every mistake, and another has everything that looks like a mistake and is not.

## License

[MIT](./LICENSE). The painting of the bakery is *The Harvesters*, by Pieter Bruegel the Elder, from the open collection of [The Met](https://www.metmuseum.org/art/collection/search/435809).
