# UzSL Backend Data Sources & Licensing Inventory

This document records the verified dataset access and licensing investigation for SIGNAL backend vocabulary expansion.

## Investigated Sources

1. **IST Journal Article 1202 / Zenodo DOI `10.5281/zenodo.22840569`**
   - URL: https://www.ist-journal.uz/index.php/IST/article/view/1202
   - DOI: https://doi.org/10.5281/zenodo.22840569
   - Title: *Comparative Evaluation of CNN-LSTM and Squeezeformer-Transformer Architectures for Real-Time Uzbek Sign Language Recognition* (Ergashev, Rakhmatova, Eshimov, Sept 2026)
   - Findings: Evaluates a proprietary landmark dataset (>500 classes). No public downloadable ML dataset archive with an open ML-training license is exposed.
   - Status: **BLOCKED** (not downloadable, license/ML-training permission unverified).

2. **SIGNLY.UZ / Zenodo DOI `10.5281/zenodo.22814776`**
   - URL: https://reandpub.uz/konferensiya/ru/article/view/598
   - DOI: https://doi.org/10.5281/zenodo.22814776
   - Title: *SIGNLY.UZ: A Gamified Mobile Platform for Uzbek Sign Language Learning and Offline Recognition* (Sept 2026)
   - Findings: Describes a Flutter/Firebase/TFLite app for UzSL & ASL. A companion dataset (>500 classes) is referenced in the paper, but no verified public downloadable dataset or license is available for direct SIGNAL reuse.
   - Status: **BLOCKED** (not downloadable, license/ML-training permission unverified).

3. **Upstream Reference Repository (`akkomron/uzslr-isolated-dynamic`)**
   - URL: https://github.com/akkomron/uzslr-isolated-dynamic
   - Code-level preprocessing verification (`preprocessing/README.md` & `SignDataset`):
     - Uses the exact same 118 landmarks (`LIP` 40 + `LHAND` 21 + `RHAND` 21 + `NOSE` 4 + `REYE` 16 + `LEYE` 16) unpacked from `1662` raw MediaPipe Holistic values into `(543, 3)`, keeping `x, y`, centering/normalizing at landmark `17`, and concatenating position + velocity (`dx`) + acceleration (`dx2`) into `(32, 708)` — matching `uzsl-service/backend/preprocess.py`.
   - Findings: 50 UzSL classes, 10 participants; no visible `LICENSE` file; raw `signerXX/sign_name/landmarks/rep-XX/frame-XX.npy` participant sequences are local paths not exposed in the public repository.
   - Status: **BLOCKED for new class expansion** (already matches the 50-class production baseline; no new classes or open license exposed).

4. **28-Symbol Uzbek Fingerspelling Paper (Jovliyeva Sevinch, March 2026)**
   - URL: https://multijournals.org/index.php/innovative/article/view/3973 (DOI: `10.51699/x67ey438`)
   - Findings: Reports 1,523 static frames (Random Forest, 99.11% single-signer accuracy) and 468 dynamic sequences (LSTM, 65.96% single-signer accuracy, 30 frames × 63 MediaPipe Hands features) from one signer. No public GitHub repository, dataset download, or open license is published.
   - Compatibility & Assessment: Single-signer results do not establish cross-signer generalization. The 63-dimensional, 30-frame MediaPipe Hands input is structurally incompatible with SIGNAL's `32 × 708` (`1662`-raw Holistic) dynamic model. If authorized multi-signer data becomes available, it should be modeled as a separate experimental alphabet classifier, not merged into the 50-class model.
   - Status: **BLOCKED** (not downloadable, license unverified, single-signer, schema incompatible with 32 × 708).

5. **Статический алфавит**. [Mrkomiljon/uzbek-sign-language](https://github.com/Mrkomiljon/uzbek-sign-language) описывает 2 800 изображений и 28 классов. Разрешение на обучение SIGNAL не подтверждено. Статические изображения не заменяют последовательности движений.

6. **Внешняя модель для проверки гипотез**. [Проект Sayfullo Bo‘rixonzoda на фиксированной версии](https://github.com/sayfullo1994sm-byte/uzbek-sign-language-ai/tree/2fec9468f37f772b16a35a81cd3cf8d8aa7d15c6) содержит проектную лицензию MIT и опубликованные веса с 1 456 выходами. Для отдельного браузерного вывода проверены байты модели, порядок меток и вычисления. [Сведения о воспроизводимости](../docs/RESEARCH_MODEL.md). Источник не предоставил SIGNAL подтверждённых согласий на обучение по записям. Мы не используем их в обучении и не выдаём список меток за независимо проверенные жесты.

7. **Корпус и результаты MPE**. В [описании состава корпуса](https://github.com/M1rsaiD/mpe-slovo-bukva/blob/83e54fd09e2eae323314de45817654dd50e90cea/docs/CORPUS_CONSTRUCTION.md) прямо указано, что авторы не распространяют видео, кадры или координаты. По [условиям набора](https://github.com/M1rsaiD/mpe-slovo-bukva/blob/83e54fd09e2eae323314de45817654dd50e90cea/data/NOTICE.md) доступны результаты и разбиения по 3 404 тестовым записям. Эти результаты относятся к другой модели. В SIGNAL применима идея отдельно учитывать вклад каждого человека.

8. **Другие проверенные проекты**. [Tilo](https://github.com/wonmortech/tilouz/tree/579ff02b83f916fdb7021d9b6433174c412bec9a) описывает будущий сбор открытого корпуса. В просмотренном дереве [uzsl-bench](https://github.com/MohinaRustamova/uzsl-bench/tree/f40b506f11da4e5cbaf828013390e48739203220) находятся только README, LICENSE и настройки Git. В [UZ_SL_TRSANSLATOR](https://github.com/bekfurr/UZ_SL_TRSANSLATOR/tree/7e8da0bdd7316581f861a30f23a3e257290aa4cb) используется отдельная модель случайного леса, иной формат входов и случайное разбиение примеров. Подтверждение согласий и независимой оценки по людям для SIGNAL отсутствует. Сторонние pickle-файлы не исполнялись.

9. **IshoraAI**. В [описании](https://github.com/marimovDEV/tarjimon-pro-backend/tree/9c98fd2e1b8041590a0ccd032c6c25ca3a8afa1d) есть пометка MIT для проекта. [Метаданные](https://github.com/marimovDEV/tarjimon-pro-backend/blob/9c98fd2e1b8041590a0ccd032c6c25ca3a8afa1d/ai_models/lstm_meta.json) относятся к 89 классам с 30 кадрами по 126 признаков двух кистей. [Скрипт](https://github.com/marimovDEV/tarjimon-pro-backend/blob/9c98fd2e1b8041590a0ccd032c6c25ca3a8afa1d/scripts/train_gesture_lstm.py#L260-L271) применяет исходные примеры и для обучения с преобразованиями, и для проверки. Независимая оценка по людям и разрешения участников на повторное обучение SIGNAL не подтверждены. Просмотрены текст, код и метаданные. Веса и координаты не импортированы.

10. **Imo ishora tarjimon**. В [описании проекта](https://github.com/dev0xcoder/imo_ishora_tarjimon/tree/20ad52592ab286a4bec121bed6857c889ac91bcf) автор сообщает о 119 жестах и 618 примерах. Заявлены 50 классов UzSLR, 40 слов и чисел UzbOI / imo-ishora.uz и 29 букв. На 23 декабря 2026 года не удалось подтвердить лицензию набора, согласия на обработку и обучение или независимость участников. Проверено описание. Записи не скачивались, цифры автора в покрытие SIGNAL не входят. Для пересмотра нужны подтверждённые права на каждый исходный набор и информация о разделении участников.

## Статус прав и данных

- В основной модели 50 исходных классов с индексами от 0 до 49. Путь к исходным весам закреплён за конкретной версией. Веса не включены в Git и сборку Pages. Права на перераспространение требуют отдельной проверки.
- Новых проверенных записей для обучения SIGNAL и новых обученных классов в основной модели пока нет. Обучение с реальными участниками не запускалось.
- Локальная среда обучения на CPU подготовлена. Следующие зависимости — подтверждение определений носителем UzSL, разрешения и независимые группы участников. См. [порядок приёма](training/README.md), [проверку CAU](../docs/DATASET_ACCESS_CAU_500.md) и [черновик запроса](DATA_PERMISSION_REQUEST_CAU.md). Письмо не отправлялось.
