# SIGNAL Expansion V6 — Scaling Analysis

## Scaling Simulator (`simulateArchitectureScaling`)
Evaluates theoretical resource footprints across `50`, `100`, `250`, `500`, `1,000`, and `2,000` classes under `4gb-ram-cpu-planning` (350 MB runtime ceiling) and `standard-offline-worker` profiles.

### Documented Formula Assumptions (`isTheoreticalEstimate: true`)
- `estimatedRamMb = baseEncoderRamMb + (N * perClassHeadKb + N * perClassPrototypeKb) / 1024`
- `estimatedStorageMb = baseStorageMb + ((N * perClassHeadKb + N * perClassPrototypeKb) / 1024) * 1.5`
- No large tensors are allocated and no accuracy percentages are fabricated.
