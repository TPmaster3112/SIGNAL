# SIGNAL Expansion V3 — Collection Preparation

## Overview
The Collection Task Generator (`src/services/uzslCollectionTaskGenerator.ts` and `/collection-tasks`) produces blank planning sheets (`signal.uzsl.collection-task-manifest`) in JSON and CSV formats.

## Generating Blank Collection Tasks
1. Open `/collection-tasks` (or `/expansion` → `Yig‘ish tayyorligi`).
2. Filter by semantic category, priority tier (`P1-Critical` .. `P4-Low`), and batch size.
3. Configure planning targets (defaults: ≥3 participants minimum, 10+ recommended; ≥15 samples minimum, 30 recommended).
4. Export JSON or CSV.

## Consent & Review Gate
Every generated task includes `linguisticReviewSatisfied` and `consentGateSatisfied`. `isCollectionReady` remains `false` unless both prerequisites are explicitly satisfied. No video, landmarks, or participant data are captured by this planner.
