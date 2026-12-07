// mang-koyor-rubik-solver: make.fun "Build the best Rubik's Cube solver, 6 December 2026".
// Herbert Kociemba's two-phase algorithm as make.fun's own two-phase 1.0.0 implements it
// (twophase.mjs, derived from cubejs 1.3.2, MIT — see NOTICE and LICENSE-two-phase), driven
// harder than the house baseline: instead of stopping at the first solution of at most
// 22 moves, keep searching for shorter solutions until a fixed, deterministic node
// budget is spent. The budget counts search nodes, never the wall clock, so two
// executions write identical bytes. Measured on the kit practice set (grade-local,
// --driver process): score 667,400, per-cube moves 20,20,20,20,19,20,21,18,19,20,
// ~10 s total here; house baseline on the same set: 585,405 (mostly 22 moves).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, solve } from './twophase.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Nodes of two-phase search per cube. The first solution needs at most ~2.6M nodes
// on the practice set, so 20M leaves ample room to keep hunting for shorter ones
// while the whole set stays far inside the 60 s wall budget.
const NODES_PER_CUBE = 20_000_000;

initTables();
for (const id of readdirSync(I).sort()) {
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  let { moves } = solve(cube, { maxLength: 22, nodes: NODES_PER_CUBE, first: false });
  if (moves === null) {
    // Should not happen within the budget, but never leave a cube unanswered.
    ({ moves } = solve(cube, { maxLength: 22, first: true }));
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
}
