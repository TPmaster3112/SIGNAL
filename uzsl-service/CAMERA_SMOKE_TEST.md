# UzSL camera smoke test

This is a manual browser check. Automated unit tests do not access a physical camera and do not establish recognition accuracy.

## Start

1. On Windows, run `START_UZSL_MODEL.bat` from the SIGNAL project root and keep its terminal open. The first run needs internet to install dependencies and retrieve the authorized checkpoint. On Linux/macOS, from the project root run `python3 -m venv .venv-uzsl`, activate that environment, then run `python -m pip install -r uzsl-service/requirements.txt`. Provide the authorized checkpoint at `uzsl-service/model/best_model.pth` or configure `MODEL_DOWNLOAD_URL` and optional `MODEL_DOWNLOAD_TOKEN` outside the repository. Start the API with `uvicorn backend.main:app --app-dir uzsl-service --host 127.0.0.1 --port 8000` and leave the terminal open.
2. In a second terminal, run `npm run dev` from the project root and open the Vite URL on the same computer. Use `localhost` or HTTPS for camera access.
3. Check `http://127.0.0.1:8000/api/health`. Continue only when `ready` is `true`, `classes` is `50`, and `sequenceFrames` is `32`.
4. Open Talk, select **UzSL — 50 ta tanish ishora**, and grant the browser camera permission. Check the live preview, hand/landmark overlay, and FPS/status. The model service receives numeric landmarks, not image or video frames.

## Exercise recognition and recovery

Use a quiet, well-lit area, keep the upper body and hands in frame, and use signs from the model's existing 50-class list. Record the browser, OS, camera, lighting, and observed behavior with each manual check; do not interpret one person's results as accuracy data.

1. In **Alohida ishoralar**, perform one sign. Confirm one history entry appears; lower both hands until the interface rearms; repeat the same sign and confirm a second entry appears.
2. Perform two different signs in separate hand-visible periods and confirm the entries appear in order.
3. Switch to **Ketma-ket · chegarani men belgilayman**. Keep hands visible, wait for a stable candidate, press **So‘zni qo‘shish · yangi chegara**, then perform another sign and explicitly add its candidate. Confirm each action adds exactly one entry. The mode intentionally requires a human boundary decision; automatic segmentation is not enabled.
4. Check Undo, removal of one history item, **Yangi jumla**, and **Jumlani nusxalash**. Start another gesture while clearing the phrase; verify the in-progress candidate is suppressed until release and a fresh candidate arrives.
5. While the phrase contains entries, stop/restart the local service or briefly disconnect the network. Confirm the status recovers, old predictions do not appear after reconnect, and the in-memory phrase remains. Change to another language and back to UzSL; confirm the phrase remains and UzSL reconnects.
6. Deny camera permission (or use browser site settings to revoke it). Confirm an actionable error appears. Restore permission and use the retry action; confirm the stream and landmarks resume.

Record each step as pass/fail with observations. These steps require an actual browser and camera; no automated result should be substituted for them.

## Collecting sequences

Open **UzSL ma’lumot yig‘ish**. Obtain informed consent before checking the consent box. Use a pseudonymous participant ID, a session ID, and only class IDs from a reviewed manifest. Start capture deliberately; annotate each sign, transition, or non-sign interval using **Отметить границу и следующий сегмент**; finish, review the landmark sequence, remove bad drafts, then use **Проверить и экспортировать JSON**. Drafts stay in tab memory and disappear when the tab closes. The recorder captures landmarks at up to 10 FPS, with per-utterance and per-tab limits shown in the interface. It stores no camera video and performs no upload.

Keep exports access-controlled. Do not collect names, publish participant records, or use/re-distribute data without the required consent and rights. Validate the export and class manifest before training; see [training instructions](training/README.md) and [data source review](DATA_SOURCES.md). Training and evaluation need multiple participants and signer-held-out records. No training or accuracy measurement is implied by collecting or exporting data.
