# UzSL Backend Data Sources & Licensing Inventory

This document records the verified dataset access and licensing investigation for SIGNAL backend vocabulary expansion.

## Investigated Sources

1. **IST Journal Article 1202 / Zenodo DOI `10.5281/zenodo.22840569`**
   - URL: https://www.ist-journal.uz/index.php/IST/article/view/1202
   - DOI: https://doi.org/10.5281/zenodo.22840569
   - Title: *Comparative Evaluation of CNN-LSTM and Squeezeformer-Transformer Architectures for Real-Time Uzbek Sign Language Recognition* (Ergashev, Rakhmatova, Eshimov, Sept 2026)
   - Findings: Evaluates a proprietary landmark dataset (>500 classes). No public downloadable ML dataset archive with an open ML-training license is exposed.
   - Status: **BLOCKED** (not downloadable, license/ML-training permission unverified).

2. **SIGNLY.UZ / Zenodo DOI `10.5281/zenodo.22814776`**
   - URL: https://reandpub.uz/konferensiya/ru/article/view/598
   - DOI: https://doi.org/10.5281/zenodo.22814776
   - Title: *SIGNLY.UZ: A Gamified Mobile Platform for Uzbek Sign Language Learning and Offline Recognition* (Sept 2026)
   - Findings: Describes a Flutter/Firebase/TFLite app for UzSL & ASL. A companion dataset (>500 classes) is referenced in the paper, but no verified public downloadable dataset or license is available for direct SIGNAL reuse.
   - Status: **BLOCKED** (not downloadable, license/ML-training permission unverified).

3. **Upstream Reference Repository (`akkomron/uzslr-isolated-dynamic`)**
   - URL: https://github.com/akkomron/uzslr-isolated-dynamic
   - Code-level preprocessing verification (`preprocessing/README.md` & `SignDataset`):
     - Uses the exact same 118 landmarks (`LIP` 40 + `LHAND` 21 + `RHAND` 21 + `NOSE` 4 + `REYE` 16 + `LEYE` 16) unpacked from `1662` raw MediaPipe Holistic values into `(543, 3)`, keeping `x, y`, centering/normalizing at landmark `17`, and concatenating position + velocity (`dx`) + acceleration (`dx2`) into `(32, 708)` — matching `uzsl-service/backend/preprocess.py`.
   - Findings: 50 UzSL classes, 10 participants; no visible `LICENSE` file; raw `signerXX/sign_name/landmarks/rep-XX/frame-XX.npy` participant sequences are local paths not exposed in the public repository.
   - Status: **BLOCKED for new class expansion** (already matches the 50-class production baseline; no new classes or open license exposed).

4. **28-Symbol Uzbek Fingerspelling Paper (Jovliyeva Sevinch, March 2026)**
   - URL: https://multijournals.org/index.php/innovative/article/view/3973 (DOI: `10.51699/x67ey438`)
   - Findings: Reports 1,523 static frames (Random Forest, 99.11% single-signer accuracy) and 468 dynamic sequences (LSTM, 65.96% single-signer accuracy, 30 frames × 63 MediaPipe Hands features) from one signer. No public GitHub repository, dataset download, or open license is published.
   - Compatibility & Assessment: Single-signer results do not establish cross-signer generalization. The 63-dimensional, 30-frame MediaPipe Hands input is structurally incompatible with SIGNAL's `32 × 708` (`1662`-raw Holistic) dynamic model. If authorized multi-signer data becomes available, it should be modeled as a separate experimental alphabet classifier, not merged into the 50-class model.
   - Status: **BLOCKED** (not downloadable, license unverified, single-signer, schema incompatible with 32 × 708).

## Summary

- **Legitimate new UzSL classes obtained**: `0`
- **Production trained classes**: `50` (indices `0..49`, unchanged)
- **Experimental model trained**: `No` (blocked on legitimate licensed data and external training worker)
