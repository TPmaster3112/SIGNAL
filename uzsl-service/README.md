# Сервер UzSL в SIGNAL

Для режима «Qurilmada tanish» на странице `#/talk` достаточно браузера. Альтернативный путь по явному выбору пользователя использует WebSocket. На сервер уходят только 1 662 координаты и логический признак двух рук. Изображение камеры остаётся в браузере. Сервис не сохраняет записи или предсказания. По умолчанию обслуживаются исходные 50 классов.

## Python 3.11 и CPU

Из каталога `uzsl-service` в Linux выполните следующие команды. Для активации в Windows используйте `.venv\Scripts\Activate.ps1`.

```sh
python3.11 -m venv .venv
. .venv/bin/activate
python -m pip install --extra-index-url https://download.pytorch.org/whl/cpu -r requirements.txt
python -m pip install -r requirements-test.txt
OMP_NUM_THREADS=2 python -m pytest -q
```

Для проверок с JavaScript установите зависимости npm в корне проекта. Тестам без интеграции настоящие веса не нужны. Проверенный файл `model/best_model.pth` занимает 7 074 663 байта. Его SHA-256 равен `af1880b34f2fd06d31159c4aa3ed753031961f06a5523da7972c7576c8e49065`. Файл не включён в репозиторий. При отсутствии локальной копии сервер принимает `MODEL_DOWNLOAD_URL` и при необходимости секрет `MODEL_DOWNLOAD_TOKEN` для разрешённого источника. Если хеш отличается, загрузка прерывается. Не добавляйте токены в Git, Frontend или аргументы сборки.

```sh
python training/verify_production_baseline.py
python -m training.smoke_baseline
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

В Windows при наличии файла весов можно запустить `START_UZSL_MODEL.bat` из корня. Для разработки URL модели по умолчанию — `http://127.0.0.1:8000`. Убедитесь, что `GET /api/health` возвращает ожидаемую версию, 50 классов и 32 кадра, а `GET /api/ready` возвращает HTTP 200. Число 50 относится только к исходной версии.

Для дополнительной сверки браузерных графов установите `python -m pip install -r requirements-interop.txt`. Команда `python -m tools.browser_baseline` сверяет ONNX и PyTorch. Команда `python -m tools.verify_wasm` запускает тот же JS-движок, что использует приложение. Добавьте `--research /private/sign_model.pth` для независимой проверки [экспериментальной модели](../docs/RESEARCH_MODEL.md). Эти тесты проверяют вычисления, не точность распознавания.

## Docker и Render

```sh
docker build -t signal-uzsl .
docker run --rm -p 127.0.0.1:8000:8000 -v "$PWD/model:/app/model:ro" signal-uzsl
```

Образ содержит только код сервера и системные зависимости. Веса загружаются отдельно. Для Render используется Web Service с корнем `uzsl-service` и Dockerfile из этого каталога. Сервис слушает порт из `PORT`. В сборке Pages задано `VITE_UZSL_API_URL=https://signal-ls4s.onrender.com`. Это задаёт адрес для браузера. Публикация статических файлов не подтверждает обновление сервера Render.

- `SIGNAL_CORS_ORIGINS` содержит точные разрешённые источники через запятую. Для Pages укажите `https://tpmaster3112.github.io` без пути. Без переменной включены также localhost и 127.0.0.1 на портах 5173 и 4173 для разработки. Origin проверяется при открытии браузерного WebSocket. Этот механизм не аутентифицирует небраузерных клиентов.
- `SIGNAL_MAX_CONNECTIONS` по умолчанию равен 4. `SIGNAL_MAX_PARALLEL_INFERENCES` равен 1. На сообщение даётся 64 КиБ. Сервер отклоняет нечисловые и неконечные значения.
- Для базовых весов оставьте `SIGNAL_MODEL_DIR` и `SIGNAL_APPROVED_RELEASE_SHA256` незаданными. Старая возможность указать каталог результата обучения отключена. Для расширенной модели нужен проверенный трёхфайловый пакет из [процедуры допуска](training/README.md) и независимая контрольная сумма конфигурации от ответственного за выпуск. При несовпадении сервис не запускается. Не передавайте каталог обучения серверу.
- Перед выкладкой проверьте права, холодный запуск, память, задержки и параллельные подключения на фактическом тарифе. Бесплатный Render может засыпать. [Документация Render](https://render.com/docs/free).

Другие материалы — [архитектура](ARCHITECTURE.md), [проверка камеры](CAMERA_SMOKE_TEST.md), [чек-лист](RELEASE_CHECKLIST.md).
