# maze-rs
Maze for Programmers (Rust)

## Status

[![pages](https://github.com/korczis/maze-rs/actions/workflows/pages.yml/badge.svg)](https://github.com/korczis/maze-rs/actions/workflows/pages.yml)
[![rust](https://github.com/korczis/maze-rs/actions/workflows/rust.yml/badge.svg)](https://github.com/korczis/maze-rs/actions/workflows/rust.yml)

The project page is live at https://korczis.github.io/maze-rs/: one maze from the generator, drawn
to fit the screen in the light or dark theme, and the generators that carve mazes. It is built in
`pages/` (`sh pages/build.sh` after `npm ci` there):

- `pages/compose.mjs` composes the page from the site-kit partials (Flowbite 4 navbar, footer,
  theme toggle on Alpine) and derives every fact from the crate: the generators and their
  descriptions from the `//!` line of each `src/generator/*.rs`, the formats from
  `src/output/*.rs`, the maze's size and passages from `pages/src/maze.js`.
- The site-kit SEO step (`pages/site-kit/seo.mjs`) adds the canonical URL, OpenGraph and Twitter
  tags with a card, JSON-LD, `sitemap.xml`, `robots.txt`, `llms.txt` and `404.html`; the gate
  (`pages/site-kit/links.mjs`) refuses a broken link, fragment or SEO file.
- Every pull request runs the unit tests (100 % of lines), the build and the Playwright suite
  (`pages/e2e/`: 320, 390 and 1280 px, light and dark, axe WCAG 2.2 AA, every line of the
  page's scripts). A push to `master` publishes that tested build (`.github/workflows/pages.yml`,
  with `revision.txt` naming the commit served), and the **Verify production** job then opens it
  in Chromium (`test/production/site.mjs`): the maze must be defined and drawn on the canvas,
  with no console error.

The crate is built, tested and linted on every pull request and every push to `master`
(`.github/workflows/rust.yml`: `cargo build`, `cargo test`, `cargo clippy -- -D warnings` and
`cargo fmt --check`, on the toolchain pinned in `rust-toolchain.toml`).

## Prerequisites

- [Rust](https://www.rust-lang.org/) 1.88 or newer; `rust-toolchain.toml` pins 1.90.0, which
  rustup installs on first use.

## Build and test

```
$ cargo build --release      # target/release/maze and target/release/maze-server
$ cargo test                 # unit tests, the CLI and the REST server as processes
$ cargo clippy --all-targets -- -D warnings
$ cargo fmt --check
```

The tests check that every algorithm carves a perfect maze (every cell reachable, cells - 1
passages) on every grid shape, that a seed always gives the same maze, the ASCII, JSON and PNG
output, the log format, every REST route and error, and the code blocks of this README that
start with `$ maze`: each must print exactly what the block shows.

## Usage

```
$ maze --help
Maze Generator

Usage: maze [OPTIONS]

Options:
  -a, --algorithm <ALGORITHM>    Algorithm to use [default: aldous-broder] [possible values: aldous-broder, binary, sidewinder, wilson]
  -c, --cell-size <CELL_SIZE>    Size of Cell [default: 80]
      --color-cell <COLOR_CELL>  Color of Cell [default: #fff]
      --color-wall <COLOR_WALL>  Color of Wall [default: #000]
  -w, --wall-size <WALL_SIZE>    Size of Wall [default: 20]
  -f, --format <FORMAT>          Output format to use [default: ascii] [possible values: ascii, json, png]
  -y, --height <HEIGHT>          Height of Maze [default: 5]
  -x, --width <WIDTH>            Width of Maze [default: 5]
      --seed <SEED>              Seed of the random generator: the same seed, algorithm and size give the same maze [default: random]
  -v, --verbose...               Verbose mode (-v warn, -vv info, -vvv debug)
  -r, --rest                     Run the REST server (the same as the maze-server binary, on all interfaces)
  -s, --solution                 Show solution
  -p, --rest-port <REST_PORT>    REST Port [default: 5000]
  -h, --help                     Print help
  -V, --version                  Print version
```

Invalid input (a size of 0, an unknown colour, algorithm or format) is refused with a message
and a non-zero exit. `-f png` writes `output.png` in the current directory.

### Seed

Without `--seed` every run draws a random seed. With it, the same seed, algorithm and size
always give the same maze, in every format and on every platform (the generator is ChaCha8):

```
$ maze -x 20 -y 10 --seed 2016
+---+---+---+---+---+---+---+---+---+---+---+---+---+---+---+---+---+---+---+---+
|   |                               |       |   |       |       |               |
+   +---+   +   +   +---+   +---+   +---+   +   +   +   +   +---+---+---+   +   +
|           |   |       |       |               |   |   |                   |   |
+   +---+---+---+---+---+   +---+---+   +---+---+---+   +   +   +---+---+---+---+
|   |               |               |   |           |   |   |       |           |
+   +   +---+   +   +   +---+   +---+---+   +---+   +   +---+---+   +   +   +---+
|   |   |       |   |   |       |           |               |   |       |       |
+   +---+   +   +---+---+---+   +   +---+---+---+---+   +   +   +   +---+---+   +
|           |   |   |                       |           |   |               |   |
+---+---+   +---+   +---+---+---+---+---+---+---+   +---+---+---+---+---+   +   +
|           |           |   |       |               |       |   |   |   |   |   |
+   +---+   +---+   +---+   +   +---+   +---+   +---+---+   +   +   +   +---+   +
|   |   |   |   |   |           |   |   |       |       |   |                   |
+---+   +---+   +   +   +---+---+   +   +---+---+   +---+   +   +---+   +   +---+
|       |           |               |                           |       |       |
+   +---+   +   +---+---+---+   +   +   +---+   +---+   +---+   +   +---+---+---+
|       |   |           |       |   |       |   |   |       |   |               |
+---+   +---+---+   +   +---+   +---+---+---+---+   +---+   +   +   +---+   +---+
|                   |                                       |   |   |           |
+---+---+---+---+---+---+---+---+---+---+---+---+---+---+---+---+---+---+---+---+
```

```
$ maze -a binary -x 2 -y 2 --seed 42 -f json
{"links":[[[0,0],[1,0]],[[0,1],[1,1]],[[1,0],[0,0]],[[1,0],[1,1]],[[1,1],[0,1]],[[1,1],[1,0]]],"x":2,"y":2}
```

The seed of a run without `--seed` is logged at info level (`-vv`), so any maze can be
reproduced.

### Logging

Log lines go to stderr, each with a UTC timestamp to the millisecond, the level and the module:

```
[2026-12-16T20:26:09.097Z INFO  maze] Generating maze using the aldous-broder algorithm, seed 15747650480756406741
```

`-v`, `-vv` and `-vvv` select warn, info and debug for every module; without `-v`, `RUST_LOG`
decides as in [env_logger](https://docs.rs/env_logger) (errors only when it is unset).

## REST interface

`maze-server` serves the API on its own; `maze --rest [--rest-port <port>]` runs the same server
on all interfaces.

```
$ maze-server --help
Maze Generator REST server

Usage: maze-server [OPTIONS]

Options:
  -b, --bind <BIND>  Address to listen on [default: all interfaces]
  -p, --port <PORT>  Port to listen on; 0 picks a free one [default: 5000]
  -v, --verbose...   Verbose mode (-v warn, -vv info, -vvv debug)
  -h, --help         Print help
  -V, --version      Print version
```

It prints `Listening on http://<address>:<port>` when it is ready.

| Method and path       | Answer                                                                 |
|-----------------------|------------------------------------------------------------------------|
| `GET /`               | `count` ASCII mazes as `text/plain`, each followed by an empty line    |
| `GET /api/maze`       | one maze as JSON: `algorithm`, `seed`, `x`, `y` and `links`            |
| `GET /api/algorithms` | `{"algorithms": ["aldous-broder", "binary", "sidewinder", "wilson"]}` |

| Query parameter | Values                                            | Default         |
|-----------------|---------------------------------------------------|-----------------|
| `width`         | 1 to 1000                                         | 5               |
| `height`        | 1 to 1000                                         | 5               |
| `algorithm`     | `aldous-broder`, `binary`, `sidewinder`, `wilson` | `aldous-broder` |
| `seed`          | any `u64`                                         | random          |
| `count`         | 1 to 100, `/` only                                | 1               |

A request asks for at most 1,000,000 cells (width x height x count). `/` keeps its original
leniency: a value that does not parse falls back to its default. `/api/maze` refuses it with
`400` and `{"error": "..."}`; a size out of range is `400` on both. Unknown paths answer `404`
and methods other than `GET` answer `405`, both with a JSON error. Every maze answer carries the
headers `x-maze-seed` (the seed used, so a random maze can be fetched again) and `x-time-sec`
(the generation time).

```
$ curl 'http://localhost:5000/api/maze?algorithm=binary&width=2&height=2&seed=42'
{"algorithm":"binary","links":[[[0,0],[1,0]],[[0,1],[1,1]],[[1,0],[0,0]],[[1,0],[1,1]],[[1,1],[0,1]],[[1,1],[1,0]]],"seed":42,"x":2,"y":2}
```

`links` lists every passage once in each direction, `[[x1, y1], [x2, y2]]`, in coordinate
order; `x` is the width and `y` the height. The CLI's `-f json` prints the same object without
`algorithm` and `seed`.

## Generator Algorithms

- [x] [Aldous-Broder](http://weblog.jamisbuck.org/2011/1/17/maze-generation-aldous-broder-algorithm)
- [x] Binary
- [x] [Sidewinder](http://weblog.jamisbuck.org/2011/2/3/maze-generation-sidewinder-algorithm)
- [x] [Wilson](http://weblog.jamisbuck.org/2011/1/20/maze-generation-wilson-s-algorithm)

## Output Formats

- [x] ASCII Art
- [x] PNG
- [x] JSON

## Benchmark

A 1000 x 1000 maze per algorithm, release build, `--seed 1`, output to `/dev/null`, measured on
2026-12-16 on an Apple M5 Pro:

```
$ time ./target/release/maze -a <algorithm> -x 1000 -y 1000 --seed 1 > /dev/null
```

| Algorithm     | real   |
|---------------|--------|
| aldous-broder | 6.11 s |
| binary        | 0.60 s |
| sidewinder    | 0.61 s |
| wilson        | 1.25 s |
