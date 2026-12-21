"""Local or hosted inference API for Uzbek Sign Language. No frame storage."""

import asyncio
import hashlib
import json
import os
import tempfile
import time
import urllib.request
from collections import deque
from contextlib import asynccontextmanager
from pathlib import Path

import numpy as np
import torch
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool

from backend.config import (
    BUFFER_SIZE, CHANNELS, DEFAULT_SIGNS, HAND_DISAPPEAR_TOLERANCE,
    MAX_LEN, MODEL_DIM, NUM_CLASSES,
)
from backend.model import SignLanguageModel
from backend.preprocess import Preprocess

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

    bundle = Path(bundle_value).expanduser().resolve()
    checkpoint = bundle / "best_model.pth"
    classes_path = bundle / "classes.json"
    config_path = bundle / "config.json"
    if not all(path.is_file() for path in (checkpoint, classes_path, config_path)):
        raise RuntimeError("SIGNAL_MODEL_DIR must contain best_model.pth, classes.json, and config.json")
    try:
        manifest = json.loads(classes_path.read_text(encoding="utf-8"))
        config = json.loads(config_path.read_text(encoding="utf-8"))
        labels = [item["id"] for item in manifest["classes"]]
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise RuntimeError(f"Expanded model bundle metadata is invalid: {exc}") from exc
    if (manifest.get("schema") != "signal.uzsl.class-manifest"
            or manifest.get("schemaVersion") != 1 or manifest.get("language") != "uzsl"
            or not manifest.get("reviewedBy")):
        raise RuntimeError("Expanded model class manifest is not reviewed UzSL schema v1")
    for item in manifest.get("classes", []):
        if not isinstance(item, dict) or not item.get("reviewedBy"):
            raise RuntimeError("Every expanded model class must identify its reviewer")
        if (item.get("id") not in DEFAULT_SIGNS
                and (item.get("reviewStatus") != "approved" or not item.get("description"))):
            raise RuntimeError("Every new model class must be approved and include its reviewed description")
    if len(labels) <= NUM_CLASSES or len(labels) != len(set(labels)) or labels[:NUM_CLASSES] != DEFAULT_SIGNS:
        raise RuntimeError("Expanded model must preserve all 50 production class IDs in their original order")
    if config.get("modelVersion") != "expanded" or config.get("labels") != labels:
        raise RuntimeError("Expanded model version or class order does not match classes.json")
    expected_shape = {
        "sequenceFrames": MAX_LEN, "rawVectorSize": 1662,
        "preprocessedChannels": CHANNELS, "modelDim": MODEL_DIM,
    }
    if any(config.get(key) != value for key, value in expected_shape.items()):
        raise RuntimeError("Expanded model feature/model configuration is incompatible")
    if _sha256(checkpoint) != str(config.get("checkpointSHA256", "")).lower():
        raise RuntimeError("Expanded model checkpoint SHA-256 does not match config.json")
    return checkpoint, labels, str(config.get("modelVersion"))


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global model, preprocess, active_signs, active_model_version, inference_semaphore
    checkpoint, active_signs, active_model_version = _load_model_bundle()
    torch.set_num_threads(max(1, min(4, os.cpu_count() or 1)))
    model = SignLanguageModel(MAX_LEN, CHANNELS, len(active_signs), MODEL_DIM)
    model.load_state_dict(torch.load(checkpoint, map_location=device, weights_only=True), strict=True)
    model.to(device).eval()
    preprocess = Preprocess(MAX_LEN).to(device)
    inference_semaphore = asyncio.Semaphore(MAX_PARALLEL_INFERENCES)
    yield
    model = None
    preprocess = None
    inference_semaphore = None


DEFAULT_ORIGINS = (
    "https://tpmaster3112.github.io,http://localhost:5173,http://127.0.0.1:5173,"
    "http://localhost:4173,http://127.0.0.1:4173"
)
ALLOWED_ORIGINS = [x.strip() for x in os.getenv("SIGNAL_CORS_ORIGINS", DEFAULT_ORIGINS).split(",") if x.strip()]


app = FastAPI(title='SIGNAL UzSL inference', version='1.0.0', lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=['GET'],
    allow_headers=['*'],
)


@app.get('/api/health')
async def health():
    return {
        'ready': model is not None and preprocess is not None,
        'language': 'uzsl',
        'classes': len(active_signs),
        'modelVersion': active_model_version,
        'sequenceFrames': BUFFER_SIZE,
        'compute': str(device),
        'cameraFramesLeaveBrowser': False,
        'receivesLandmarks': True,
    }


@app.get('/api/ready')
async def ready():
    from fastapi.responses import JSONResponse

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


def classify(frames: list[list[float]]) -> tuple[str, float]:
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
        probabilities = torch.softmax(model(features, mask), dim=-1)
        confidence, index = probabilities.max(dim=-1)
    idx = index.item()
    if idx < 0 or idx >= len(active_signs):
        raise RuntimeError(f'Predicted class index {idx} out of range')
    conf = float(confidence.item())
    if not np.isfinite(conf):
        raise RuntimeError('Non-finite confidence produced by model')
    return active_signs[idx], round(conf, 4)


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

            await send_json({
                'handsVisible': hands_visible,
                'bufferSize': len(frames),
                'bufferFull': len(frames) == BUFFER_SIZE,
                'prediction': None,
                'confidence': None,
            })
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
