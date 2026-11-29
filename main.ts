// Helix — a Rubik's Cube solver for make.fun (rubiks-cube-solver-01-run-20261129).
// makefun anchor 6c7395f54d37574ffbfed083ee163ec3db594eb4 round 34383590
//
// Strategy: a fresh implementation of Kociemba's two-phase search, run from
// six whole-cube orientations (the identity, three yaw turns, pitch, roll —
// covering all three axes), keeping the shortest solution found. Every
// budget is a fixed node count, never the wall clock, so two runs write
// byte-identical output. A bounded IDA* optimal search was prototyped and
// measured first: with the pruning tables that fit the time/memory budget
// the heuristic sits at 7-8 against an optimum of ~15-16, so its tree grows
// ~11x per bound and needs billions of nodes — it never shortened a
// two-phase solution in practice, so it is not part of this engine.
//
// Node 22, no dependencies, no network. Plain JavaScript in this .ts file.
// Reads MAKEFUN_INPUT_DIR (default /input), writes MAKEFUN_OUTPUT_DIR
// (default /output), one /output/<id>/solution.txt per instance.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ------------------------------------------------------------------ moves
// Faces in Kociemba order. A move number is face*3 + power, power 0 = quarter
// turn clockwise, 1 = half turn, 2 = counter-clockwise quarter turn. Each
// counts one move (half-turn metric). 18 moves in total.
const FACES = 'URFDLB';
const MOVE_NAMES = [];
for (let f = 0; f < 6; f++)
  for (const p of ['', '2', "'"]) MOVE_NAMES.push(FACES[f] + p);

// Corners URF UFL ULB UBR DFR DLF DBL DRB; edges UR UF UL UB DR DF DL DB FR FL BL BR.
const URF = 0, UFL = 1, ULB = 2, UBR = 3, DFR = 4, DLF = 5, DBL = 6, DRB = 7;
const UR = 0, UF = 1, UL = 2, UB = 3, DR = 4, DF = 5, DL = 6, DB = 7, FR = 8, FL = 9, BL = 10, BR = 11;

// The six face turns as cubie permutations + orientation deltas.
// cp[to] = corner that moves into position `to`; co[to] = twist added there;
// ep/eo likewise for edges. These six tables define the cube geometry.
const BASIC = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// ------------------------------------------------------------------ facelets
// Facelet index = 9*face + (row*3+col), faces read row by row from outside
// with U up. Corner/edge facelet positions and the colour letters of the
// cubie that belongs at each position when solved.
const fl = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fl('U', 9), fl('R', 1), fl('F', 3)], [fl('U', 7), fl('F', 1), fl('L', 3)],
  [fl('U', 1), fl('L', 1), fl('B', 3)], [fl('U', 3), fl('B', 1), fl('R', 3)],
  [fl('D', 3), fl('F', 9), fl('R', 7)], [fl('D', 1), fl('L', 9), fl('F', 7)],
  [fl('D', 7), fl('B', 9), fl('L', 7)], [fl('D', 9), fl('R', 9), fl('B', 7)],
];
const EDGE_FACELET = [
  [fl('U', 6), fl('R', 2)], [fl('U', 8), fl('F', 2)], [fl('U', 4), fl('L', 2)], [fl('U', 2), fl('B', 2)],
  [fl('D', 6), fl('R', 8)], [fl('D', 2), fl('F', 8)], [fl('D', 4), fl('L', 8)], [fl('D', 8), fl('B', 8)],
  [fl('F', 6), fl('R', 4)], [fl('F', 4), fl('L', 6)], [fl('B', 6), fl('L', 4)], [fl('B', 4), fl('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// ------------------------------------------------------------------ cube
// Cubie state: cp/co for the 8 corners, ep/eo for the 12 edges.
class Cube {
  constructor() {
    this.cp = [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  clone() {
    const c = new Cube();
    c.cp = this.cp.slice(); c.co = this.co.slice();
    c.ep = this.ep.slice(); c.eo = this.eo.slice();
    return c;
  }
  // Compose this cube with a face turn (this * turn), corners only / edges only.
  cornerMul(m) {
    const cp = new Array(8), co = new Array(8);
    for (let t = 0; t < 8; t++) {
      const s = m.cp[t];
      cp[t] = this.cp[s];
      co[t] = (this.co[s] + m.co[t]) % 3;
    }
    this.cp = cp; this.co = co;
    return this;
  }
  edgeMul(m) {
    const ep = new Array(12), eo = new Array(12);
    for (let t = 0; t < 12; t++) {
      const s = m.ep[t];
      ep[t] = this.ep[s];
      eo[t] = (this.eo[s] + m.eo[t]) % 2;
    }
    this.ep = ep; this.eo = eo;
    return this;
  }
  // Apply move number m (face*3+power): the face turn (power+1) times.
  turn(m) {
    const face = BASIC[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) this.cornerMul(face).edgeMul(face);
    return this;
  }
  apply(moves) {
    for (const m of moves) this.turn(m);
    return this;
  }
  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }
  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++)
      for (let n = 0; n < 3; n++)
        out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    for (let i = 0; i < 12; i++)
      for (let n = 0; n < 2; n++)
        out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    return out.join('');
  }
  // Parse a 54-letter facelet string, or null when it names no real cube.
  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set(), seenE = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const a = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const b = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === a && cc[2] === b);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j; c.co[i] = ori;
    }
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) {
        j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
        o = 1;
      }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j; c.eo[i] = o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

// ------------------------------------------------------------------ coordinates
// A coordinate is a projection of the cube onto a small numbered state space,
// with get(cube) and set(cube, index) inverses. Coordinates used:
//   twist  corner orientation, base 3 over co[0..6]              (2187)
//   flip   edge orientation, base 2 over eo[0..10]               (2048)
//   URFtoDLF / URtoDF / FRtoBR / URtoUL / UBtoDF: positions of a
//     subset of cubies, combination index * factorial + perm index
//   slice  = FRtoBR / 24 (which positions hold the 4 middle edges) (495)
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800];
function cnk(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = n, j = 1; j <= k; i--, j++) s = (s * i) / j;
  return s;
}
function rotL(a, l, r) {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
}
function rotR(a, l, r) {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
}

// Subset-position coordinate: pieces `lo..hi` of the corners (corners=true)
// or edges, counted from the start of the array unless fromEnd.
function subsetCoord(corners, lo, hi, fromEnd) {
  const n = hi - lo + 1; // pieces tracked
  const total = corners ? 8 : 12;
  const name = corners ? 'cp' : 'ep';
  const maxB = FACT[n];
  const tmp = new Array(n);
  return {
    size: cnk(total, n) * maxB,
    get(cube) {
      const perm = cube[name];
      for (let i = 0; i < n; i++) tmp[i] = -1;
      let a = 0, b = 0, x = 0;
      if (fromEnd) {
        for (let j = total - 1; j >= 0; j--) {
          if (lo <= perm[j] && perm[j] <= hi) {
            a += cnk(total - 1 - j, x + 1);
            tmp[n - 1 - x] = perm[j];
            x++;
          }
        }
      } else {
        for (let j = 0; j < total; j++) {
          if (lo <= perm[j] && perm[j] <= hi) {
            a += cnk(j, x + 1);
            tmp[x] = perm[j];
            x++;
          }
        }
      }
      for (let j = n - 1; j >= 0; j--) {
        let k = 0;
        while (tmp[j] !== lo + j) { rotL(tmp, 0, j); k++; }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
    set(cube, index) {
      for (let i = 0; i < n; i++) tmp[i] = i + lo;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const perm = cube[name];
      for (let i = 0; i < total; i++) perm[i] = -1;
      for (let j = 1; j < n; j++) {
        let k = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (k > 0) { rotR(tmp, 0, j); k--; }
      }
      let x = n - 1;
      if (fromEnd) {
        for (let j = 0; j < total; j++) {
          const c = cnk(total - 1 - j, x + 1);
          if (a - c >= 0) { perm[j] = tmp[n - 1 - x]; a -= c; x--; }
        }
      } else {
        for (let j = total - 1; j >= 0; j--) {
          const c = cnk(j, x + 1);
          if (a - c >= 0) { perm[j] = tmp[x]; a -= c; x--; }
        }
      }
      return cube;
    },
  };
}

const COORD = {
  twist: {
    size: 2187,
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i];
      return v;
    },
    set(cube, t) {
      let parity = 0;
      for (let i = 6; i >= 0; i--) {
        const o = t % 3; t = (t / 3) | 0;
        cube.co[i] = o; parity += o;
      }
      cube.co[7] = (3 - (parity % 3)) % 3;
      return cube;
    },
  },
  flip: {
    size: 2048,
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i];
      return v;
    },
    set(cube, f) {
      let parity = 0;
      for (let i = 10; i >= 0; i--) {
        const o = f % 2; f = (f / 2) | 0;
        cube.eo[i] = o; parity += o;
      }
      cube.eo[11] = (2 - (parity % 2)) % 2;
      return cube;
    },
  },
  URFtoDLF: subsetCoord(true, 0, 5, false),
  URtoDF: subsetCoord(false, 0, 5, false),
  FRtoBR: subsetCoord(false, 8, 11, true),
  URtoUL: subsetCoord(false, 0, 2, false),
  UBtoDF: subsetCoord(false, 3, 5, false),
};

function cornerParity(cube) {
  let s = 0;
  for (let i = 7; i >= 1; i--)
    for (let j = i - 1; j >= 0; j--)
      if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
}

// ------------------------------------------------------------------ tables
// Sizes of the coordinate spaces.
const N_TWIST = 2187, N_FLIP = 2048, N_FRtoBR = 11880, N_SLICE = 495, N_SLICE2 = 24;
const N_URFtoDLF = 20160, N_URtoDF = 20160, N_URtoUL = 1320, N_UBtoDF = 1320;
const N_PARITY = 2;

// Phase-2 moves only: U, U2, U', R2, F2, D, D2, D', L2, B2.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

// Parity flip of a corner permutation under each move (quarter turns of
// R/F/L/B are odd, U/D and all half turns are even).
const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

// Allowed successors after a move of face `last` (6 = start): never the same
// face twice running, and opposite faces only in the order U,D / R,L / F,B,
// which removes duplicate sequences (opposite faces commute).
function nextMoves(last, phase2) {
  const out = [];
  const pool = phase2 ? MOVES2 : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  for (const m of pool) {
    const f = (m / 3) | 0;
    if (last !== 6 && (f === last || f === last - 3)) continue;
    out.push(m);
  }
  return out;
}
const NEXT1 = [];
const NEXT2 = [];
for (let last = 0; last <= 6; last++) {
  NEXT1.push(nextMoves(last, false));
  NEXT2.push(nextMoves(last, true));
}

const T = {}; // all move + pruning tables, built once

// Move table for one coordinate: table[state*18 + m] = state after move m.
// Built by stamping the coordinate onto a solved cube and turning it.
// `rows` caps how many states get a row: the URtoDF coordinate's full space
// is 665,280 states, but only the 20,160 states with the six U/D edges in
// the eight U/D positions are ever indexed (phase 2 runs inside the
// subgroup, where the slice edges stay put), so only those get rows.
function buildMoveTable(coord, corners, rows) {
  const size = rows === undefined ? coord.size : rows;
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = corners ? 'cornerMul' : 'edgeMul';
  for (let i = 0; i < size; i++) {
    coord.set(cube, i);
    // Reset the half of the cube this coordinate does not describe, so the
    // stamped cube is well defined (set() only writes its own cubies).
    if (corners) { cube.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; cube.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; }
    else { cube.cp = [0, 1, 2, 3, 4, 5, 6, 7]; cube.co = [0, 0, 0, 0, 0, 0, 0, 0]; }
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        cube[apply](BASIC[j]);
        table[i * 18 + j * 3 + k] = coord.get(cube);
      }
      cube[apply](BASIC[j]);
    }
  }
  return table;
}

// Breadth-first distances to state 0 over a coordinate space, following
// `moves`; `step(i, m)` gives the successor state. 255 = unreachable here.
function buildPruneTable(size, moves, step) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let done = 1;
  for (let depth = 0; done < size; depth++) {
    for (let i = 0; i < size; i++) {
      if (table[i] !== depth) continue;
      for (const m of moves) {
        const j = step(i, m);
        if (table[j] === 255) { table[j] = depth + 1; done++; }
      }
    }
  }
  return table;
}

const ALL18 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];

function initTables() {
  if (T.ready) return;
  T.twist = buildMoveTable(COORD.twist, true);
  T.flip = buildMoveTable(COORD.flip, false);
  T.FRtoBR = buildMoveTable(COORD.FRtoBR, false);
  T.URFtoDLF = buildMoveTable(COORD.URFtoDLF, true);
  T.URtoDF = buildMoveTable(COORD.URtoDF, false, N_URtoDF);
  T.URtoUL = buildMoveTable(COORD.URtoUL, false);
  T.UBtoDF = buildMoveTable(COORD.UBtoDF, false);

  // Merge the two 3-edge coordinates into the 6-edge URtoDF coordinate.
  T.merge = new Int32Array(336 * 336);
  const a = new Cube(), b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORD.URtoUL.set(a, x);
      COORD.UBtoDF.set(b, y);
      let bad = false;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) { bad = true; break; }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = bad ? -1 : COORD.URtoDF.get(b);
    }
  }

  // Phase-1 distances: (slice, twist) and (slice, flip) to the subgroup
  // <U,D,R2,F2,L2,B2>, over all 18 moves.
  const sliceOf = (fr) => (fr / N_SLICE2) | 0; // FRtoBR coord -> slice index
  T.p1Twist = buildPruneTable(N_SLICE * N_TWIST, ALL18, (i, m) => {
    const slice = i % N_SLICE, twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + sliceOf(T.FRtoBR[(slice * N_SLICE2) * 18 + m]);
  });
  T.p1Flip = buildPruneTable(N_SLICE * N_FLIP, ALL18, (i, m) => {
    const slice = i % N_SLICE, flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + sliceOf(T.FRtoBR[(slice * N_SLICE2) * 18 + m]);
  });

  // Phase-2 distances inside the subgroup, over its 10 moves. Index is
  // (coord * 24 + slicePerm) * 2 + parity, where slicePerm is FRtoBR % 24:
  // phase-2 moves keep the slice combination fixed, so stamping a FRtoBR
  // coordinate equal to the perm alone evolves the perm correctly.
  const p2step = (coordTable) => (i, m) => {
    const parity = i % 2;
    const perm = ((i / 2) | 0) % N_SLICE2;
    const c = ((i / 2 / N_SLICE2) | 0);
    return (coordTable[c * 18 + m] * N_SLICE2 + (T.FRtoBR[perm * 18 + m] % N_SLICE2)) * 2 + PARITY_MOVE[parity][m];
  };
  T.p2Corners = buildPruneTable(N_SLICE2 * N_URFtoDLF * N_PARITY, MOVES2, p2step(T.URFtoDLF));
  T.p2Edges = buildPruneTable(N_SLICE2 * N_URtoDF * N_PARITY, MOVES2, p2step(T.URtoDF));
  T.ready = true;
}

// ------------------------------------------------------------------ two-phase
// Kociemba's algorithm, implemented from the coordinates above: phase 1
// searches (by iterative deepening) for the subgroup <U,D,R2,F2,L2,B2>;
// every phase-1 prefix is completed inside the subgroup by phase 2. The
// search keeps the shortest solution found within a fixed node budget.
function twoPhase(cube, maxLen, nodeBudget) {
  initTables();
  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  const fr0 = COORD.FRtoBR.get(cube);
  const slice0 = (fr0 / N_SLICE2) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORD.URFtoDLF.get(cube);
  const urtoul0 = COORD.URtoUL.get(cube);
  const ubtodf0 = COORD.UBtoDF.get(cube);

  const path = new Int8Array(64);
  let best = null, bestLen = maxLen + 1, spent = 0, stop = false;

  const dist1 = (flip, twist, slice) =>
    Math.max(T.p1Flip[N_SLICE * flip + slice], T.p1Twist[N_SLICE * twist + slice]);
  const dist2 = (urtodf, urftodlf, perm, parity) =>
    Math.max(
      T.p2Edges[(N_SLICE2 * urtodf + perm) * 2 + parity],
      T.p2Corners[(N_SLICE2 * urftodlf + perm) * 2 + parity]);

  function phase2(depth, togo, urtodf, urftodlf, perm, parity, last) {
    if (++spent > nodeBudget) { stop = true; return false; }
    if (togo === 0) return dist2(urtodf, urftodlf, perm, parity) === 0;
    if (dist2(urtodf, urftodlf, perm, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1,
        T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m],
        T.FRtoBR[perm * 18 + m] % N_SLICE2, PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    // Track the full FRtoBR coordinate through the phase-1 prefix. Once the
    // cube is inside the subgroup the middle edges sit in the middle slice,
    // so the coordinate is below 24 and equals the slice permutation; the
    // phase-2 moves keep it there.
    let urftodlf = urftodlf0, fr = fr0, parity = parity0;
    let urtoul = urtoul0, ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      fr = T.FRtoBR[fr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const perm = fr;
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, perm, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, perm, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodeBudget) { stop = true; return; }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1,
        T.flip[flip * 18 + m], T.twist[twist * 18 + m],
        (T.FRtoBR[(slice * N_SLICE2) * 18 + m] / N_SLICE2) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: spent };
}

// ------------------------------------------------------------------ rotations
// Whole-cube rotations as facelet permutations P (P[newPos] = oldPos) plus
// the inverse face map used to translate a solution of the rotated cube back
// to the original cube. Derived from 3D facelet coordinates (x+=R, y+=U,
// z+=F); see the scratch computation. Composing rotations composes both.
function composeRot(a, b) {
  // Apply a first, then b.
  const P = new Array(54);
  for (let i = 0; i < 54; i++) P[i] = a.P[b.P[i]];
  const faceInv = new Array(6);
  for (let f = 0; f < 6; f++) faceInv[f] = a.faceInv[b.faceInv[f]];
  return { P, faceInv };
}
const ROT_YAW = {
  P: [2, 5, 8, 1, 4, 7, 0, 3, 6, 18, 19, 20, 21, 22, 23, 24, 25, 26, 36, 37, 38, 39, 40, 41, 42, 43, 44, 33, 30, 27, 34, 31, 28, 35, 32, 29, 45, 46, 47, 48, 49, 50, 51, 52, 53, 9, 10, 11, 12, 13, 14, 15, 16, 17],
  faceInv: [0, 2, 4, 3, 5, 1],
};
const ROT_PITCH = {
  P: [53, 52, 51, 50, 49, 48, 47, 46, 45, 11, 14, 17, 10, 13, 16, 9, 12, 15, 0, 1, 2, 3, 4, 5, 6, 7, 8, 18, 19, 20, 21, 22, 23, 24, 25, 26, 42, 39, 36, 43, 40, 37, 44, 41, 38, 35, 34, 33, 32, 31, 30, 29, 28, 27],
  faceInv: [5, 1, 0, 2, 4, 3],
};
const ROT_ROLL = {
  P: [11, 14, 17, 10, 13, 16, 9, 12, 15, 29, 32, 35, 28, 31, 34, 27, 30, 33, 20, 23, 26, 19, 22, 25, 18, 21, 24, 38, 41, 44, 37, 40, 43, 36, 39, 42, 2, 5, 8, 1, 4, 7, 0, 3, 6, 51, 48, 45, 52, 49, 46, 53, 50, 47],
  faceInv: [1, 3, 2, 4, 0, 5],
};
// faceInv arrays above are indexed by face (U,R,F,D,L,B) holding the face
// index the inverse rotation sends it to; the scratch script printed them
// as face letters: yaw UFLDBR, pitch BRUFLD, roll RDFLUB.
const ROT_ID = { P: Array.from({ length: 54 }, (_, i) => i), faceInv: [0, 1, 2, 3, 4, 5] };

function rotateFacelets(s, P) {
  // Rotate the cube (P[newPos] = oldPos), then rename the colours so the
  // centres are home again: a rotated cube's centres are permuted, and a
  // facelet string is only valid with home centres. The renaming sends the
  // colour now at face f's centre back to f's own letter.
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[i] = s[P[i]];
  const sigma = {};
  for (let f = 0; f < 6; f++) sigma[out[9 * f + 4]] = FACES[f];
  for (let i = 0; i < 54; i++) out[i] = sigma[out[i]];
  return out.join('');
}
function mapMovesBack(moves, faceInv) {
  return moves.map((m) => faceInv[(m / 3) | 0] * 3 + (m % 3));
}

// ------------------------------------------------------------------ driver
// Fixed node budgets (deterministic; no clock is read anywhere). Every view
// gets the same two-phase budget: 5M nodes per view measured as the plateau
// (2M/view scores 661,659 on the practice set; 5M/view scores 684,838;
// 10M/view scores the same 684,838, so 5M is the sweet spot).
const TP_BUDGET = 5000000;   // two-phase nodes per view, per cube

// Six orientations covering all three axes: identity, three yaw turns
// (same U/D axis), pitch (F/B axis), roll (R/L axis). A seventh view was
// measured to add nothing at this budget; twelve views score identically.
const VIEWS = [
  ROT_ID,
  ROT_YAW,
  composeRot(ROT_YAW, ROT_YAW),
  composeRot(composeRot(ROT_YAW, ROT_YAW), ROT_YAW),
  ROT_PITCH,
  ROT_ROLL,
];

function solveCube(facelets) {
  const cube = Cube.fromFacelets(facelets);
  if (cube === null) return [];
  // Two-phase from each orientation, keeping the shortest solution. Every
  // candidate is verified by replay on the original cube before it is
  // accepted, so a mapping mistake can never produce a wrong answer.
  let best = null;
  for (let v = 0; v < VIEWS.length; v++) {
    if (best !== null && best.length <= 16) break; // already near par
    let rcube = cube;
    if (v !== 0) {
      const rot = rotateFacelets(facelets, VIEWS[v].P);
      rcube = Cube.fromFacelets(rot);
      if (rcube === null) continue;
    }
    const r = twoPhase(rcube, 22, TP_BUDGET);
    if (r.moves === null) continue;
    const back = v === 0 ? r.moves : mapMovesBack(r.moves, VIEWS[v].faceInv);
    const check = cube.clone().apply(back);
    if (check.isSolved() && (best === null || back.length < best.length)) best = back;
  }
  // Last resort: a longer two-phase run if nothing verified so far.
  if (best === null) {
    const r = twoPhase(cube, 24, 1000000);
    if (r.moves !== null) {
      const check = cube.clone().apply(r.moves);
      if (check.isSolved()) best = r.moves;
    }
  }
  return best === null ? [] : best;
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
initTables();
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const moves = solveCube(facelets);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map((m) => MOVE_NAMES[m]).join(' ') + '\n');
}
