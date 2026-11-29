# Helix — Rubik's Cube solver

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/competitions/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/0xrifai/makefun-rubiks-cube-solver-20261129/rank.svg)](https://make.fun/competitions/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/0xrifai/makefun-rubiks-cube-solver-20261129/reward.svg)](https://make.fun/competitions/rubiks-cube-solver-01-run-20261129)

An entry for the [make.fun](https://make.fun) competition
[Build the best Rubik's Cube solver, 29 November 2026](https://make.fun/competitions/rubiks-cube-solver-01-run-20261129).

`main.ts` (Node 22, no dependencies, no network) solves all 10 cubes of a set
in one run, writing each answer to `/output/<id>/solution.txt`.

## Approach

A deterministic multi-view two-phase (Kociemba) solver, implemented fresh
in one file. The cube is a cubie model (corner/edge permutation +
orientation); coordinates (corner twist, edge flip, slice, and the
URFtoDLF / URtoDF / FRtoBR / URtoUL / UBtoDF position coordinates) drive
BFS pruning tables generated at runtime — phase-1 distances to the subgroup
&lt;U,D,R2,F2,L2,B2&gt; and phase-2 distances inside it. Phase 1 searches
for the subgroup by iterative deepening; every prefix is completed inside
the subgroup by phase 2, keeping the shortest solution within a fixed node
budget. The whole search runs from six whole-cube orientations (identity,
three yaw turns, pitch, roll — all three axes) and keeps the shortest
solution; every candidate is verified by replay on the original cube before
it is accepted. All budgets are fixed node counts, never the wall clock, so
two runs write byte-identical output.

A bounded IDA* optimal search was prototyped and measured first: with the
pruning tables that fit the time/memory budget the heuristic sits at 7–8
against an optimum of ~15–16, so its tree grows ~11x per bound and needs
billions of nodes — it never shortened a two-phase solution in practice, so
it is not part of this engine.

## Run

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

It reads `/input/<id>/cube.txt` for `i001`–`i010` and writes
`/output/<id>/solution.txt` for each (UTF-8, at most 1,024 bytes).

## Measured results (practice set)

Scored with the kit's own scorer on the 10 practice instances
(5M two-phase nodes per view, per cube):

| instance | par | moves | points |
|----------|-----|-------|--------|
| i001 | 14 | 16 | 812.5 |
| i002 | 15 | 19 | 698.6 |
| i003 | 14 | 20 | 592.0 |
| i004 | 14 | 20 | 592.0 |
| i005 | 16 | 17 | 908.7 |
| i006 | 14 | 20 | 592.0 |
| i007 | 14 | 20 | 592.0 |
| i008 | 15 | 19 | 698.6 |
| i009 | 16 | 20 | 712.0 |
| i010 | 15 | 20 | 650.0 |

Total practice score: **684,838**. The house baseline two-phase 1.0.0
scores 564,967 on the same set. Runtime ~14 s for the whole set on this
machine (limit 60 s); two runs produce byte-identical outputs
(verified by sha256sum).

## License

MIT — see [LICENSE](LICENSE).
