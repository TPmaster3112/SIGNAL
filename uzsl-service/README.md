# SIGNAL UzSL local model

This service runs the included 50-class UzSL checkpoint on the same computer as SIGNAL. The browser runs MediaPipe Holistic and sends only its 1,662 numeric landmark values over `localhost`; it never uploads the camera image or video.

## Windows

Install Python 3.11 (64-bit), then double-click `START_UZSL_MODEL.bat` in the project root. First launch creates `.venv-uzsl` and installs PyTorch CPU plus the small API dependencies; that first setup needs internet and can take a few minutes. Leave the model terminal open. Then open SIGNAL and select **UzSL — 50 ta tanish ishora**. Use **Alohida ishoralar** for the isolated-sign flow. In **Ketma-ket · chegarani men belgilayman**, review the stable class candidate and press the boundary button once per word; lowering both hands is not required in that mode.

The model service is separate from the Vite website. If it is not running, SIGNAL displays that state instead of pretending that a gesture was translated. Manual-boundary mode composes a sequence of recognized class labels; it does not translate sign-language grammar or automatically segment fluent signing.

## Docker

From this directory run:

```sh
docker build -t signal-uzsl .
docker run --rm -p 8000:8000 signal-uzsl
```

## Hosting

The static React frontend and PyTorch API are separate services. For a Render Web Service, set **Root Directory** to `uzsl-service` and use its Dockerfile. Configure:

- `SIGNAL_CORS_ORIGINS=https://tpmaster3112.github.io`
- `MODEL_DOWNLOAD_URL` to the authorized private checkpoint download URL.
- `MODEL_DOWNLOAD_TOKEN` as a secret environment variable, never in Git or build args.
- Leave `SIGNAL_MODEL_DIR` unset to serve the verified production 50-class model. This optional setting selects a local experiment bundle; startup requires `best_model.pth`, `classes.json`, and `config.json` and fails closed on incompatibility.
- `SIGNAL_MAX_CONNECTIONS` defaults to 4 and `SIGNAL_MAX_PARALLEL_INFERENCES` defaults to 1; each incoming landmark message is limited to 64 KiB.

Build the frontend with `VITE_UZSL_API_URL=https://signal-ls4s.onrender.com`. It must use HTTPS so the browser connects to `/ws/infer` over WSS. Check `/api/health` after service startup.

Render's current Free plan provides 0.1 CPU and 512 MB RAM, spins idle services down after 15 minutes, and can take about a minute to wake; its free filesystem is ephemeral. PyTorch startup memory, model load time, CPU inference latency, and concurrent-user behavior for this service have not been measured on Render. Treat Free hosting as a preview only; complete resource and real-device checks on an appropriate service before release. [Render Free plan limits](https://render.com/docs/free), [compute plans](https://render.com/docs/compute-plans), and [WebSocket behavior](https://render.com/docs/websocket).

Do not send camera frames through an untrusted/public inference endpoint. The browser sends numeric landmarks only. The default browser endpoint is `http://127.0.0.1:8000` for local use.

See [ARCHITECTURE.md](ARCHITECTURE.md) and [training/README.md](training/README.md) for runtime details, data collection, evaluation, and checkpoint compatibility.

For a supervised real-camera walkthrough and the public-release gates, see [CAMERA_SMOKE_TEST.md](CAMERA_SMOKE_TEST.md) and [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md).
