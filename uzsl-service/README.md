# SIGNAL UzSL local model

This service runs the included 50-class UzSL checkpoint on the same computer as SIGNAL. The browser runs MediaPipe Holistic and sends only its 1,662 numeric landmark values over `localhost`; it never uploads the camera image or video.

## Windows

Install Python 3.11 (64-bit), then double-click `START_UZSL_MODEL.bat` in the project root. First launch creates `.venv-uzsl` and installs PyTorch CPU plus the small API dependencies; that first setup needs internet and can take a few minutes. Leave the model terminal open. Then open SIGNAL, select **UzSL — 50 ta tanish ishora**, show both hands, perform one sign, and lower both hands. Review the result before adding it to the copyable message.

The model service is separate from the Vite website. If it is not running, SIGNAL displays that state instead of pretending that a gesture was translated. The model recognizes isolated words in its 50-class vocabulary, not arbitrary/continuous sign-language sentences.

## Docker

From this directory run:

```sh
docker build -t signal-uzsl .
docker run --rm -p 8000:8000 signal-uzsl
```

## Hosting

Vercel can host the static React frontend; this PyTorch API needs a separate Python/Docker service that supports WebSockets. Set `VITE_UZSL_API_URL` at frontend build time to that service's HTTPS origin. Its WebSocket endpoint must be reachable over WSS and CORS must allow the SIGNAL origin (`SIGNAL_CORS_ORIGINS`). Do not put camera frames through an untrusted/public inference endpoint. The default browser endpoint is `http://127.0.0.1:8000` for local use.
