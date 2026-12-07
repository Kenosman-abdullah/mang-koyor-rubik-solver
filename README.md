# mang-koyor-rubik-solver

Entry by **@mang-koyor** for make.fun's **“Build the best Rubik's Cube solver, 6 December 2026”** bounty ($150 in USDC).

- Bounty: https://make.fun/bounty/rubiks-cube-solver-01-run-20261206
- Profile: https://make.fun/u/mang-koyor

## What it does

`main.ts` (Node 22, JavaScript/TypeScript source only, nothing installed) reads
each scrambled cube from `/input/<id>/cube.txt` (54-letter facelet string) and
writes a solving move string to `/output/<id>/solution.txt`, half-turn metric,
one run for all 10 cubes.

## Solver

Herbert Kociemba's two-phase algorithm, reusing make.fun's own two-phase 1.0.0
(`twophase.mjs`, derived from cubejs 1.3.2, MIT — see `NOTICE` and
`LICENSE-two-phase`), driven harder than the house baseline:

- The house baseline stops at its **first** solution of at most 22 moves.
- This entry keeps searching for **shorter** solutions until a fixed,
  deterministic **node budget of 20,000,000 search nodes per cube** is spent.
  The budget counts nodes, never the wall clock, so two executions write
  identical bytes. If no solution were found within the budget (never observed
  — a first solution needs at most ~2.6M nodes on the practice set), it falls
  back to the first solution so no cube is left unanswered.

## Measured results (kit practice set, `grade-local --driver process`)

| | score | per-cube moves |
|---|---|---|
| House baseline (two-phase 1.0.0) | 585,405 | 22, 22, 22, 22, 20, 22, 22, 22, 22, 21 |
| This entry (20M nodes/cube) | **667,400** | 20, 20, 20, 20, 19, 20, 21, 18, 19, 20 |

Runtime ~10 s for the whole set on this machine (60 s wall budget), repo ~28 KB
(1 MiB limit).

## Files

- `main.ts` — entry point (Node 22 runs `node /bot/main.ts`)
- `twophase.mjs`, `cube.mjs` — two-phase solver and cubie model (make.fun / cubejs, MIT)
- `NOTICE`, `LICENSE-two-phase` — upstream attribution and licence
- `LICENSE` — this entry's MIT licence
