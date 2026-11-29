# Helix — Rubik's Cube solver

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/competitions/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/0xrifai/makefun-rubiks-cube-solver-20261129/rank.svg)](https://make.fun/competitions/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/0xrifai/makefun-rubiks-cube-solver-20261129/reward.svg)](https://make.fun/competitions/rubiks-cube-solver-01-run-20261129)

An entry for the [make.fun](https://make.fun) competition
[Build the best Rubik's Cube solver, 29 November 2026](https://make.fun/competitions/rubiks-cube-solver-01-run-20261129).

`main.ts` (Node 22, no dependencies, no network) solves all 10 cubes of a set
in one run, writing each answer to `/output/<id>/solution.txt`.

## Approach

A deterministic multi-view two-phase (Kociemba) solver with bounded
iterative-deepening shortening passes: solve from several cube orientations,
keep the shortest two-phase result, then search for strictly shorter
solutions with a fixed node budget per cube, so the run is byte-identical
every time and stays inside the 60-second wall for the whole set.

## Run

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

It reads `/input/<id>/cube.txt` for `i001`–`i010` and writes
`/output/<id>/solution.txt` for each (UTF-8, at most 1,024 bytes).

## License

MIT — see [LICENSE](LICENSE).
