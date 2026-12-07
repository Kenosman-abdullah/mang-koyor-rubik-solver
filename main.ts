'use strict';
// make.fun bounty "Build the best Rubik's Cube solver": Kociemba two-phase solver.
// Single file, Node 22, no dependencies, deterministic (node budgets, no randomness).
//
// Reads  <MAKEFUN_INPUT_DIR  || /input>/<id>/cube.txt   (54 facelets, order U R F D L B)
// Writes <MAKEFUN_OUTPUT_DIR || /output>/<id>/solution.txt (space separated moves, e.g. R U R' U2)

const fs = require('node:fs');
const nodePath = require('node:path');
const START_MS = Date.now();

/* ------------------------------------------------------------------ */
/* configuration                                                       */
/* ------------------------------------------------------------------ */
const TOTAL_NODES = Number(process.env.CUBE_NODES) || 12e6; // improvement budget for the whole set
const ROUND_FRACTIONS = [0.15, 0.25, 0.6];                    // share of the budget per round
const WALL_GUARD_MS = 50000;                                  // emergency stop only (never reached normally)

/* ------------------------------------------------------------------ */
/* geometry: facelets as (position, normal) pairs                      */
/* face order U R F D L B = 0..5, facelet index = face*9 + row*3 + col */
/* ------------------------------------------------------------------ */
const FACE_N = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
const FPOS = [];
const FNRM = [];
for (let face = 0; face < 6; face++) {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      let p;
      if (face === 0) p = [c - 1, 1, r - 1];
      else if (face === 1) p = [1, 1 - r, 1 - c];
      else if (face === 2) p = [c - 1, 1 - r, 1];
      else if (face === 3) p = [c - 1, -1, 1 - r];
      else if (face === 4) p = [-1, 1 - r, c - 1];
      else p = [1 - c, 1 - r, -1];
      FPOS.push(p);
      FNRM.push(FACE_N[face]);
    }
  }
}
function faceOfNormal(v) {
  for (let f = 0; f < 6; f++) {
    const n = FACE_N[f];
    if (n[0] === v[0] && n[1] === v[1] && n[2] === v[2]) return f;
  }
  return -1;
}
function keyOf(p, n) {
  return (((p[0] + 1) * 3 + (p[1] + 1)) * 3 + (p[2] + 1)) * 6 + faceOfNormal(n);
}
const KEY = new Map();
for (let i = 0; i < 54; i++) KEY.set(keyOf(FPOS[i], FNRM[i]), i);

// rotation by -90 degrees (clockwise seen from outside) about unit axis n
function rotVec(n, v) {
  const cx = n[1] * v[2] - n[2] * v[1];
  const cy = n[2] * v[0] - n[0] * v[2];
  const cz = n[0] * v[1] - n[1] * v[0];
  const d = n[0] * v[0] + n[1] * v[1] + n[2] * v[2];
  return [-cx + n[0] * d + 0, -cy + n[1] * d + 0, -cz + n[2] * d + 0];
}
function composePerm(a, b) { // apply a, then b
  const out = new Uint8Array(54);
  for (let i = 0; i < 54; i++) out[i] = b[a[i]];
  return out;
}
function applyPerm(arr, perm) {
  const out = new Uint8Array(54);
  for (let i = 0; i < 54; i++) out[perm[i]] = arr[i];
  return out;
}
// 18 moves: index = face*3 + power, power 0 = X, 1 = X2, 2 = X'
const MOVE_PERM = [];
for (let f = 0; f < 6; f++) {
  const n = FACE_N[f];
  const q = new Uint8Array(54);
  for (let i = 0; i < 54; i++) {
    const p = FPOS[i];
    if (p[0] * n[0] + p[1] * n[1] + p[2] * n[2] === 1) {
      q[i] = KEY.get(keyOf(rotVec(n, p), rotVec(n, FNRM[i])));
    } else q[i] = i;
  }
  const q2 = composePerm(q, q);
  const q3 = composePerm(q2, q);
  MOVE_PERM.push(q, q2, q3);
}
const MOVE_NAMES = [];
for (let f = 0; f < 6; f++) for (const s of ['', '2', "'"]) MOVE_NAMES.push('URFDLB'[f] + s);

// whole-cube rotations used to put a different axis in the U/D role
const ROT_AXES = [null, [0, 0, 1], [1, 0, 0]];
const ROT_PERM = [null];
const ROT_FACE = [null];
const BACK_FACE = [null];
for (let o = 1; o < 3; o++) {
  const n = ROT_AXES[o];
  const perm = new Uint8Array(54);
  for (let i = 0; i < 54; i++) perm[i] = KEY.get(keyOf(rotVec(n, FPOS[i]), rotVec(n, FNRM[i])));
  const rf = new Uint8Array(6);
  const bf = new Uint8Array(6);
  for (let f = 0; f < 6; f++) {
    rf[f] = faceOfNormal(rotVec(n, FACE_N[f]));
    bf[rf[f]] = f;
  }
  ROT_PERM.push(perm);
  ROT_FACE.push(rf);
  BACK_FACE.push(bf);
}
function rotateFacelets(arr, o) {
  const out = new Uint8Array(54);
  for (let i = 0; i < 54; i++) out[ROT_PERM[o][i]] = ROT_FACE[o][arr[i]];
  return out;
}
const SOLVED = new Uint8Array(54);
for (let i = 0; i < 54; i++) SOLVED[i] = (i / 9) | 0;

// independent check of a move list on the original facelets
function verifyGeo(facelets, moves) {
  let cur = facelets;
  for (let i = 0; i < moves.length; i++) cur = applyPerm(cur, MOVE_PERM[moves[i]]);
  for (let i = 0; i < 54; i++) if (cur[i] !== SOLVED[i]) return false;
  return true;
}

/* ------------------------------------------------------------------ */
/* cubie model                                                         */
/* ------------------------------------------------------------------ */
function fi(face, n) { return face * 9 + (n - 1); }
const U = 0, R = 1, F = 2, D = 3, L = 4, B = 5;
const cornerFacelet = [
  [fi(U, 9), fi(R, 1), fi(F, 3)], [fi(U, 7), fi(F, 1), fi(L, 3)],
  [fi(U, 1), fi(L, 1), fi(B, 3)], [fi(U, 3), fi(B, 1), fi(R, 3)],
  [fi(D, 3), fi(F, 9), fi(R, 7)], [fi(D, 1), fi(L, 9), fi(F, 7)],
  [fi(D, 7), fi(B, 9), fi(L, 7)], [fi(D, 9), fi(R, 9), fi(B, 7)],
];
const cornerColor = [[U, R, F], [U, F, L], [U, L, B], [U, B, R], [D, F, R], [D, L, F], [D, B, L], [D, R, B]];
const edgeFacelet = [
  [fi(U, 6), fi(R, 2)], [fi(U, 8), fi(F, 2)], [fi(U, 4), fi(L, 2)], [fi(U, 2), fi(B, 2)],
  [fi(D, 6), fi(R, 8)], [fi(D, 2), fi(F, 8)], [fi(D, 4), fi(L, 8)], [fi(D, 8), fi(B, 8)],
  [fi(F, 6), fi(R, 4)], [fi(F, 4), fi(L, 6)], [fi(B, 6), fi(L, 4)], [fi(B, 4), fi(R, 6)],
];
const edgeColor = [[U, R], [U, F], [U, L], [U, B], [D, R], [D, F], [D, L], [D, B], [F, R], [F, L], [B, L], [B, R]];

function emptyCubie() {
  return { cp: new Uint8Array(8), co: new Uint8Array(8), ep: new Uint8Array(12), eo: new Uint8Array(12) };
}
function parseFacelets(f) {
  const c = emptyCubie();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    for (; ori < 3; ori++) {
      const v = f[cornerFacelet[i][ori]];
      if (v === U || v === D) break;
    }
    if (ori === 3) return null;
    const col1 = f[cornerFacelet[i][(ori + 1) % 3]];
    const col2 = f[cornerFacelet[i][(ori + 2) % 3]];
    let found = false;
    for (let j = 0; j < 8; j++) {
      if (col1 === cornerColor[j][1] && col2 === cornerColor[j][2]) { c.cp[i] = j; c.co[i] = ori; found = true; break; }
    }
    if (!found) return null;
  }
  for (let i = 0; i < 12; i++) {
    let found = false;
    for (let j = 0; j < 12; j++) {
      if (f[edgeFacelet[i][0]] === edgeColor[j][0] && f[edgeFacelet[i][1]] === edgeColor[j][1]) { c.ep[i] = j; c.eo[i] = 0; found = true; break; }
      if (f[edgeFacelet[i][0]] === edgeColor[j][1] && f[edgeFacelet[i][1]] === edgeColor[j][0]) { c.ep[i] = j; c.eo[i] = 1; found = true; break; }
    }
    if (!found) return null;
  }
  return c;
}
function permParity(p, n) {
  let s = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (p[i] > p[j]) s ^= 1;
  return s;
}
function validCubie(c) {
  const seenC = new Array(8).fill(false);
  const seenE = new Array(12).fill(false);
  let tw = 0, fl = 0;
  for (let i = 0; i < 8; i++) { if (seenC[c.cp[i]]) return false; seenC[c.cp[i]] = true; tw += c.co[i]; }
  for (let i = 0; i < 12; i++) { if (seenE[c.ep[i]]) return false; seenE[c.ep[i]] = true; fl += c.eo[i]; }
  if (tw % 3 !== 0 || fl % 2 !== 0) return false;
  return permParity(c.cp, 8) === permParity(c.ep, 12);
}
function mulCubie(a, b) {
  const r = emptyCubie();
  for (let i = 0; i < 8; i++) { const j = b.cp[i]; r.cp[i] = a.cp[j]; r.co[i] = (a.co[j] + b.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { const j = b.ep[i]; r.ep[i] = a.ep[j]; r.eo[i] = (a.eo[j] + b.eo[i]) & 1; }
  return r;
}
function invCubie(a) {
  const r = emptyCubie();
  for (let i = 0; i < 8; i++) r.cp[a.cp[i]] = i;
  for (let i = 0; i < 8; i++) r.co[i] = (3 - a.co[r.cp[i]]) % 3;
  for (let i = 0; i < 12; i++) r.ep[a.ep[i]] = i;
  for (let i = 0; i < 12; i++) r.eo[i] = a.eo[r.ep[i]];
  return r;
}
// the 18 moves as cubies, derived from the geometric facelet permutations
const MOVE_CUB = [];
for (let m = 0; m < 18; m++) MOVE_CUB.push(parseFacelets(applyPerm(SOLVED, MOVE_PERM[m])));

/* ------------------------------------------------------------------ */
/* coordinates and move tables                                         */
/* ------------------------------------------------------------------ */
const NT = 2187, NF = 2048, NS = 495, NP = 40320;
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const CNK = [];
for (let n = 0; n <= 12; n++) {
  CNK.push(new Array(13).fill(0));
  CNK[n][0] = 1;
  for (let k = 1; k <= n; k++) CNK[n][k] = CNK[n - 1][k - 1] + (k <= n - 1 ? CNK[n - 1][k] : 0);
}
function twistOf(c) { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + c.co[i]; return t; }
function flipOf(c) { let t = 0; for (let i = 0; i < 11; i++) t = t * 2 + c.eo[i]; return t; }
function sliceEncode(mk) {
  let a = 0, x = 0;
  for (let j = 11; j >= 0; j--) if (mk[j]) { a += CNK[11 - j][x + 1]; x++; }
  return a;
}
function sliceOf(c) {
  const mk = new Array(12);
  for (let j = 0; j < 12; j++) mk[j] = c.ep[j] >= 8 ? 1 : 0;
  return sliceEncode(mk);
}
function rank8(a) {
  let r = 0;
  for (let i = 0; i < 7; i++) {
    let c = 0;
    for (let j = i + 1; j < 8; j++) if (a[j] < a[i]) c++;
    r += c * FACT[7 - i];
  }
  return r;
}
function rank4s(a) { // a[8..11] hold 8..11
  let r = 0;
  for (let i = 0; i < 3; i++) {
    let c = 0;
    for (let j = i + 1; j < 4; j++) if (a[8 + j] < a[8 + i]) c++;
    r += c * FACT[3 - i];
  }
  return r;
}
function unrank(r, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const a = [];
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = (r / f) | 0;
    r -= idx * f;
    a.push(avail.splice(idx, 1)[0]);
  }
  return a;
}

const twistMove = new Uint16Array(NT * 18);
const flipMove = new Uint16Array(NF * 18);
const sliceMove = new Uint16Array(NS * 18);
const P2MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16]; // U U2 U' R2 F2 D D2 D' L2 B2
const P2FACE = [0, 0, 0, 1, 2, 3, 3, 3, 4, 5];
const cpMove = new Uint16Array(NP * 10);
const udMove = new Uint16Array(NP * 10);
const spMove = new Uint8Array(24 * 10);
let ST, SF, TF, CPP, UDP;
let SOLVED_SLICE = 0;

function buildPrune(n1, mv1, n2, mv2, nm, start) {
  const size = n1 * n2;
  const t = new Uint8Array(size).fill(255);
  const q = new Int32Array(size);
  let head = 0, tail = 0;
  q[tail++] = start;
  t[start] = 0;
  while (head < tail) {
    const s = q[head++];
    const d = t[s] + 1;
    const a = (s / n2) | 0;
    const b = s - a * n2;
    const ba = a * nm, bb = b * nm;
    for (let m = 0; m < nm; m++) {
      const ns = mv1[ba + m] * n2 + mv2[bb + m];
      if (t[ns] === 255) { t[ns] = d; q[tail++] = ns; }
    }
  }
  return t;
}

function buildTables() {
  // twist
  for (let t = 0; t < NT; t++) {
    const co = new Array(8);
    let x = t, s = 0;
    for (let i = 6; i >= 0; i--) { co[i] = x % 3; s += co[i]; x = (x / 3) | 0; }
    co[7] = (3 - (s % 3)) % 3;
    for (let m = 0; m < 18; m++) {
      const mv = MOVE_CUB[m];
      let r = 0;
      for (let i = 0; i < 7; i++) r = r * 3 + ((co[mv.cp[i]] + mv.co[i]) % 3);
      twistMove[t * 18 + m] = r;
    }
  }
  // flip
  for (let t = 0; t < NF; t++) {
    const eo = new Array(12);
    let x = t, s = 0;
    for (let i = 10; i >= 0; i--) { eo[i] = x & 1; s += eo[i]; x >>= 1; }
    eo[11] = s & 1;
    for (let m = 0; m < 18; m++) {
      const mv = MOVE_CUB[m];
      let r = 0;
      for (let i = 0; i < 11; i++) r = r * 2 + ((eo[mv.ep[i]] + mv.eo[i]) & 1);
      flipMove[t * 18 + m] = r;
    }
  }
  // slice (positions of the four middle-layer edges)
  const markers = new Array(NS);
  for (let a = 0; a < 12; a++) for (let b = a + 1; b < 12; b++) for (let c = b + 1; c < 12; c++) for (let d = c + 1; d < 12; d++) {
    const mk = new Array(12).fill(0);
    mk[a] = mk[b] = mk[c] = mk[d] = 1;
    markers[sliceEncode(mk)] = mk;
  }
  {
    const mk = new Array(12).fill(0);
    mk[8] = mk[9] = mk[10] = mk[11] = 1;
    SOLVED_SLICE = sliceEncode(mk);
  }
  for (let s = 0; s < NS; s++) {
    const mk = markers[s];
    for (let m = 0; m < 18; m++) {
      const mv = MOVE_CUB[m];
      const nm = new Array(12);
      for (let i = 0; i < 12; i++) nm[i] = mk[mv.ep[i]];
      sliceMove[s * 18 + m] = sliceEncode(nm);
    }
  }
  // phase 2 moves
  for (let r = 0; r < NP; r++) {
    const p = unrank(r, 8);
    const e = p.concat([8, 9, 10, 11]);
    for (let k = 0; k < 10; k++) {
      const mv = MOVE_CUB[P2MOVES[k]];
      const nc = new Array(8), ne = new Array(8);
      for (let i = 0; i < 8; i++) { nc[i] = p[mv.cp[i]]; ne[i] = e[mv.ep[i]]; }
      cpMove[r * 10 + k] = rank8(nc);
      udMove[r * 10 + k] = rank8(ne);
    }
  }
  for (let s = 0; s < 24; s++) {
    const q = unrank(s, 4);
    const e = [0, 1, 2, 3, 4, 5, 6, 7, 8 + q[0], 8 + q[1], 8 + q[2], 8 + q[3]];
    for (let k = 0; k < 10; k++) {
      const mv = MOVE_CUB[P2MOVES[k]];
      const ne = new Array(12).fill(0);
      for (let i = 8; i < 12; i++) ne[i] = e[mv.ep[i]];
      spMove[s * 10 + k] = rank4s(ne);
    }
  }
  // pruning tables
  ST = buildPrune(NS, sliceMove, NT, twistMove, 18, SOLVED_SLICE * NT);
  SF = buildPrune(NS, sliceMove, NF, flipMove, 18, SOLVED_SLICE * NF);
  TF = buildPrune(NT, twistMove, NF, flipMove, 18, 0);
  CPP = buildPrune(NP, cpMove, 24, spMove, 10, 0);
  UDP = buildPrune(NP, udMove, 24, spMove, 10, 0);
}

/* ------------------------------------------------------------------ */
/* two-phase search (node budgeted, no clocks)                         */
/* ------------------------------------------------------------------ */
let nodes = 0, nodeLimit = 0, aborted = false, levelDone = false;
let maxTotal = 0, limit1 = 0, solCb = null;
const path1 = new Int8Array(48);
const path2 = new Int8Array(48);
const tcpA = new Uint8Array(8), tcpB = new Uint8Array(8);
const tepA = new Uint8Array(12), tepB = new Uint8Array(12);
let startCP = null, startEP = null;

function dfs2(cp, ud, sp, depthLeft, lastFace, d) {
  if (depthLeft === 0) return cp === 0 && ud === 0 && sp === 0;
  if (++nodes > nodeLimit) { aborted = true; return false; }
  for (let k = 0; k < 10; k++) {
    const f = P2FACE[k];
    if (f === lastFace || (lastFace >= 3 && f === lastFace - 3)) continue;
    const ncp = cpMove[cp * 10 + k], nud = udMove[ud * 10 + k], nsp = spMove[sp * 10 + k];
    let h = CPP[ncp * 24 + nsp];
    const h2 = UDP[nud * 24 + nsp];
    if (h2 > h) h = h2;
    if (h >= depthLeft) continue;
    path2[d] = P2MOVES[k];
    if (depthLeft === 1) return true;
    if (dfs2(ncp, nud, nsp, depthLeft - 1, f, d + 1)) return true;
    if (aborted) return false;
  }
  return false;
}

function leaf(d1) {
  if (d1 > 0) {
    const lm = path1[d1 - 1];
    const lf = (lm / 3) | 0;
    if (lf === 0 || lf === 3 || lm % 3 === 1) return; // would have been found one move earlier
  }
  const maxLen2 = maxTotal - d1;
  if (maxLen2 < 0) { levelDone = true; return; }
  let cp = tcpA, cp2 = tcpB, ep = tepA, ep2 = tepB;
  for (let i = 0; i < 8; i++) cp[i] = startCP[i];
  for (let i = 0; i < 12; i++) ep[i] = startEP[i];
  for (let s = 0; s < d1; s++) {
    const mv = MOVE_CUB[path1[s]];
    for (let i = 0; i < 8; i++) cp2[i] = cp[mv.cp[i]];
    for (let i = 0; i < 12; i++) ep2[i] = ep[mv.ep[i]];
    let t = cp; cp = cp2; cp2 = t;
    t = ep; ep = ep2; ep2 = t;
  }
  const cpR = rank8(cp), udR = rank8(ep), spR = rank4s(ep);
  let h = CPP[cpR * 24 + spR];
  const h2 = UDP[udR * 24 + spR];
  if (h2 > h) h = h2;
  const lastFace = d1 > 0 ? ((path1[d1 - 1] / 3) | 0) : -1;
  for (let d2 = h; d2 <= maxLen2; d2++) {
    if (dfs2(cpR, udR, spR, d2, lastFace, 0)) {
      const sol = [];
      for (let i = 0; i < d1; i++) sol.push(path1[i]);
      for (let i = 0; i < d2; i++) sol.push(path2[i]);
      maxTotal = solCb(sol);
      if (maxTotal < 0) aborted = true;
      else if (maxTotal < limit1) levelDone = true;
      return;
    }
    if (aborted) return;
  }
}

function dfs1(tw, fl, sl, depthLeft, lastFace, d) {
  if (++nodes > nodeLimit) { aborted = true; return; }
  for (let f = 0; f < 6; f++) {
    if (f === lastFace || (lastFace >= 3 && f === lastFace - 3)) continue;
    for (let p = 0; p < 3; p++) {
      const m = f * 3 + p;
      const nt = twistMove[tw * 18 + m], nf = flipMove[fl * 18 + m], ns = sliceMove[sl * 18 + m];
      let h = ST[ns * NT + nt];
      const h2 = SF[ns * NF + nf];
      if (h2 > h) h = h2;
      const h3 = TF[nt * NF + nf];
      if (h3 > h) h = h3;
      if (h >= depthLeft) continue;
      path1[d] = m;
      if (depthLeft === 1) leaf(d + 1);
      else dfs1(nt, nf, ns, depthLeft - 1, f, d + 1);
      if (aborted || levelDone) return;
    }
  }
}

// returns true when the whole search space (depth <= maxTotalInit) was exhausted
function searchView(cub, budget, maxTotalInit, cb) {
  nodes = 0; nodeLimit = budget; aborted = false; levelDone = false;
  maxTotal = maxTotalInit; solCb = cb;
  startCP = cub.cp; startEP = cub.ep;
  const tw = twistOf(cub), fl = flipOf(cub), sl = sliceOf(cub);
  for (limit1 = 0; limit1 <= maxTotal && !aborted; limit1++) {
    levelDone = false;
    if (limit1 === 0) {
      if (tw === 0 && fl === 0 && sl === SOLVED_SLICE) leaf(0);
    } else dfs1(tw, fl, sl, limit1, -1, 0);
  }
  return !aborted;
}

/* ------------------------------------------------------------------ */
/* views: 3 axes in the U/D role x (cube, inverse cube)                */
/* ------------------------------------------------------------------ */
function makeView(facelets, o, inv) {
  const arr = o === 0 ? facelets : rotateFacelets(facelets, o);
  let cub = parseFacelets(arr);
  if (cub === null) return null;
  if (inv) cub = invCubie(cub);
  return { o, inv, cub };
}
function toOriginal(view, mv) {
  let seq = mv.slice();
  if (view.inv) {
    seq.reverse();
    seq = seq.map((m) => ((m / 3) | 0) * 3 + (2 - (m % 3)));
  }
  if (view.o) seq = seq.map((m) => BACK_FACE[view.o][(m / 3) | 0] * 3 + (m % 3));
  return seq;
}

function runView(c, view, budget, maxTotalInit, stopAfterFirst) {
  const cb = (mv) => {
    const seq = toOriginal(view, mv);
    if (!verifyGeo(c.orig, seq)) return maxTotal; // never expected; keep searching
    if (seq.length < c.bestLen) { c.best = seq; c.bestLen = seq.length; c.dirty = true; }
    return stopAfterFirst ? -1 : seq.length - 1;
  };
  return searchView(view.cub, budget, maxTotalInit, cb);
}

function firstSolution(c) {
  const plans = [[3e6, 28], [60e6, 40]];
  for (const [budget, mt] of plans) {
    for (const view of c.views) {
      runView(c, view, budget, mt, true);
      if (c.bestLen < Infinity) return;
    }
  }
}

/* ------------------------------------------------------------------ */
/* driver                                                              */
/* ------------------------------------------------------------------ */
function readFacelets(text) {
  const s = text.replace(/\s+/g, '');
  if (s.length !== 54) return null;
  const centers = [4, 13, 22, 31, 40, 49].map((i) => s[i]);
  let map = new Map();
  centers.forEach((ch, f) => map.set(ch, f));
  if (map.size !== 6) { map = new Map(); 'URFDLB'.split('').forEach((ch, f) => map.set(ch, f)); }
  const arr = new Uint8Array(54);
  for (let i = 0; i < 54; i++) {
    const v = map.get(s[i]);
    if (v === undefined) return null;
    arr[i] = v;
  }
  return arr;
}
function writeSolution(outDir, c) {
  const dir = nodePath.join(outDir, c.id);
  fs.mkdirSync(dir, { recursive: true });
  const text = c.bestLen === Infinity ? '' : c.best.map((m) => MOVE_NAMES[m]).join(' ');
  fs.writeFileSync(nodePath.join(dir, 'solution.txt'), text + '\n');
}

function main() {
  const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  const ids = fs.readdirSync(inDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  buildTables();

  const cubes = [];
  for (const id of ids) {
    const file = nodePath.join(inDir, id, 'cube.txt');
    if (!fs.existsSync(file)) continue;
    const c = { id, orig: null, views: [], best: [], bestLen: Infinity, dirty: false };
    const arr = readFacelets(fs.readFileSync(file, 'utf8'));
    if (arr !== null) {
      c.orig = arr;
      const base = parseFacelets(arr);
      if (base !== null && validCubie(base)) {
        for (const [o, inv] of [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1]]) {
          const v = makeView(arr, o, inv);
          if (v) c.views.push(v);
        }
      }
    }
    cubes.push(c);
  }
  // pass A: a first valid solution for every cube, written immediately (insurance)
  for (const c of cubes) {
    if (c.views.length) firstSolution(c);
    writeSolution(outDir, c);
    c.dirty = false;
  }
  // pass B: improve with fixed node budgets, round by round over all cubes
  const live = cubes.filter((c) => c.views.length && c.bestLen < Infinity);
  const perCube = TOTAL_NODES / Math.max(1, live.length);
  outer:
  for (let r = 0; r < ROUND_FRACTIONS.length; r++) {
    const perView = (perCube * ROUND_FRACTIONS[r]) / 6;
    for (const c of live) {
      if (Date.now() - START_MS > WALL_GUARD_MS) break outer;
      for (const view of c.views) {
        if (c.bestLen <= 0) break;
        runView(c, view, perView, c.bestLen - 1, false);
      }
      if (c.dirty) { writeSolution(outDir, c); c.dirty = false; }
    }
  }
  if (process.env.CUBE_VERBOSE) {
    const lens = cubes.map((c) => c.bestLen);
    console.error('lengths', lens.join(' '), 'mean', (lens.reduce((a, b) => a + b, 0) / lens.length).toFixed(2), 'ms', Date.now() - START_MS);
  }
}

if (require.main === module) main();
else module.exports = { buildTables, MOVE_PERM, MOVE_CUB, SOLVED, mulCubie, invCubie, parseFacelets, validCubie, cornerFacelet, edgeFacelet, cornerColor, edgeColor, FPOS, FNRM, applyPerm, verifyGeo, twistMove, flipMove, sliceMove, MOVE_NAMES };
