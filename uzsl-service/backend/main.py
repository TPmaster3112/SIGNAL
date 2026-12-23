"""Local or hosted inference API for Uzbek Sign Language. No frame storage."""

import asyncio
import hashlib
import io
import json
import os
import re
import tempfile
import time
import urllib.request
from collections import deque
from contextlib import asynccontextmanager
from pathlib import Path

import numpy as np
import torch
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse
from starlette.requests import ClientDisconnect
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool

from backend import clip
from backend.config import (
    BUFFER_SIZE, CHANNELS, DEFAULT_SIGNS, HAND_DISAPPEAR_TOLERANCE,
    MAX_LEN, MODEL_DIM, NUM_CLASSES,
)
from backend.model import SignLanguageModel
from backend.preprocess import Preprocess
from backend.release import verify_release

ROOT = Path(__file__).resolve().parents[1]
WEIGHTS = ROOT / 'model' / 'best_model.pth'
BASELINE_SHA256 = "af1880b34f2fd06d31159c4aa3ed753031961f06a5523da7972c7576c8e49065"
MAX_CHECKPOINT_BYTES = 64 * 1024 * 1024
MAX_MESSAGE_BYTES = 64 * 1024
MAX_CONNECTIONS = max(1, int(os.getenv("SIGNAL_MAX_CONNECTIONS", "4")))
MAX_PARALLEL_INFERENCES = max(1, int(os.getenv("SIGNAL_MAX_PARALLEL_INFERENCES", "1")))
device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
model = None
preprocess = None
active_signs = DEFAULT_SIGNS
active_model_version = "baseline-50"
active_clip_key = None
active_connections = 0
inference_semaphore = None


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def ensure_model() -> Path:
    if WEIGHTS.is_file():
        if _sha256(WEIGHTS) != BASELINE_SHA256:
            raise RuntimeError("Baseline model SHA-256 verification failed")
        return WEIGHTS

    url = os.getenv("MODEL_DOWNLOAD_URL")
    if not url:
        raise RuntimeError("Model missing: set MODEL_DOWNLOAD_URL")

    headers = {}
    token = os.getenv("MODEL_DOWNLOAD_TOKEN")
    if token:
        headers["Authorization"] = f"Bearer {token}"

    request = urllib.request.Request(url, headers=headers)
    WEIGHTS.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary_name = tempfile.mkstemp(prefix=".best_model-", suffix=".download", dir=WEIGHTS.parent)
    temporary = Path(temporary_name)
    try:
        size = 0
        with os.fdopen(fd, "wb") as target, urllib.request.urlopen(request, timeout=180) as response:
            while chunk := response.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_CHECKPOINT_BYTES:
                    raise RuntimeError("Model download exceeds the 64 MiB safety limit")
                target.write(chunk)
        if _sha256(temporary) != BASELINE_SHA256:
            raise RuntimeError("Model SHA-256 verification failed")
        # Never replace a checkpoint that appeared while the download was in flight.
        try:
            os.link(temporary, WEIGHTS)
        except FileExistsError:
            if _sha256(WEIGHTS) != BASELINE_SHA256:
                raise RuntimeError("A different checkpoint appeared during download")
        return WEIGHTS
    finally:
        temporary.unlink(missing_ok=True)


def _load_model_bundle():
    bundle_value = os.getenv("SIGNAL_MODEL_DIR")
    if not bundle_value:
        path = ensure_model()
        return path, DEFAULT_SIGNS, "baseline-50"

    pin = os.getenv("SIGNAL_APPROVED_RELEASE_SHA256", "").strip()
    weights, labels = verify_release(
        Path(bundle_value).expanduser().resolve(), pin, BASELINE_SHA256, MAX_CHECKPOINT_BYTES,
    )
    # Deserialize the same verified bytes even if a file is replaced on disk.
    return io.BytesIO(weights), labels, "expanded"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global model, preprocess, active_signs, active_model_version, inference_semaphore, active_clip_key
    checkpoint, active_signs, active_model_version = _load_model_bundle()
    torch.set_num_threads(max(1, min(4, os.cpu_count() or 1)))
    model = SignLanguageModel(MAX_LEN, CHANNELS, len(active_signs), MODEL_DIM)
    model.load_state_dict(torch.load(checkpoint, map_location=device, weights_only=True), strict=True)
    # Bind the isolated clip handshake to the loaded weights, labels and coordinate order.
    weight_sha = hashlib.sha256(checkpoint.getbuffer()).hexdigest() if isinstance(checkpoint, io.BytesIO) else BASELINE_SHA256
    active_clip_key = hashlib.sha256(json.dumps(
        [clip.FORMAT, clip.LAYOUT_SHA, active_signs, weight_sha], separators=(",", ":")
    ).encode("ascii")).hexdigest()
    del checkpoint
    model.to(device).eval()
    preprocess = Preprocess(MAX_LEN).to(device)
    inference_semaphore = asyncio.Semaphore(MAX_PARALLEL_INFERENCES)
    try:
        yield
    finally:
        model = None
        preprocess = None
        inference_semaphore = None
        active_clip_key = None


DEFAULT_ORIGINS = (
    "https://tpmaster3112.github.io,http://localhost:5173,http://127.0.0.1:5173,"
    "http://localhost:4173,http://127.0.0.1:4173"
)
ALLOWED_ORIGINS = [x.strip() for x in os.getenv("SIGNAL_CORS_ORIGINS", DEFAULT_ORIGINS).split(",") if x.strip()]


app = FastAPI(title='SIGNAL UzSL inference', version='1.0.0', lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=['GET', 'POST'],
    allow_headers=['*'],
)


def model_info():
    # Only public output IDs. No release evidence, private file paths or participant codes.
    return {
        'language': 'uzsl',
        'classes': len(active_signs),
        'classIds': list(active_signs),
        'modelVersion': active_model_version,
        'sequenceFrames': BUFFER_SIZE,
    }


@app.get('/api/health')
async def health():
    revision = os.getenv("RENDER_GIT_COMMIT", "")
    return {
        **model_info(),
        **({"sourceRevision": revision} if re.fullmatch(r"[a-f0-9]{40}", revision) else {}),
        'ready': model is not None and preprocess is not None,
        'compute': str(device),
        'cameraFramesLeaveBrowser': False,
        'receivesLandmarks': True,
    }


@app.get('/api/ready')
async def ready():
    is_ready = model is not None and preprocess is not None
    payload = {
        'ready': is_ready,
        'classes': len(active_signs),
        'modelVersion': active_model_version,
    }
    if not is_ready:
        payload['error'] = 'Model is not loaded'
        return JSONResponse(status_code=503, content=payload)
    return payload


def _logits(frames) -> torch.Tensor:
    if model is None or preprocess is None:
        raise RuntimeError('Model is not initialized')
    arr = np.asarray(frames, dtype=np.float32)
    if arr.shape != (BUFFER_SIZE, 1662):
        raise ValueError(f'Expected sequence shape ({BUFFER_SIZE}, 1662), got {arr.shape}')
    if not np.isfinite(arr).all():
        raise ValueError('Landmark sequence contains non-finite values')
    values = torch.from_numpy(arr).to(device)
    features = preprocess(values).unsqueeze(0)
    mask = torch.ones(1, MAX_LEN, dtype=torch.bool, device=device)
    with torch.inference_mode():
        scores = model(features, mask)
        if scores.shape != (1, len(active_signs)) or not torch.isfinite(scores).all():
            raise RuntimeError("Invalid inference scores")
        return scores


def classify(frames: list[list[float]]) -> tuple[str, float]:
    with torch.inference_mode():
        probabilities = torch.softmax(_logits(frames), dim=-1)
        confidence, index = probabilities.max(dim=-1)
    idx = index.item()
    if idx < 0 or idx >= len(active_signs):
        raise RuntimeError(f'Predicted class index {idx} out of range')
    conf = float(confidence.item())
    if not np.isfinite(conf):
        raise RuntimeError('Non-finite confidence produced by model')
    return active_signs[idx], round(conf, 4)


def _clip_response(payload, status=200):
    return JSONResponse(payload, status_code=status, headers={"Cache-Control": "no-store"})


def _clip_ready():
    return model is not None and preprocess is not None and active_clip_key and inference_semaphore is not None


@app.get("/api/clip")
async def clip_info():
    if not _clip_ready():
        return _clip_response({"error": "unavailable"}, 503)
    return _clip_response({**model_info(), "format": clip.FORMAT, "layoutSha256": clip.LAYOUT_SHA,
                           "modelKey": active_clip_key})


async def _read_clip(request: Request) -> bytearray:
    data = bytearray()
    async for part in request.stream():
        if len(data) + len(part) > clip.MAX_BYTES:
            raise OverflowError
        data.extend(part)
    return data


def _rank_clip(window: np.ndarray) -> list[int]:
    # Match clipSuggestions' stable tie break on the original class order.
    scores = _logits(window)[0].cpu().numpy()
    return np.argsort(-scores, kind="stable")[:3].tolist()


@app.post("/api/clip")
async def infer_clip(request: Request):
    """One user-confirmed clip. Never attach it to a WebSocket stream or training data."""
    global active_connections
    if request.headers.get("origin") not in (None, *ALLOWED_ORIGINS):
        return _clip_response({"error": "origin"}, 403)
    if not _clip_ready():
        return _clip_response({"error": "unavailable"}, 503)
    if request.headers.get("x-signal-model") != active_clip_key:
        return _clip_response({"error": "model_changed"}, 409)
    if request.headers.get("content-type") != "application/octet-stream" or "content-encoding" in request.headers:
        return _clip_response({"error": "format"}, 415)
    size = request.headers.get("content-length")
    if size is not None and (not re.fullmatch(r"[0-9]{1,8}", size) or int(size) > clip.MAX_BYTES):
        return _clip_response({"error": "size"}, 413)
    if active_connections >= MAX_CONNECTIONS:
        return _clip_response({"error": "busy"}, 429)
    active_connections += 1
    try:
        try:
            payload = await asyncio.wait_for(_read_clip(request), timeout=10)
            if size is not None and len(payload) != int(size):
                raise ValueError("Incomplete body")
            window = clip.decode_clip(payload)
        except ClientDisconnect:
            return _clip_response({"error": "incomplete"}, 400)
        except OverflowError:
            return _clip_response({"error": "size"}, 413)
        except asyncio.TimeoutError:
            return _clip_response({"error": "timeout"}, 408)
        except ValueError:
            return _clip_response({"error": "invalid_clip"}, 422)
        async with inference_semaphore:
            try:
                indices = await run_in_threadpool(_rank_clip, window)
            except Exception:
                return _clip_response({"error": "inference_failed"}, 503)
        return _clip_response({"modelKey": active_clip_key, "indices": indices})
    finally:
        active_connections -= 1


@app.websocket('/ws/infer')
async def websocket_infer(socket: WebSocket):
    global active_connections
    # HTTP CORS middleware does not inspect WebSocket upgrades. Non-browser
    # clients may omit Origin, so this check is not an authentication system.
    origin = socket.headers.get("origin")
    if origin is not None and origin not in ALLOWED_ORIGINS:
        await socket.close(code=1008, reason="Origin not allowed")
        return
    if active_connections >= MAX_CONNECTIONS:
        await socket.close(code=1013, reason="Server is at connection capacity")
        return
    active_connections += 1
    try:
        await socket.accept()
        await _stream_inference(socket)
    finally:
        active_connections -= 1


async def _stream_inference(socket: WebSocket):
    frames = deque(maxlen=BUFFER_SIZE)
    announce_model = True
    absent_frames = 0
    hands_visible = False
    sequence_generation = 0
    frame_number = 0
    inference_requested = asyncio.Event()
    send_lock = asyncio.Lock()

    async def send_json(message):
        # The receive loop and the inference worker share one WebSocket writer.
        async with send_lock:
            await socket.send_json(message)

    async def send_prediction_if_current(message, generation, snapshot_frame_number):
        # Recheck after acquiring the shared writer lock so a reset that races
        # with a pending send cannot publish a prediction from the old buffer.
        async with send_lock:
            if (
                generation != sequence_generation
                or not hands_visible
                or frame_number - snapshot_frame_number >= BUFFER_SIZE
            ):
                return
            await socket.send_json(message)

    async def inference_worker():
        last_inference_start = 0.0
        while True:
            await inference_requested.wait()
            inference_requested.clear()

            # Keep inference starts bounded even if frames arrive faster than
            # the prior inference can finish. Event.set() coalesces new frames.
            delay = 0.5 - (time.monotonic() - last_inference_start)
            if delay > 0:
                await asyncio.sleep(delay)

            # Waiting for a connection's cadence must never starve another signer.
            semaphore = inference_semaphore or asyncio.Semaphore(1)
            async with semaphore:
                inference_requested.clear()
                if not hands_visible or len(frames) < BUFFER_SIZE:
                    continue

                # Snapshot only after acquiring the shared limiter, so queued
                # connections infer on their newest available window.
                generation = sequence_generation
                snapshot_frame_number = frame_number
                snapshot = list(frames)
                last_inference_start = time.monotonic()
                try:
                    prediction, confidence = await run_in_threadpool(classify, snapshot)
                except asyncio.CancelledError:
                    raise
                except Exception:
                    try:
                        await send_json({'error': 'Model ishorani hisoblay olmadi.'})
                        await socket.close(code=1011, reason='Inference failed')
                    except (RuntimeError, WebSocketDisconnect):
                        pass
                    return

            # Discard results from a sequence invalidated by a hand-loss reset.
            if (
                generation != sequence_generation
                or not hands_visible
                or frame_number - snapshot_frame_number >= BUFFER_SIZE
            ):
                continue
            await send_prediction_if_current({
                'handsVisible': hands_visible,
                'bufferSize': len(frames),
                'bufferFull': True,
                'prediction': prediction,
                'confidence': confidence,
            }, generation, snapshot_frame_number)

    worker = asyncio.create_task(inference_worker())
    try:
        while True:
            raw_message = await socket.receive_text()
            if len(raw_message.encode("utf-8")) > MAX_MESSAGE_BYTES:
                await socket.close(code=1009, reason="Landmark message exceeds 64 KiB")
                return
            try:
                payload = json.loads(raw_message)
            except (ValueError, RecursionError):
                await send_json({'error': 'Yaroqsiz JSON.'})
                continue
            if not isinstance(payload, dict):
                await send_json({'error': 'Kadr xabari JSON obyekt bo‘lishi kerak.'})
                continue
            vector = payload.get('landmarks')
            both_hands = payload.get('hasBothHands')
            if type(both_hands) is not bool:
                await send_json({'error': 'hasBothHands qiymati mantiqiy bo‘lishi kerak.'})
                continue
            if not isinstance(vector, list) or len(vector) != 1662:
                await send_json({'error': '1662 ta MediaPipe Holistic qiymati kutilgan edi.'})
                continue
            if not all(type(value) in (int, float) and -3.4e38 <= value <= 3.4e38 for value in vector):
                await send_json({'error': 'Landmark qiymatlari son bo‘lishi kerak.'})
                continue
            clean = np.asarray(vector, dtype=np.float32)
            if clean.shape != (1662,) or not np.isfinite(clean).all():
                await send_json({'error': 'Landmark qiymatlarida yaroqsiz son bor.'})
                continue

            if both_hands:
                absent_frames = 0
                hands_visible = True
                frame_number += 1
                frames.append(clean.tolist())
                if len(frames) == BUFFER_SIZE:
                    inference_requested.set()
            elif hands_visible:
                absent_frames += 1
                if absent_frames > HAND_DISAPPEAR_TOLERANCE:
                    hands_visible = False
                    frames.clear()
                    sequence_generation += 1

            acknowledgement = {
                'handsVisible': hands_visible,
                'bufferSize': len(frames),
                'bufferFull': len(frames) == BUFFER_SIZE,
                'prediction': None,
                'confidence': None,
            }
            # Preserve one ACK per frame even for older clients. Bind the vocabulary
            # to this socket rather than inferring it from a separate HTTP worker.
            if announce_model:
                acknowledgement['modelInfo'] = model_info()
                announce_model = False
            await send_json(acknowledgement)
    except WebSocketDisconnect:
        return
    except KeyError:
        # A binary packet has no text field. No payload content in errors or logs.
        await socket.close(code=1003, reason='Text frames required')
    finally:
        worker.cancel()
        try:
            await worker
        except asyncio.CancelledError:
            pass
