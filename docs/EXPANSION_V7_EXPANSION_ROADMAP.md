# SIGNAL Expansion V7 — Expansion Roadmap

## Milestones (`buildExpansionRoadmap`)
All counts below use a single consistent counting convention across the `1,410`-entry curated vocabulary (`50` trained + `472` `expansion_candidate` + `860` `dictionary` + `28` `alphabet` reference = `1,382` non-alphabet concepts):

| Target | Trained & Evaluated | Missing to Milestone | Existing Candidates / Dict-Only / Reserved | Planned Batch |
| --- | --- | --- | --- | --- |
| **50** (Baseline) | 50 | 0 | 472 / 860 / 0 | Protected production baseline |
| **100** | 50 | 50 | 472 / 860 / 0 | Batch 1 (`v7-batch-1-plus50`: 50 `expansion_candidate`, 0 `dictionary`) |
| **250** | 50 | 200 | 472 / 860 / 0 | Batch 2 (`v7-batch-2-plus150`: 150 `expansion_candidate`, 0 `dictionary`) |
| **500** | 50 | 450 | 472 / 860 / 0 | Batch 3 (`v7-batch-3-plus250`: 250 `expansion_candidate`, 0 `dictionary`) |
| **1,000** | 50 | 950 | 472 / 860 / 0 | Batch 4 (`v7-batch-4-plus500`: 22 `expansion_candidate` + 478 `dictionary`) |
| **2,000** | 50 | 1,950 | 472 / 860 / **618 reserved** | Long-term capacity (requires 618 additional lexical concepts beyond current 1,382) |

All 950 concepts across Batches 1–4 exist in `COMPLETE_VOCABULARY` with zero overlaps and zero placeholders, and all have `approved: false` until Deaf UzSL review and consented multi-signer data collection are completed. See `docs/EXPANSION_V7_BATCH_IDS.json` for the complete list of 950 verified IDs.
