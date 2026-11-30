// Rubik's Cube solver for make.fun bounty rubiks-cube-solver-01-run-20261129.
//
// Method: Herbert Kociemba's two-phase algorithm, implemented from scratch.
// Phase 1 drives the cube into the subgroup <U, D, R2, F2, L2, B2> (all
// corners and edges oriented, slice edges in the slice); phase 2 finishes
// inside that subgroup. Coordinates are twist (3^7), flip (2^11), the
// slice-edge combination together with the permutation of the four slice
// edges, the permutation of corners URF..DLF and of edges UR..DF. Every
// move table and pruning table is generated at run time from the cubie
// model by breadth-first search, so the repository ships no lookup data.
//
// The search is iterative-deepening depth-first with pruning-table lower
// bounds, and the budget is counted in nodes only: no clock, no randomness,
// fixed move order, so two runs produce byte-identical output. Each cube
// is searched from six different viewpoints (the cube, its inverse, and
// whole-cube rotations that put R or F on top, each also inverted), with a
// fixed 1,000,000-node budget per viewpoint, and the shortest solution wins.
//
// Node 22, TypeScript erasable syntax only, no dependencies.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cubie model
// Faces U R F D L B = 0..5. A move is face*3 + power, power 0 = quarter turn
// clockwise as seen looking at the face, 1 = half turn, 2 = counter-clockwise.
// BASIC[f] is the quarter turn of face f, written as: for each destination
// position, which cubie moves there and how its orientation changes. These
// six tables are the cube itself, and they agree with the kit's cube.mjs.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Corners URF UFL ULB UBR DFR DLF DBL DRB; edges UR UF UL UB DR DF DL DB FR FL BL BR.
// Facelet indices of each cubie's stickers in Kociemba's 54-letter string,
// faces in order U R F D L B, nine facelets each, row by row.
// (U 0-8, R 9-17, F 18-26, D 27-35, L 36-44, B 45-53.)
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
const FACE_LETTERS = 'URFDLB';

type Cubie = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

function freshCube(): Cubie {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function identityCube(c: Cubie): void {
  for (let i = 0; i < 8; i++) { c.cp[i] = i; c.co[i] = 0; }
  for (let i = 0; i < 12; i++) { c.ep[i] = i; c.eo[i] = 0; }
}

// Apply one quarter turn of face f to cube c, in place.
function applyBasic(c: Cubie, f: number): void {
  const m = BASIC[f];
  const cp = new Array(8); const co = new Array(8);
  for (let i = 0; i < 8; i++) { cp[i] = c.cp[m.cp[i]]; co[i] = (c.co[m.cp[i]] + m.co[i]) % 3; }
  const ep = new Array(12); const eo = new Array(12);
  for (let i = 0; i < 12; i++) { ep[i] = c.ep[m.ep[i]]; eo[i] = (c.eo[m.ep[i]] + m.eo[i]) % 2; }
  c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
}

// Apply move m (face*3 + power) to cube c, in place.
function applyMove(c: Cubie, move: number): void {
  const face = (move / 3) | 0;
  const times = (move % 3) + 1;
  for (let k = 0; k < times; k++) applyBasic(c, face);
}

// Parse a 54-letter facelet string (Kociemba order) into a cubie cube.
// Returns null when the string names no cube (bad letters, wrong centres,
// a duplicated or missing cubie).
function cubeFromFacelets(s: string): Cubie | null {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACE_LETTERS[i]) return null;
  const c = freshCube();
  const seenC = new Set<number>();
  const seenE = new Set<number>();
  for (let i = 0; i < 8; i++) {
    // A corner's orientation is the slot holding its U or D sticker.
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const a = s[CORNER_FACELET[i][ori]];
    const b = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const d = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === a && cc[1] === b && cc[2] === d);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

// ---------------------------------------------------------------- combinatorics
// Binomial coefficients C(n, k) for n, k up to 12.
const CNK: number[][] = [];
for (let n = 0; n <= 12; n++) {
  CNK[n] = [];
  for (let k = 0; k <= 12; k++) {
    if (k < 0 || k > n) CNK[n][k] = 0;
    else if (k === 0 || k === n) CNK[n][k] = 1;
    else CNK[n][k] = CNK[n - 1][k - 1] + CNK[n - 1][k];
  }
}

// Rank of a sorted k-subset of {0..n-1} in colex order: sum of C(pos[t], t+1).
function combRank(pos: number[]): number {
  let r = 0;
  for (let t = 0; t < pos.length; t++) r += CNK[pos[t]][t + 1];
  return r;
}

// Inverse of combRank: the sorted k-subset of {0..n-1} with the given rank.
function combUnrank(rank: number, k: number, n: number): number[] {
  const pos = new Array(k);
  let r = rank;
  for (let t = k - 1; t >= 0; t--) {
    let c = t;
    while (c + 1 < n && CNK[c + 1][t + 1] <= r) c++;
    pos[t] = c;
    r -= CNK[c][t + 1];
  }
  return pos;
}

// Lehmer rank of a permutation of 0..m-1 (factorial number system).
function permRank(a: number[]): number {
  let r = 0;
  const m = a.length;
  for (let i = 0; i < m; i++) {
    let smaller = 0;
    for (let j = i + 1; j < m; j++) if (a[j] < a[i]) smaller++;
    r = r * (m - i) + smaller;
  }
  return r;
}

// Inverse of permRank: the permutation of 0..m-1 with the given rank.
// The rank's factorial digits are taken from the most significant one down:
// digit i is divided out by (m-1-i)!.
function permUnrank(rank: number, m: number): number[] {
  const pool: number[] = [];
  for (let i = 0; i < m; i++) pool.push(i);
  const out = new Array(m);
  const fact = [1];
  for (let i = 1; i <= m; i++) fact[i] = fact[i - 1] * i;
  let r = rank;
  for (let i = 0; i < m; i++) {
    const div = fact[m - 1 - i];
    const idx = (r / div) | 0;
    r -= idx * div;
    out[i] = pool.splice(idx, 1)[0];
  }
  return out;
}

// ---------------------------------------------------------------- coordinates
// Each coordinate has a get (cube -> index) and a set (index -> a cube whose
// other coordinates are the identity), used to build the move tables. The
// solved state has index 0 in every coordinate.

function twistGet(c: Cubie): number {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + c.co[i];
  return v;
}
function twistSet(idx: number, c: Cubie): void {
  identityCube(c);
  let sum = 0;
  let v = idx;
  for (let i = 6; i >= 0; i--) { c.co[i] = v % 3; sum += c.co[i]; v = (v / 3) | 0; }
  c.co[7] = (3 - (sum % 3)) % 3;
}

function flipGet(c: Cubie): number {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + c.eo[i];
  return v;
}
function flipSet(idx: number, c: Cubie): void {
  identityCube(c);
  let sum = 0;
  let v = idx;
  for (let i = 10; i >= 0; i--) { c.eo[i] = v % 2; sum += c.eo[i]; v = (v / 2) | 0; }
  c.eo[11] = (2 - (sum % 2)) % 2;
}

// Slice edges are FR FL BL BR (pieces 8..11). Index = combination * 24 +
// permutation. In colex order the solved combination (slice edges sitting
// in the slice positions 8,9,10,11) ranks 494, so the combination rank is
// flipped: (494 - combRank) puts the solved state at 0, which is where the
// pruning-table BFS starts.
function sliceGet(c: Cubie): number {
  const pos: number[] = [];
  const vals: number[] = [];
  for (let i = 0; i < 12; i++) {
    if (c.ep[i] >= 8) { pos.push(i); vals.push(c.ep[i] - 8); }
  }
  return (494 - combRank(pos)) * 24 + permRank(vals);
}
function sliceSet(idx: number, c: Cubie): void {
  identityCube(c);
  const pos = combUnrank(494 - ((idx / 24) | 0), 4, 12);
  const vals = permUnrank(idx % 24, 4);
  const used = new Set<number>(pos);
  const rest = [0, 1, 2, 3, 4, 5, 6, 7];
  let ri = 0;
  for (let i = 0; i < 12; i++) {
    if (used.has(i)) c.ep[i] = vals[pos.indexOf(i)] + 8;
    else c.ep[i] = rest[ri++];
  }
}

// Corners URF..DLF (pieces 0..5). Index = combination * 720 + permutation.
function urfGet(c: Cubie): number {
  const pos: number[] = [];
  const vals: number[] = [];
  for (let i = 0; i < 8; i++) {
    if (c.cp[i] <= 5) { pos.push(i); vals.push(c.cp[i]); }
  }
  return combRank(pos) * 720 + permRank(vals);
}
function urfSet(idx: number, c: Cubie): void {
  identityCube(c);
  const pos = combUnrank((idx / 720) | 0, 6, 8);
  const vals = permUnrank(idx % 720, 6);
  const used = new Set<number>(pos);
  const rest = [6, 7];
  let ri = 0;
  for (let i = 0; i < 8; i++) {
    if (used.has(i)) c.cp[i] = vals[pos.indexOf(i)];
    else c.cp[i] = rest[ri++];
  }
}

// Edges UR..DF (pieces 0..5). Only defined inside the phase-1 subgroup,
// where the slice edges sit in the slice and pieces 0..5 live in positions
// 0..7. Index = combination * 720 + permutation.
function urdfGet(c: Cubie): number {
  const pos: number[] = [];
  const vals: number[] = [];
  for (let i = 0; i < 12; i++) {
    if (c.ep[i] <= 5) { pos.push(i); vals.push(c.ep[i]); }
  }
  return combRank(pos) * 720 + permRank(vals);
}
function urdfSet(idx: number, c: Cubie): void {
  identityCube(c);
  const pos = combUnrank((idx / 720) | 0, 6, 8);
  const vals = permUnrank(idx % 720, 6);
  const used = new Set<number>(pos);
  const rest = [6, 7];
  let ri = 0;
  for (let i = 0; i < 8; i++) {
    if (used.has(i)) c.ep[i] = vals[pos.indexOf(i)];
    else c.ep[i] = rest[ri++];
  }
  // Slice edges stay in the slice: the phase-1 subgroup representative.
  for (let i = 8; i < 12; i++) c.ep[i] = i;
}

// Corner permutation parity: the inversion count of cp, mod 2. A quarter
// turn flips it, a half turn leaves it.
function cornerParity(c: Cubie): number {
  let s = 0;
  for (let i = 7; i >= 1; i--) {
    for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  }
  return s % 2;
}

// ---------------------------------------------------------------- tables
const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 11880;
const N_URF = 20160;
const N_URDF = 20160;
const N_COMB = 495; // C(12, 4): slice-edge combinations
// The ten phase-2 moves <U, D, R2, F2, L2, B2>, as move numbers.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

let twistMove: Int32Array;
let flipMove: Int32Array;
let sliceMove: Int32Array;
let urfMove: Int32Array;
let urdfMove: Int32Array;
let pruneTwist: Uint8Array;
let pruneFlip: Uint8Array;
let pruneUrf: Uint8Array;
let pruneUrdf: Uint8Array;

// Move table for one coordinate: set each index on a scratch cube, turn
// each face through its three powers, read the coordinate back. A fourth
// quarter turn restores the representative cube.
function buildMoveTable(
  size: number,
  setFn: (i: number, c: Cubie) => void,
  getFn: (c: Cubie) => number,
): Int32Array {
  const table = new Int32Array(size * 18).fill(-1);
  const c = freshCube();
  for (let i = 0; i < size; i++) {
    setFn(i, c);
    for (let f = 0; f < 6; f++) {
      for (let k = 0; k < 3; k++) {
        applyBasic(c, f);
        table[i * 18 + f * 3 + k] = getFn(c);
      }
      applyBasic(c, f);
    }
  }
  return table;
}

// Breadth-first pruning table: table[i] is the fewest moves from the solved
// state (index 0) to state i, using only the given moves. `next` maps a
// state index and a move to the successor index.
function buildPrune(
  size: number,
  moves: number[],
  next: (i: number, m: number) => number,
): Uint8Array {
  const table = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  table[0] = 0;
  queue[0] = 0;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const cur = queue[head++];
    const d = table[cur];
    for (const m of moves) {
      const nxt = next(cur, m);
      if (nxt >= 0 && nxt < size && table[nxt] === 255) {
        table[nxt] = d + 1;
        queue[tail++] = nxt;
      }
    }
  }
  return table;
}

function initTables(): void {
  twistMove = buildMoveTable(N_TWIST, twistSet, twistGet);
  flipMove = buildMoveTable(N_FLIP, flipSet, flipGet);
  sliceMove = buildMoveTable(N_SLICE, sliceSet, sliceGet);
  urfMove = buildMoveTable(N_URF, urfSet, urfGet);
  // Only the phase-2 entries of this table are ever read: on other moves
  // the coordinate can leave its subgroup domain, which is harmless.
  urdfMove = buildMoveTable(N_URDF, urdfSet, urdfGet);

  const allMoves: number[] = [];
  for (let m = 0; m < 18; m++) allMoves.push(m);

  // Phase-1 pruning: (twist, slice combination) and (flip, slice
  // combination). The new slice combination depends only on the old
  // combination, so the representative is slice*24 (permutation 0).
  pruneTwist = buildPrune(N_TWIST * N_COMB, allMoves, (i, m) => {
    const slice = i % N_COMB;
    const twist = (i / N_COMB) | 0;
    return twistMove[twist * 18 + m] * N_COMB + ((sliceMove[(slice * 24) * 18 + m] / 24) | 0);
  });
  pruneFlip = buildPrune(N_FLIP * N_COMB, allMoves, (i, m) => {
    const slice = i % N_COMB;
    const flip = (i / N_COMB) | 0;
    return flipMove[flip * 18 + m] * N_COMB + ((sliceMove[(slice * 24) * 18 + m] / 24) | 0);
  });

  // Phase-2 pruning: (coordinate, slice permutation, corner parity), with
  // phase-2 moves only. In the flipped slice coordinate the solved
  // combination is 0, so a phase-2 slice representative is its permutation
  // part alone. A quarter turn flips corner parity, a half turn does not.
  const phase2Next = (moveTable: Int32Array) => (i: number, m: number): number => {
    const parity = i % 2;
    const sp = ((i / 2) | 0) % 24;
    const coord = (i / 48) | 0;
    const nCoord = moveTable[coord * 18 + m];
    const nsp = sliceMove[sp * 18 + m] % 24;
    const nParity = parity ^ ((m % 3) === 1 ? 0 : 1);
    return (nCoord * 24 + nsp) * 2 + nParity;
  };
  pruneUrf = buildPrune(N_URF * 24 * 2, MOVES2, phase2Next(urfMove));
  pruneUrdf = buildPrune(N_URDF * 24 * 2, MOVES2, phase2Next(urdfMove));
}

// ---------------------------------------------------------------- move order
// After a move of face `last`, the next face may not be `last`, and may not
// be the opposite face when that would duplicate an earlier ordering:
// opposite pairs are (U,D), (R,L), (F,B); after D, L or B the lower face of
// the pair is excluded, after U, R or F it is allowed. This canonical order
// keeps every move sequence in one form. Index 6 means "no previous move".
const NEXT1: Int8Array[] = [];
const NEXT2: Int8Array[] = [];
{
  for (let last = 0; last < 7; last++) {
    const a1: number[] = [];
    const a2: number[] = [];
    for (let face = 0; face < 6; face++) {
      if (last === 6 || (face !== last && face !== last - 3)) {
        for (let p = 0; p < 3; p++) a1.push(face * 3 + p);
      }
    }
    for (const m of MOVES2) {
      const face = (m / 3) | 0;
      if (last === 6 || (face !== last && face !== last - 3)) a2.push(m);
    }
    NEXT1.push(Int8Array.from(a1));
    NEXT2.push(Int8Array.from(a2));
  }
}

// Where each edge goes under each move: EDGE_POS_MOVE[m][p] is the new
// position of the edge currently at position p. Phase 1 tracks the
// positions of edges UR..DF (0..5) this way, so at a phase-1 leaf the
// URtoDF coordinate is recovered without replaying the cube.
const EDGE_POS_MOVE: number[][] = (() => {
  const out: number[][] = [];
  for (let m = 0; m < 18; m++) {
    const c = freshCube();
    applyMove(c, m);
    const arr = new Array(12);
    for (let to = 0; to < 12; to++) arr[c.ep[to]] = to;
    out.push(arr);
  }
  return out;
})();

// ---------------------------------------------------------------- search
const NODE_BUDGET_PER_ATTEMPT = 1000000;
const path = new Int8Array(48);
let nodeBudget = NODE_BUDGET_PER_ATTEMPT;
let bestMoves: number[] | null = null;
let bestLen = 23;
let spent = 0;
let stopSearch = false;

// Start coordinates of the cube under search.
let sFlip = 0;
let sTwist = 0;
let sSlice = 0;
let sSliceFull = 0;
let sUrf = 0;
let sParity = 0;

// Positions of edges UR..DF (0..5) on the cube reached by the current
// phase-1 path, updated in place as the search descends and restored after.
// savedPos holds one saved copy per depth, so no allocation happens in the
// hot loop.
const curPos = new Array(6).fill(0);
const savedPos = new Int8Array(48 * 6);

function dist1(flip: number, twist: number, slice: number): number {
  const a = pruneFlip[flip * N_COMB + slice];
  const b = pruneTwist[twist * N_COMB + slice];
  return a > b ? a : b;
}
function dist2(urdf: number, urf: number, slicePerm: number, parity: number): number {
  const a = pruneUrdf[(urdf * 24 + slicePerm) * 2 + parity];
  const b = pruneUrf[(urf * 24 + slicePerm) * 2 + parity];
  return a > b ? a : b;
}

// Phase 2: finish inside the subgroup, from absolute depth `depth` with
// `togo` moves left. Returns true when a solution of exactly this length
// was found; the moves sit in path[0..depth+togo).
function phase2(
  depth: number,
  togo: number,
  urdf: number,
  urf: number,
  slicePerm: number,
  parity: number,
  last: number,
): boolean {
  if (++spent > nodeBudget) { stopSearch = true; return false; }
  const d = dist2(urdf, urf, slicePerm, parity);
  if (togo === 0) return d === 0;
  if (d > togo) return false;
  const next = NEXT2[last];
  for (let k = 0; k < next.length; k++) {
    const m = next[k];
    path[depth] = m;
    if (phase2(
      depth + 1, togo - 1,
      urdfMove[urdf * 18 + m], urfMove[urf * 18 + m],
      sliceMove[slicePerm * 18 + m] % 24,
      parity ^ ((m % 3) === 1 ? 0 : 1),
      (m / 3) | 0,
    )) return true;
    if (stopSearch) return false;
  }
  return false;
}

// Recover the URtoDF coordinate from the tracked positions of edges 0..5.
function urdfFromPos(): number {
  const sorted = curPos.slice().sort((a, b) => a - b);
  const order: number[] = [];
  for (const pos of sorted) order.push(curPos.indexOf(pos));
  return combRank(sorted) * 720 + permRank(order);
}

// Try phase 2 from a phase-1 leaf of length d1. `urdf` is the leaf's
// URtoDF coordinate; the other coordinates are walked from the start cube
// along the phase-1 path. Only total lengths below the current best are
// tried, so the search keeps improving until the budget runs out.
function startPhase2(d1: number, urdf: number): void {
  let urf = sUrf;
  let sliceFull = sSliceFull;
  let parity = sParity;
  for (let i = 0; i < d1; i++) {
    const m = path[i];
    urf = urfMove[urf * 18 + m];
    sliceFull = sliceMove[sliceFull * 18 + m];
    parity = parity ^ ((m % 3) === 1 ? 0 : 1);
  }
  const slicePerm = sliceFull % 24;
  const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
  const d2min = dist2(urdf, urf, slicePerm, parity);
  for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
    if (phase2(d1, d2, urdf, urf, slicePerm, parity, last)) {
      bestMoves = Array.from(path.subarray(0, d1 + d2));
      bestLen = d1 + d2;
      return;
    }
    if (stopSearch) return;
  }
}

// Phase 1: iterative-deepening search for the subgroup, to depth `togo`.
function phase1(
  depth: number,
  togo: number,
  flip: number,
  twist: number,
  slice: number,
  last: number,
): void {
  if (++spent > nodeBudget) { stopSearch = true; return; }
  const d = dist1(flip, twist, slice);
  if (togo === 0) {
    // A leaf ending in a phase-2 move would be re-found at a shorter d1.
    if (d === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth, urdfFromPos());
    return;
  }
  if (d > togo) return;
  const next = NEXT1[last];
  const base = depth * 6;
  for (let k = 0; k < next.length; k++) {
    const m = next[k];
    path[depth] = m;
    for (let e = 0; e < 6; e++) savedPos[base + e] = curPos[e];
    const pm = EDGE_POS_MOVE[m];
    for (let e = 0; e < 6; e++) curPos[e] = pm[curPos[e]];
    phase1(
      depth + 1, togo - 1,
      flipMove[flip * 18 + m], twistMove[twist * 18 + m],
      (sliceMove[(slice * 24) * 18 + m] / 24) | 0,
      (m / 3) | 0,
    );
    for (let e = 0; e < 6; e++) curPos[e] = savedPos[base + e];
    if (stopSearch) return;
  }
}

// ---------------------------------------------------------------- viewpoints
// The inverse of a cube: every cubie goes back to where it came from, with
// its orientation negated (corners) or kept (edges).
function invertCube(c: Cubie): Cubie {
  const out = freshCube();
  for (let i = 0; i < 8; i++) { out.cp[c.cp[i]] = i; out.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { out.ep[c.ep[i]] = i; out.eo[c.ep[i]] = c.eo[i]; }
  return out;
}

// The inverse of a move sequence: reversed, with quarter turns swapped.
function invertMoves(moves: number[]): number[] {
  const out: number[] = [];
  for (let i = moves.length - 1; i >= 0; i--) {
    const m = moves[i];
    const p = m % 3;
    out.push(m - p + (p === 0 ? 2 : p === 2 ? 0 : 1));
  }
  return out;
}

// ---- whole-cube rotations (facelet geometry) ----
// Facelet i sits on face f = i/9, at local row r and column c. Its 3D
// position (x right, y up, z front) and outward normal follow from the net
// layout: U on top, F in front, R on the right, D below, L on the left,
// B behind.
const FL_POS: number[][] = [];
const FL_NOR: number[][] = [];
for (let i = 0; i < 54; i++) {
  const f = (i / 9) | 0;
  const r = ((i % 9) / 3) | 0;
  const c = i % 3;
  let pos: number[];
  let nor: number[];
  if (f === 0) { pos = [c - 1, 1, r - 1]; nor = [0, 1, 0]; }
  else if (f === 1) { pos = [1, 1 - r, 1 - c]; nor = [1, 0, 0]; }
  else if (f === 2) { pos = [c - 1, 1 - r, 1]; nor = [0, 0, 1]; }
  else if (f === 3) { pos = [c - 1, -1, 1 - r]; nor = [0, -1, 0]; }
  else if (f === 4) { pos = [-1, 1 - r, c - 1]; nor = [-1, 0, 0]; }
  else { pos = [1 - c, 1 - r, -1]; nor = [0, 0, -1]; }
  FL_POS.push(pos);
  FL_NOR.push(nor);
}
const FL_KEY = new Map<string, number>();
for (let i = 0; i < 54; i++) FL_KEY.set(FL_POS[i].join(',') + '|' + FL_NOR[i].join(','), i);

// A proper rotation, given by the images of the basis vectors e_x, e_y, e_z.
type Rot = { ix: number[]; iy: number[]; iz: number[] };

function applyRot(v: number[], rot: Rot): number[] {
  return [
    v[0] * rot.ix[0] + v[1] * rot.iy[0] + v[2] * rot.iz[0],
    v[0] * rot.ix[1] + v[1] * rot.iy[1] + v[2] * rot.iz[1],
    v[0] * rot.ix[2] + v[1] * rot.iy[2] + v[2] * rot.iz[2],
  ];
}

const UNITS: number[][] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
function cross(a: number[], b: number[]): number[] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

// All 24 proper rotations of the cube.
function allRotations(): Rot[] {
  const out: Rot[] = [];
  for (const ix of UNITS) {
    for (const iy of UNITS) {
      if (ix[0] * iy[0] + ix[1] * iy[1] + ix[2] * iy[2] !== 0) continue;
      out.push({ ix, iy, iz: cross(ix, iy) });
    }
  }
  return out;
}

const FACE_NOR = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];

// Rotate a facelet string. Returns the rotated string plus the face map: a
// move on rotated face f' is a move on original face faceMap[f'], with the
// same power (a proper rotation preserves clockwise direction).
function rotateString(s: string, rot: Rot): { str: string; faceMap: number[] } {
  const out = new Array(54);
  // rename[f]: the face that original face f's colour moves to.
  const rename = new Array(6);
  for (let f = 0; f < 6; f++) {
    const img = applyRot(FACE_NOR[f], rot);
    rename[f] = FACE_NOR.findIndex((n) => n[0] === img[0] && n[1] === img[1] && n[2] === img[2]);
  }
  for (let i = 0; i < 54; i++) {
    const np = applyRot(FL_POS[i], rot);
    const nn = applyRot(FL_NOR[i], rot);
    const j = FL_KEY.get(np.join(',') + '|' + nn.join(',')) as number;
    out[j] = FACE_LETTERS[rename[FACE_LETTERS.indexOf(s[i])]];
  }
  const faceMap = new Array(6);
  for (let f = 0; f < 6; f++) faceMap[rename[f]] = f;
  return { str: out.join(''), faceMap };
}

// The rotation that sends face `upFace` to U (the vertical axis). The first
// such rotation in enumeration order is used, which is fixed.
function rotationForAxis(upFace: number): Rot {
  for (const rot of allRotations()) {
    const img = applyRot(FACE_NOR[upFace], rot);
    if (img[0] === 0 && img[1] === 1 && img[2] === 0) return rot;
  }
  throw new Error('no rotation sends this face up');
}

// Solve one cube from one viewpoint. `upFace` 0 means no rotation; 1 and 2
// rotate R and F onto U, which gives the search a different phase-1
// subgroup. `invert` solves the inverse cube and inverts the answer back.
// Returns the move list (empty when the budget found nothing) and the nodes
// spent.
function solveCube(
  cube: Cubie,
  faceletStr: string,
  invert: boolean,
  upFace: number,
): { moves: number[]; nodes: number } {
  let target = cube;
  let faceMap: number[] | null = null;
  if (upFace > 0) {
    const rot = rotateString(faceletStr, rotationForAxis(upFace));
    const rc = cubeFromFacelets(rot.str);
    if (rc === null) throw new Error('rotated cube invalid');
    target = rc;
    faceMap = rot.faceMap;
  }
  if (invert) target = invertCube(target);

  nodeBudget = NODE_BUDGET_PER_ATTEMPT;
  sFlip = flipGet(target);
  sTwist = twistGet(target);
  sSliceFull = sliceGet(target);
  sSlice = (sSliceFull / 24) | 0;
  sUrf = urfGet(target);
  sParity = cornerParity(target);
  for (let i = 0; i < 12; i++) if (target.ep[i] <= 5) curPos[target.ep[i]] = i;
  bestMoves = null;
  bestLen = 23;
  spent = 0;
  stopSearch = false;

  for (let d1 = 0; d1 < bestLen && !stopSearch; d1++) {
    phase1(0, d1, sFlip, sTwist, sSlice, 6);
  }

  let moves = bestMoves ?? [];
  if (invert && moves.length > 0) moves = invertMoves(moves);
  if (faceMap !== null && moves.length > 0) {
    moves = moves.map((m) => (faceMap as number[])[(m / 3) | 0] * 3 + (m % 3));
  }
  return { moves, nodes: spent };
}

// The six viewpoints, each with a fixed 1,000,000-node budget:
// the cube, its inverse, R-on-top, F-on-top, and the two rotations inverted.
const ATTEMPTS = [
  { invert: false, upFace: 0 },
  { invert: true, upFace: 0 },
  { invert: false, upFace: 1 },
  { invert: false, upFace: 2 },
  { invert: true, upFace: 1 },
  { invert: true, upFace: 2 },
];

const MOVE_NAME = (m: number): string => FACE_LETTERS[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---------------------------------------------------------------- driver
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

initTables();

for (const id of readdirSync(I).sort()) {
  const faceletStr = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = cubeFromFacelets(faceletStr);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  let best: number[] = [];
  for (const att of ATTEMPTS) {
    const { moves } = solveCube(cube, faceletStr, att.invert, att.upFace);
    if (moves.length > 0 && (best.length === 0 || moves.length < best.length)) best = moves;
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), best.map(MOVE_NAME).join(' ') + '\n');
}
