# Reproducible UzSL training and evaluation

Training is an explicit offline action. No training was run as part of product implementation. The repository has no 50-class source recordings or participant-held-out validation set, so no new accuracy claim is available.

## Environment

Use Python 3.11 and the service CPU dependencies in `../requirements.txt`. From `uzsl-service/`:

```sh
python -m venv .venv-train
. .venv-train/bin/activate
python -m pip install -r requirements.txt
```

Windows PowerShell activation: `.venv-train\Scripts\Activate.ps1`.

## Prepare data

1. Collect sequences at `/uzsl-data` after informed consent. The recorder offers the 50 stable production IDs and accepts additional labels only from an uploaded, reviewed class manifest. Each utterance contains raw 1,662-value landmarks, increasing relative timestamps, a pseudonymous participant/session ID, and manually annotated `sign`, `transition`, or `non-sign` segments. Quality validation rejects sign segments shorter than 8 frames or with hands detected in fewer than 75% of frames. Only reviewed `sign` segments become isolated classifier examples; transitions and non-sign movement remain segmentation annotations.
2. Review language identity, each class gloss, and gesture description with a qualified UzSL signer/linguist. Create a class manifest with a stable ID, gloss, and reviewer identity per label. New classes also need `reviewStatus: "approved"` and a reviewed `description`; do not add a class based only on a spoken-language dictionary. Expanded manifests keep the existing 50 IDs first and in their production order, then append approved classes. The collector can export the uploaded manifest alongside the landmark JSON.
3. Combine approved exports as JSON without copying video. Every manifest class must have real labeled sign segments and a training example after participant splitting; the trainer stops if any class is missing.
4. Validate before training:

```sh
python -m training.validate_dataset /path/to/landmarks.json /path/to/classes.json
```

Validation checks consent marker, UzSL schema, 1,662 finite values per frame, strictly increasing time, reviewed label membership, segment ranges, and at least three distinct participants.

Use [`vocabulary_expansion_plan.json`](vocabulary_expansion_plan.json) as a planning list, not as a training manifest. It preserves the current 50 checkpoint IDs in output order and proposes 28 concepts for expert review. All candidate rows have zero samples and are explicitly ineligible. The trainer must receive a separate class manifest containing only reviewed classes with real labeled segments. Collect the legacy classes as well as new classes for a from-scratch expanded model; the source 50-class recordings and checkpoint weights are not available locally, so no incremental fine-tuning from the current model is prepared.

### Compact collection plan

1. Ask Deaf UzSL signers/linguists to select, reject, or rename the 28 proposed concepts and document regional variants before recording.
2. Obtain consent and explicit research/training/reuse rights. Use pseudonymous participant IDs and the existing `/uzsl-data` recorder; capture only landmarks and manually label each `sign`, `transition`, and `non-sign` segment.
3. The pipeline's hard minimum is three participants. For useful per-class validation, target at least 10 signers and collect each approved class from every signer, with several repetitions per signer in separate sessions. This also gives train/validation/test signers for each class; the current model's 50 classes must also be recollected unless the upstream recordings become available under suitable terms.
4. Export and review the landmark JSON, create a reviewed training manifest, validate class coverage and participant splits, then train into a new timestamped experiment directory. Keep the current 50-class serving model untouched as fallback.

## Train an experiment

```sh
python -m training.train /path/to/landmarks.json /path/to/classes.json ./model-experiments \
  --seed 1729 --epochs 80 --batch-size 8 --learning-rate 0.0005
```

The trainer groups splits by participant (70/15/15), resamples each manually segmented sign to 32 equal-time positions, calls existing backend preprocessing, seeds Python/NumPy/PyTorch, and stops after validation accuracy has not improved for the configured patience. It saves a timestamped bundle with strict-load compatibility check, class manifest, participant split, seed/config, SHA-256, training history, test accuracy, macro-F1, per-class precision/recall/F1, and confusion matrix. Bundles with more than 50 classes are tagged `modelVersion: "expanded"`; smaller experiments cannot be selected by the serving backend. It uses CPU and must be started deliberately. Do not run it on Render.

The bundle is experimental. To test one without changing the production fallback, set `SIGNAL_MODEL_DIR` to its bundle directory for a local backend process. Startup validates the manifest, appended class review fields, exact production 50-class prefix, feature dimensions, checkpoint SHA-256, and strict model state loading; incompatible bundles fail startup. Unset `SIGNAL_MODEL_DIR` to return to the verified baseline. The trainer does not modify runtime configuration or the baseline checkpoint. Do not select an expanded candidate in production before data-rights, quality, and participant-held-out model comparison reviews.

## Compare legacy and expanded checkpoints

Once both authorized checkpoints and a reviewed expanded dataset exist, evaluate both against the same signer-held-out partition:

```sh
python -m training.compare_models /path/to/landmarks.json /path/to/expanded-classes.json \
  /path/to/legacy-best_model.pth /path/to/expanded-run/best_model.pth ./comparison.json --seed 1729
```

The comparison reports accuracy, macro-F1, per-class precision/recall/F1, and confusion matrices for both models on the shared legacy classes, plus the expanded model on all classes. Splits are grouped by participant and seeded. It reuses the existing preprocessing unchanged and strictly checks both model output dimensions. A candidate checkpoint remains experimental; the current 50-class serving configuration and authorized checkpoint remain the fallback until the same evidence, rights, and runtime compatibility review are approved.

## Compare sequence sampling on held-out participants

With a compatible checkpoint and sufficiently sized, independently reviewed data:

```sh
python -m training.evaluate_lengths /path/to/landmarks.json /path/to/classes.json \
  /path/to/checkpoint.pth ./length-comparison.json --seed 1729
```

This reports participant-held-out test accuracy and per-class metrics for 32-frame, 16-frame, and duration-adaptive (16–48 frame) resampling. It is an experiment, not evidence until run on real validation/test recordings. Runtime preprocessing, input length, and checkpoint remain unchanged.

## Versioning

Keep each run in its own `uzsl-<UTC timestamp>` directory. Never overwrite a released checkpoint. Archive the dataset manifest/version, reviewer identities, consent procedure version, source checksums, class order, code revision, environment, metrics, and checkpoint hash with a release. Public redistribution is separate from private research use and needs rights for model and participant data.
