"""Offline checks for observations that the baseline-compatible classifier cannot distinguish."""
import hashlib

import numpy as np

from .dataset_integrity import INPUT_HASH_FIELDS, sample_id_for


def _digest(array):
    # Float32 is also the model input type. Canonicalize byte order, strides and signed zero.
    values = np.array(array, dtype="<f4", copy=True, order="C")
    values[values == 0] = 0
    return hashlib.sha256(values).hexdigest()


def sign_input_hashes(rows, *, dataset_id=None, history=None):
    """Check the whole cohort, including controls, before partitioning by participant.

    The first digest ignores timestamps, unused columns and labels. The second detects
    identical normalized tensors even with different coordinates or sampling. Only the
    private integrity record receives the digest maps. No fitted model is needed.
    """
    import torch
    from backend.clip import XY_COLUMNS
    from backend.config import CHANNELS, MAX_LEN
    from backend.preprocess import Preprocess
    from backend.sampling import resample_sign

    preprocess = Preprocess(MAX_LEN).cpu().eval()
    seen = {field: set() for field in INPUT_HASH_FIELDS}
    result = {field: {} for field in INPUT_HASH_FIELDS}
    with torch.inference_mode():
        for row in rows:
            for index, segment in enumerate(row["segments"]):
                if segment["kind"] != "sign":
                    continue
                frames = row["frames"][segment["startFrame"]:segment["endFrame"]]
                vectors = np.asarray([frame["landmarks"] for frame in frames], dtype=np.float32)
                times = np.asarray([frame["timestampMs"] for frame in frames], dtype=np.float64)
                window = resample_sign(vectors, times, MAX_LEN)
                features = preprocess(torch.from_numpy(window)).numpy()
                if (features.shape != (MAX_LEN, CHANNELS) or not np.isfinite(features).all()
                        or not np.any(features)):
                    raise ValueError("Non-finite or empty model input after preprocessing")
                digests = (_digest(vectors[:, XY_COLUMNS]), _digest(features))
                sample_id = (sample_id_for(dataset_id, row["id"], index, segment["gloss"])
                             if dataset_id is not None else None)
                for field, digest in zip(INPUT_HASH_FIELDS, digests, strict=True):
                    if digest in seen[field]:
                        raise ValueError("Duplicate sign input after XY selection or preprocessing")
                    seen[field].add(digest)
                    if history is not None:
                        history.check_input(field, digest, row["participantId"])
                    if sample_id is not None:
                        result[field][sample_id] = digest
    return result
