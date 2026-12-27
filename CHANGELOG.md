# Changelog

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
