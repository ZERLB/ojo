# Changelog

## 1.3.2 (2027-01-01)

### Changed

- ojo is on npm, as `@zerlb/ojo`. `npx @zerlb/ojo http://localhost:3000` runs it, and `npm install --global @zerlb/ojo` keeps it at hand. The name `ojo` alone belongs to another package there.

## 1.3.1 (2027-01-01)

### Fixed

- What an open menu or notice covers is no longer told as covered: a popover is over the page for a while, on purpose. It was told when a script of `--do` opened one.

## 1.3.0 (2027-01-01)

### Added

- `focus`: buttons and links that show nothing when the keyboard gets to them, and marks too pale to see, with less than 3:1 against what was there. It takes a photo before and another with the keyboard on the control, at the widest size that is not a phone, with one control of each kind.
- `cut` also tells what nobody can get to: text and buttons below the end of a screen where nothing scrolls, as in the shell of an app whose middle part has no scroll of its own.

### Fixed

- A page where `body` is the one that scrolls, with `overflow: hidden` in `html`, was looked at only on its first screen. It is now looked at to its end.

## 1.2.0 (2026-12-27)

### Fixed

- On a busy computer ojo gave up when the browser took more than 45 seconds to start. It now waits up to three minutes, and `OJO_PATIENCE` (seconds for each answer) makes it wait longer.
- A browser that never answered was left running. It is now closed.
- A page aborted on its way (`ERR_ABORTED`) is asked for again before it is told as not opened.

## 1.1.0 (2026-12-26)

### Added

- `--follow 20` goes on to the pages of the same site that the page links to.
- `--learn` writes down the problems of today, and `--known` tells only the new ones.
- `jump`: a page that moves while it loads.
- In GitHub Actions, the result is written in the page of the run. `--summary` leaves the same text in a file.
- A skill for AI agents, in `skills/ojo`.

### Fixed

- A grain or a glow over the whole screen, which lets every press through, no longer hides the page: ojo used to look at nothing and say that all was right.
- With a dialog open, what it stops behind it is no longer told as covered.
- Letters that go behind a bar of glass, or under a shade at the edge of the screen, are read once they come out.

## 1.0.0 (2026-12-24)

The first one.
