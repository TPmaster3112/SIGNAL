"""Local-only inference API for the 50-class Uzbek Sign Language model."""

import asyncio
import json
import hashlib
import urllib.request
import os
import time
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
device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
model = None
preprocess = None


def ensure_model():
    if WEIGHTS.is_file():
        return

    url = os.getenv("MODEL_DOWNLOAD_URL")
    if not url:
        raise RuntimeError("Model missing: set MODEL_DOWNLOAD_URL")

    headers = {}
    token = os.getenv("MODEL_DOWNLOAD_TOKEN")
    if token:
        headers["Authorization"] = f"Bearer {token}"

    request = urllib.request.Request(url, headers=headers)
    WEIGHTS.parent.mkdir(parents=True, exist_ok=True)
    temporary = WEIGHTS.with_suffix(".download")

    with urllib.request.urlopen(request, timeout=180) as response:
        temporary.write_bytes(response.read())

    digest = hashlib.sha256(temporary.read_bytes()).hexdigest().upper()
    expected = "AF1880B34F2FD06D31159C4AA3ED753031961F06A5523DA7972C7576C8E49065"

    if digest != expected:
        temporary.unlink(missing_ok=True)
        raise RuntimeError("Model SHA-256 verification failed")

    temporary.replace(WEIGHTS)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global model, preprocess
    ensure_model()
    if not WEIGHTS.is_file():
        raise RuntimeError(f'UzSL checkpoint not found: {WEIGHTS}')
    torch.set_num_threads(max(1, min(4, os.cpu_count() or 1)))
    model = SignLanguageModel(MAX_LEN, CHANNELS, NUM_CLASSES, MODEL_DIM)
    model.load_state_dict(torch.load(WEIGHTS, map_location=device, weights_only=True))
    model.to(device).eval()
    preprocess = Preprocess(MAX_LEN).to(device)
    yield
    model = None
    preprocess = None


app = FastAPI(title='SIGNAL UzSL inference', version='1.0.0', lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[x.strip() for x in os.getenv('SIGNAL_CORS_ORIGINS', 'https://tpmaster3112.github.io').split(',') if x.strip()],
    allow_methods=['GET'],
    allow_headers=['*'],
)


@app.get('/api/health')
async def health():
    return {
        'ready': model is not None,
        'language': 'uzsl',
        'classes': len(DEFAULT_SIGNS),
        'sequenceFrames': BUFFER_SIZE,
        'compute': str(device),
        'cameraFramesLeaveBrowser': False,
    }


def classify(frames: list[list[float]]) -> tuple[str, float]:
    values = torch.from_numpy(np.asarray(frames, dtype=np.float32)).to(device)
    features = preprocess(values).unsqueeze(0)
    mask = torch.ones(1, MAX_LEN, dtype=torch.bool, device=device)
    with torch.inference_mode():
        probabilities = torch.softmax(model(features, mask), dim=-1)
        confidence, index = probabilities.max(dim=-1)
    return DEFAULT_SIGNS[index.item()], round(confidence.item(), 4)


@app.websocket('/ws/infer')
async def websocket_infer(socket: WebSocket):
    await socket.accept()
    frames = deque(maxlen=BUFFER_SIZE)
    absent_frames = 0
    last_inference_time = 0.0
    hands_visible = False
    try:
        while True:
            payload = json.loads(await socket.receive_text())
            vector = payload.get('landmarks')
            both_hands = payload.get('hasBothHands') is True
            if not isinstance(vector, list) or len(vector) != 1662:
                await socket.send_json({'error': '1662 ta MediaPipe Holistic qiymati kutilgan edi.'})
                continue
            try:
                clean = np.asarray(vector, dtype=np.float32)
            except (TypeError, ValueError):
                await socket.send_json({'error': 'Landmark qiymatlari son bo‘lishi kerak.'})
                continue
            if not np.isfinite(clean).all():
                await socket.send_json({'error': 'Landmark qiymatlarida yaroqsiz son bor.'})
                continue

            prediction = None
            confidence = None
            if both_hands:
                absent_frames = 0
                hands_visible = True
                frames.append(clean.tolist())
                if len(frames) in (1, 8, 16, 24):
                    print(f"DEBUG UzSL: hands=True, buffer={len(frames)}/{BUFFER_SIZE}", flush=True)
            elif hands_visible:
                absent_frames += 1
                if absent_frames > HAND_DISAPPEAR_TOLERANCE:
                    hands_visible = False
                    frames.clear()

            now = time.monotonic()
            if hands_visible and len(frames) == BUFFER_SIZE and now - last_inference_time >= 0.5:
                prediction, confidence = await run_in_threadpool(classify, list(frames))
                last_inference_time = now
                print(f"DEBUG UzSL: prediction={prediction}, confidence={confidence}", flush=True)

            await socket.send_json({
                'handsVisible': hands_visible,
                'bufferSize': len(frames),
                'bufferFull': prediction is not None,
                'prediction': prediction,
                'confidence': confidence,
            })
    except WebSocketDisconnect:
        return
    except (json.JSONDecodeError, KeyError, TypeError) as exc:
        try:
            await socket.send_json({'error': f'Kadr xabari o‘qilmadi: {exc}'})
        except RuntimeError:
            pass
