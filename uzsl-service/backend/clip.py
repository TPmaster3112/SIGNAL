"""Single, explicitly delimited clip. No camera images, names, target labels or history."""
import hashlib

import numpy as np

from .config import MAX_LEN
from .preprocess import POINT_LANDMARKS
from .sampling import resample_sign

FORMAT = "signal.uzsl.clip-xy.v1"
# Raw Holistic has 468 face triples, 33 pose quadruples, then two sets of 21 triples.
# Only these selected face and hand X/Y columns are read by the original Preprocess.
X_OFFSETS = tuple(3 * i if i < 468 else 1536 + 3 * (i - 501) for i in POINT_LANDMARKS)
if len(set(X_OFFSETS)) != 118 or any(468 <= i < 501 or i >= 543 for i in POINT_LANDMARKS):
    raise RuntimeError("The checkpoint needs a new clip layout")
LAYOUT_SHA = hashlib.sha256(",".join(map(str, X_OFFSETS)).encode("ascii")).hexdigest()
XY_COLUMNS = np.array([col for x in X_OFFSETS for col in (x, x + 1)])
FRAME = np.dtype([("time", "<u4"), ("values", "<f4", (len(XY_COLUMNS),))])
MIN_FRAMES = 8
MAX_FRAMES = 30  # one three-second timer at up to 10 Hz
MAX_BYTES = FRAME.itemsize * MAX_FRAMES


def decode_clip(payload: bytes | bytearray) -> np.ndarray:
    """Validate compact frames before expanding them into the pinned model input."""
    if not MIN_FRAMES * FRAME.itemsize <= len(payload) <= MAX_BYTES or len(payload) % FRAME.itemsize:
        raise ValueError("Invalid clip length")
    rows = np.frombuffer(payload, dtype=FRAME)
    times = rows["time"].astype(np.float64)
    if times[-1] > 3000 or np.any(np.diff(times) < 100):
        raise ValueError("Invalid capture timing")
    xy = rows["values"]
    if not np.isfinite(xy).all() or np.any(np.abs(xy) > 3.4e38):
        raise ValueError("Invalid clip coordinates")
    visible = np.count_nonzero(np.any(xy[:, XY_COLUMNS >= 1536] != 0, axis=1))
    if visible < MIN_FRAMES or visible * 4 < len(rows) * 3:
        raise ValueError("Insufficient hand visibility")
    window = np.zeros((MAX_LEN, 1662), dtype=np.float32)
    window[:, XY_COLUMNS] = resample_sign(xy, times, MAX_LEN)
    if not np.any(window[:, 51:53]):
        raise ValueError("Missing sampled face reference")
    return window
