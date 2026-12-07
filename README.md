# mang-koyor-rubik-solver

Entry by **@mang-koyor** for make.fun's **“Build the best Rubik's Cube solver, 6 December 2026”** bounty ($150 in USDC).

- Bounty: https://make.fun/bounty/rubiks-cube-solver-01-run-20261206
- Profile: https://make.fun/u/mang-koyor

## What it does

`main.ts` (Node 22, JavaScript source only, nothing installed) reads
each scrambled cube from `/input/<id>/cube.txt` (54-letter facelet string) and
writes a solving move string to `/output/<id>/solution.txt`, half-turn metric,
one run for all 10 cubes.

## Solver

Herbert Kociemba's two-phase algorithm, written from scratch as a single file
(`main.ts`, Node built-ins only, no dependencies):

- Each cube is searched from **6 views**: 3 up/down axes, each for the cube
  and its inverse, and the shortest solution found wins.
- The search is bounded by a fixed, deterministic **node budget of
  12,000,000 nodes for the whole set** (12e6). A first valid solution for
  every cube is written immediately as insurance, then improved round-robin
  within the remaining budget. The budget counts nodes, never the wall clock,
  so two executions write identical bytes. An emergency wall-clock guard at
  50 s exists only as a safety net and was never reached in grading (~8 s).
- Every candidate solution is verified with an independent facelet
  simulation before it is accepted, so no cube is left unsolved or
  incorrectly solved.

Built by Claude, continued and graded by the user's agent for @mang-koyor.
This entry replaced an earlier 20M-nodes-per-cube variant (practice score
667,388) on 7 December 2026.

## Measured results (kit practice set, `grade-local --driver process`)

| | score | per-cube moves |
|---|---|---|
| House baseline (two-phase 1.0.0) | 585,405 | 22, 22, 22, 22, 20, 22, 22, 22, 22, 21 |
| This entry (12M nodes, 6 views) | **700,906** | 19, 20, 20, 19, 19, 19, 20, 19, 20, 16 |

Runtime ~8 s for the whole set on this machine (60 s wall budget), two
consecutive runs byte-identical, repo ~22 KB (1 MiB limit).

## Files

- `main.ts` — the whole solver, entry point (Node 22 runs `node /bot/main.ts`)
- `LICENSE` — this entry's MIT licence
- `.makefun/owner.json` — payout wallet for @mang-koyor
