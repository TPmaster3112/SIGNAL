# SIGNAL Expansion V4 — Model Registry

## Lifecycle
`experimental` → `trained` → `evaluated` → `approved` → `archived`

## Baseline Protection
- `uzsl-baseline-50` (`baseline-50-v1`) is registered in `src/data/uzslModelRegistry.json` with `isImmutableBaseline: true` and `checkpointSha256: af1880b34f2fd06d31159c4aa3ed753031961f06a5523da7972c7576c8e49065`.
- Immutable baseline lifecycle cannot be modified or archived.
- Non-baseline models cannot become `evaluated` or `approved` without a valid `held_out_test` or `cross_participant` evaluation report.
