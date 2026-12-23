"""One sampling rule for time-delimited signs in training and inference."""
import numpy as np


def resample_sign(sequence: np.ndarray, timestamps: np.ndarray, length: int) -> np.ndarray:
    # Interpolate float32 coordinates at float64 time positions before the final cast.
    # Including both endpoints is part of the browser clip contract.
    times = np.asarray(timestamps, dtype=np.float64)
    positions = np.linspace(times[0], times[-1], length)
    right = np.searchsorted(times, positions, side="left").clip(0, len(times) - 1)
    left = np.maximum(right - 1, 0)
    denominator = times[right] - times[left]
    weight = np.divide(positions - times[left], denominator,
                       out=np.zeros_like(positions), where=denominator > 0)[:, None]
    return (sequence[left] * (1 - weight) + sequence[right] * weight).astype(np.float32)
