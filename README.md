# Rubik's Cube Solver — make.fun bounty

[![make.fun bounty](https://img.shields.io/badge/make.fun-bounty-7c3aed)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

A Rubik's Cube solver written for the [make.fun bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
`rubiks-cube-solver-01-run-20261129`: given 10 scrambled 3×3×3 cubes, find the
shortest possible solutions in the half-turn metric, in one run, in under 60 seconds.

## Method

Herbert Kociemba's two-phase algorithm, implemented from scratch (no copied
solver code, no dependencies, no lookup tables shipped):

- **Phase 1** drives the cube into the subgroup `<U, D, R2, F2, L2, B2>` — all
  corners and edges oriented, slice edges in the slice.
- **Phase 2** finishes inside that subgroup.
- Coordinates are twist (3⁷), flip (2¹¹), the slice-edge combination with the
  permutation of the four slice edges, the permutation of corners URF..DLF
  and of edges UR..DF. Every move table and pruning table is generated at
  run time from the cubie model by breadth-first search.
- The search is iterative-deepening depth-first with pruning-table lower
  bounds. After the first solution (≤ 22 moves) it keeps searching for a
  shorter one until the node budget runs out.
- Each cube is searched from **six viewpoints** — the cube, its inverse, and
  whole-cube rotations that put R or F on top, each also inverted — with a
  fixed 1,000,000-node budget per viewpoint, and the shortest solution wins.
  Different viewpoints give the search different phase-1 subgroups, which is
  where the shorter solutions come from.

## Determinism

The budget is counted in search nodes only: no clock, no randomness, fixed
move order. Two runs on the same set produce byte-identical output.

## Usage

```sh
node main.ts            # reads /input/<id>/cube.txt, writes /output/<id>/solution.txt
```

Local run on the kit's practice set:

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Practice-set score

Official scorer on the kit's practice set: **698,800** (baseline two-phase
1.0.0: 564,967), solution lengths 16, 20, 18, 20, 18, 20, 20, 19, 20, 17,
about 13 s on one CPU.

## License

MIT — see [LICENSE](LICENSE).
