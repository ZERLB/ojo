---
name: ojo
description: See what a web page really looks like and find what is broken in it - text that is cut or on top of other text, sideways scrolling, letters hard to read, broken pictures, buttons that cannot be pressed or reached, controls that do not show where the keyboard is - on a phone, a tablet and a computer, in light and dark. Use it after changing an interface and before saying that it is done, or when somebody says that a page looks wrong.
---

# ojo

You write interfaces that you cannot see. ojo opens the page in the Chrome of this computer, without a window, and tells what looks broken and how to fix it.

```sh
npx --allow-git=root github:ZERLB/ojo <address or file> --report
```

It needs Node 22.13 or later. It ends with 0 when nothing is broken, 1 when something is, and 2 when it could not look.

## How to work with it

1. Start the page: a development server, or the file itself.
2. Run ojo on what you changed. Add `--stress` when the texts can change or be translated.
3. Read each problem. Its selector says where, and the line with an arrow says how to fix it.
4. Open the photos in `ojo-report/` before you decide. ojo does not know what somebody wanted.
5. Fix the cause in the code, not in the photo: do not hide the text or raise a limit to make the message go away.
6. Run it again, until it ends with 0. Then look at one photo of the whole page yourself.

## What is behind something

A menu, a dialog or a page with a session needs a script that opens it first:

```sh
echo 'document.querySelector("#open-menu").click()' > open-menu.js
npx --allow-git=root github:ZERLB/ojo http://localhost:3000 --do open-menu.js
```

With a dialog open, only the dialog is looked at. Run it once more without the script for the page.

## Options

| Option | What it does |
| --- | --- |
| `--sizes 360,768,1280` | Widths of the screen |
| `--theme light` | Only light, or only `dark` |
| `--stress` | Longer texts and larger letters too |
| `--follow 20` | Also the pages of the same site that it links to, up to 20 |
| `--only cut,overlap`, `--skip touch` | Which checks to do |
| `--ignore ".ads"` | Parts of the page to leave out |
| `--learn known.json`, `--known known.json` | Write down the problems of today, and later tell only the new ones |
| `--cookie name=value` | Open the page with a session |
| `--json` | The result for a program |

Errors come first (✖), and count for the exit code. Warnings (▲) are worth a look: fix them, or say why they stay.
