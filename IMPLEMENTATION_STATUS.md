# SIGNAL · состояние реализации

Обновлено 23 декабря 2026. Исходный срез проекта — `c28b02c`. Исторические документы в `docs/EXPANSION_V*.md` описывают отдельные этапы. Текущие следующие шаги и критерии собраны в [дорожной карте](docs/ROADMAP.md).

## Что можно использовать

- **Основной режим UzSL**. Исходные 50 идентификаторов сохранены. Окно 32 × 1 662, предобработка 32 × 708, размер модели 192, 50 логитов. Проверенный файл весов занимает 7 074 663 байта. Его SHA-256 равен `af1880b34f2fd06d31159c4aa3ed753031961f06a5523da7972c7576c8e49065`. Сервер передаёт активные идентификаторы в первом подтверждении кадра. Клиент сверяет порядок базовых классов и принимает только метки текущего соединения. Поддерживаются изолированные жесты и ручное подтверждение слов в последовательности. При отсутствии пары рук шесть принятых кадров подряд окно очищается.
- **Проверка целого жеста**. В `#/uzsl-clip` можно отдельно проверить одно движение с одной или двумя руками. Перед началом есть 2 секунды на подготовку, на запись отводится до 3 секунд. Для локального вывода нужны ориентир лица 17 хотя бы в одном из 32 отсчётов после интерполяции и видимая рука минимум в 8 кадрах и в 75% всей записи. Время отсчётов с частотой до 10 Гц используется для линейной интерполяции до 32 кадров, как в `training.data.extract_examples`. Дальше применяются те же граф и веса. Ответ не попадает в историю. Потоковый режим работает по прежним правилам.
- **Сервер для целого жеста**. В `#/uzsl-clip` можно явно запросить список классов и подтвердить отдельную отправку. [Протокол](uzsl-service/ARCHITECTURE.md#один-жест-по-таймеру) передаёт только время и X/Y 118 точек. Ключ связывает запрос с моделью. После смены весов или меток нужен новый сеанс. Этот путь использует общий с обучением код выборки 32 кадров. По умолчанию доступна обработка в браузере.
- **Приватность**. В `#/talk` пользователь выбирает вычисления на устройстве или отдельный сеанс передачи координат на конкретный сервер. Переключения на сервер при ошибке загрузки локальной модели нет. Веса проверяются при запуске и не включены в Git. Шрифты поставляются локально с лицензией OFL. Камера требует разрешения. Сервисы речи браузера могут обрабатывать звук удалённо.
- **Камера**. В `#/tracking-lab` доступны локальная проверка видимости, скорость и настройка наложения. Устройство и запрос разрешения 1280 × 720 или 640 × 360 остаются в памяти страницы. Диагностика показывает фактический размер и число отсчётов за три секунды с интервалом от 100 мс до проверки рук. Смена устройства в разговоре завершает сеанс. Видео запускается явно, чтобы просмотр кнопок ниже кадра не прерывал сбор. Отслеживание обрабатывает декодированные кадры браузера, с проверкой времени видео при отсутствии соответствующего API. Временем кадра считается момент начала обработки. Отсутствующие или повреждённые кисти не засчитываются, их поля обнуляются. У каждой видимой кисти должна быть хотя бы одна ненулевая координата X или Y в float32. Таймер без единого кадра завершает сеанс с подсказкой, без передачи данных. Порядок вектора и формат модели сохранены.
- **Отдельный эксперимент**. В `#/uzsl-research` доступен вывод опубликованной модели с 1 456 метками. Есть таймер, ручной захват, поиск на двух алфавитах, личная самопроверка с выбором до записи, до трёх гипотез и отказ. Добавлены серия из 21 сравнения, список частых замен и повтор по нажатию. Видимость рук и опора для масштаба плеч проверяются при записи и в локальном расчёте. В Chromium на искусственных кадрах проверены отказ при потере масштаба, повтор и сброс. Источник, отличия формата и ограничения описаны [отдельно](docs/RESEARCH_MODEL.md). Совпадение вычислений не устанавливает точность для новых участников. Словари двух моделей не объединялись.
- **Сбор**. `#/collection-tasks` создаёт черновик или проверенный специалистом манифест со стабильным базовым префиксом, определениями новых жестов и отдельными контрольными классами. В `#/uzsl-data` проверяются согласие, границы, длительность, признаки рук и лимиты. Для одного жеста можно воспользоваться таймером и проверить границы по координатам рук. Попытка по таймеру попадает в черновики только после явного подтверждения. Границы можно менять повторно. Каждый знак для обучения проверяется по ориентирам рук и наличию центра лица в 32 отсчётах. Попытки проверки внешней модели учитываются отдельно, включая пропуски. Экспорт сохраняет относительное время выбранных кадров и исходное назначение. Определения связаны с записью по хешу. Экспорт выполняется на устройство. `#/model-lab` принимает сводку покрытия без координат и кодов участников.
- **Партии записей**. [План повторений](uzsl-service/training/README.md#2-собрать-данные-и-посмотреть-пробелы) предлагает наименее представленный класс в выбранной группе. Для освобождения целой партии с сохранением счётчиков нужны совпадение скачанного файла по размеру и SHA-256 и явная команда. Правка границ отменяет прежнюю сверку. Смена участника сбрасывает счётчики. В браузере проверены эти переходы на искусственных данных.
- **Обучение**. Подготовка прав и доказательств, разбиение по людям с целевым соотношением 70/15/15, проверка повторов, обучение, сравнение и формирование пакета выполняются отдельно от браузера. Для обучения и проверки результатов обязательны проверенные разрешения и манифест целостности. При расширении набора `--previous-integrity` закрепляет группы вернувшихся участников. Изменение seed или пропуск звена проверенной истории блокирует запуск. Сохранность кодов и полноту исходной истории проверяет ответственный за сбор. Каталог обучения нельзя передать серверу как готовый выпуск. Нужны повторное сравнение, ручное решение и независимо переданная контрольная сумма. [Инструкция](uzsl-service/training/README.md).
- **Сравнение моделей**. Команда `training.compare_models --summary` формирует сводку для одноимённой вкладки Model Lab. Видны замены слов, отказы на незнакомых жестах и разброс результатов между людьми без их кодов. Для известных классов выводится первый ответ без порогов. Пороги отказа 0,75 и 0,15 работают только в диагностике. Сводка не разрешает выпуск.
- **Карточки слов**. В `#/dictionary?word=rahmat` есть переход к самопроверке по метке 432 и создание личного жеста. Для 299 из 1 332 слов расширенного словаря нашлось единственное совпадение написания в эксперименте. Замены апострофов учитываются, буквы O и O‘ различаются. Ссылка на основную модель доступна только для обученных идентификаторов из её списка. Личные примеры с меткой UzSL проверяются в отдельном режиме, смешанный словарь по-прежнему доступен.
- **Личные жесты**. [Локальная библиотека](docs/PERSONAL_SIGNS.md) учитывает обе кисти и траекторию запястий. Камера запускается после явного действия. Импорт сохраняет прежние записи при совпадении идентификаторов. Пакет не выдаёт лицензию на чужие записи. Библиотека примеров, интервальные повторения, фильтр по языкам, фразы и речь остаются отдельными функциями. Сравнение проходит в фоновом потоке. Спорные ответы и отсутствие подходящей пары исключены из числа уверенных совпадений. Есть номера примеров для проверки и поиск замен при временном исключении жеста целиком. Классификатор шаблонов использует записи пользователя. Встроенный словарь и внешние ресурсы сами по себе не расширяют распознавание.

- **Оценка без обучения**. [Отдельная процедура](docs/RESEARCH_EVALUATION.md) связывает разрешения, записи и решения о сопоставлении с проверяемой версией модели. Model Lab локально проверяет агрегаты и показывает пропуски, ошибки и результаты по людям без вывода их кодов. Испытание с реальными людьми пока не проведено.

## Проверено в облачной рабочей копии

| Проверка | Наблюдение |
| --- | --- |
| Node.js и Python 3.11 на CPU | 187 тестов Node, 130 тестов pytest, compileall и строгая проверка TypeScript прошли |
| Сборка для Pages | Сборка прошла. Vite сообщает о крупных отложенных файлах словарей и TensorFlow.js |
| Локальный FastAPI с исходными весами | HTTP 200 на health и ready, вывод по 32 искусственным кадрам, сброс окна, освобождение соединения |
| ONNX / WebAssembly против PyTorch | Все выходы на 13 искусственных входах основной модели и 5 входах экспериментальной. Максимальное абсолютное расхождение логитов 5,49 × 10⁻⁶ и 1,72 × 10⁻⁵ соответственно, с округлением вверх |
| Жест целиком | На 9 искусственных последовательностях от 8 до 300 кадров с переменным интервалом все значения на входе совпали с Python. При сравнении вывода WebAssembly с PyTorch первые места совпали, абсолютное расхождение логитов до 8,74 × 10⁻⁶ |
| Передача одного жеста | На пяти искусственных входах все 708 признаков каждого из 32 кадров совпали с полным входом. В Chromium и на локальном FastAPI с исходными весами совпали три варианта и их порядок на искусственном движении одной руки. Проверены отказы, переход на другую версию и отсутствие позднего результата после отмены |
| Chromium, локальная сборка | 17 маршрутов на ширине 320, 375, 768 и 1 280 пикселей с проверкой ширины внутренних блоков, нет запросов к другим доменам и вызовов камеры при начальной навигации. Проверены загрузка весов, отказ от неверного файла, остановка потоков, ручное согласие на сервер, таймер, отмена и гипотезы |
| Управление камерой | В Chromium проверены выбор устройства и разрешения, отказ в доступе, наложение, остановка при сбое, зависании и скрытии. [Настоящий MediaPipe с jsDelivr](scripts/check_mediapipe.py) обработал тестовый поток без человека после пустого ответа, смены разрешения и повторного запуска. Физические устройства не испытаны |
| Повторные записи | На искусственных данных проверены дубли при смене глубины, положения тела, времени, масштаба и кода участника через пропущенную версию. Записи с различимыми X/Y и входами 32 × 708 не были отклонены. Валидаторы TypeScript и Python согласованы. [Границы проверки](uzsl-service/training/README.md#проверка-повторно-использованных-записей) |
| Изменение группы участников | На искусственных кодах проверены рост списка с 13 до 74 человек, пропуск версии, возврат и нехватка людей. Сопоставлены результаты TypeScript и Python |
| Связь интерфейса и Python | Искусственное испытание от отбора до экспорта и сводки Model Lab. Реальных участников, обучения и измерения точности в этом испытании нет |

Для воспроизведения используйте [сборку](README.md), [тесты Python и сверку весов](uzsl-service/README.md). Из корня при работающем `npm run preview` с адресом API для Pages и установленными Playwright для Python и Chromium можно запустить следующие команды. Укажите свой путь к полученным на законном основании весам. Ни одна из команд не снимает человека.

```sh
python scripts/check_routes.py
python scripts/check_camera.py
python scripts/check_mediapipe.py
python scripts/check_personal.py
python scripts/check_personal_import.py
python scripts/check_personal_review.py
python scripts/check_word_actions.py
python scripts/check_browser.py --weights uzsl-service/model/best_model.pth --research /private/sign_model.pth
python scripts/check_collection.py --python uzsl-service/.venv/bin/python
python scripts/check_comparison.py --python uzsl-service/.venv/bin/python
```

Первую публикацию этих режимов в Pages для `ee6e619` подтвердили [GitHub Actions](https://github.com/TPmaster3112/SIGNAL/actions/runs/50979798089) и развёртывание 8748545195. Для [ревизии b318d83](https://github.com/TPmaster3112/SIGNAL/actions/runs/50980660492) проверены доставленные байты HTML и обоих графов на Pages. Render вернул ту же ревизию и готовность. Проверка касалась HTTP, удалённый WebSocket этим шагом не испытывался. Для [5c4de78](https://github.com/TPmaster3112/SIGNAL/actions/runs/50981883664) дополнительно подтверждён WebSocket на Render. Для [6bbf54b](https://github.com/TPmaster3112/SIGNAL/actions/runs/51049659608) проверены совпадение коммитов, готовность и WebSocket после исправления проверки обновлений интерфейса. Для [896f77d](https://github.com/TPmaster3112/SIGNAL/actions/runs/51053359338) опубликован личный словарь с поддержкой двух рук. Проверены совпадение исходников службы Render, готовность и WebSocket. В [f427202](https://github.com/TPmaster3112/SIGNAL/actions/runs/51115502809) опубликована проверка целого жеста. Сверены индекс, графы, ревизия Render, готовность и WebSocket. Для [4221e3b](https://github.com/TPmaster3112/SIGNAL/actions/runs/51117382730) подтверждена публикация сбора по таймеру, ревизия и готовность Render, WebSocket. В [4d4eb8c](https://github.com/TPmaster3112/SIGNAL/actions/runs/51119668611) опубликованы выбор и диагностика камеры. Проверены Pages, готовность, ревизия Render и WebSocket. В [0969b09](https://github.com/TPmaster3112/SIGNAL/actions/runs/51121945218) опубликована поддержка истории разбиений. Проверены обе службы и WebSocket. Для [1b815c4](https://github.com/TPmaster3112/SIGNAL/actions/runs/51123582699) опубликована вкладка сравнения моделей. Подтверждены Pages, ревизия Render, готовность и WebSocket. Для [78fe5e4](https://github.com/TPmaster3112/SIGNAL/actions/runs/51245156426) опубликована проверка точки 17 после интерполяции. Подтверждены Pages, ревизия Render, готовность и WebSocket. В [b2c9063](https://github.com/TPmaster3112/SIGNAL/actions/runs/51246573100) опубликовано фоновое сравнение личных жестов. Подтверждены Pages, совпадение исходников службы Render, готовность и WebSocket. Это исторические проверки.

Для [d264328](https://github.com/TPmaster3112/SIGNAL/actions/runs/51248053972) подтверждены публикация карточек слов и отдельного режима личного UzSL, совпадение HTML и двух графов, актуальная ревизия Render, готовность и WebSocket.

Для [d11be4c](https://github.com/TPmaster3112/SIGNAL/actions/runs/51249286804) проверены публикация плана повторений и сверки выгрузок, графы, актуальная версия Render, готовность и WebSocket.

Для [68ba18b](https://github.com/TPmaster3112/SIGNAL/actions/runs/51297258883) подтверждены выпуск Pages, загруженные графы, актуальный Render, готовность, WebSocket и первый сквозной запрос одного искусственного жеста через `/api/clip`.

Для [faba862](https://github.com/TPmaster3112/SIGNAL/actions/runs/51300115712) подтверждены публикация диагностики камеры, совпадение страницы и графов, актуальная версия и готовность Render, WebSocket и одиночный жест.

Для [37e3a66](https://github.com/TPmaster3112/SIGNAL/actions/runs/51300817411) подтверждены публикация согласованной проверки X/Y и обработки пустой записи, актуальная версия и готовность Render, WebSocket и одиночный жест.

## Что ещё не подтверждено

- Нет новых согласованных записей или проверенных новых обученных классов основной модели. Реальное обучение SIGNAL и замена исходной модели не производились. Права на обучение и повторную передачу данных требуют отдельных доказательств.
- Неизвестные жесты могут ошибочно давать известные слова. Нет независимой оценки точности, проверки на физических камерах и доказательств качества для слитной жестовой речи. [Проверка устройства](uzsl-service/CAMERA_SMOKE_TEST.md) и [условия допуска](uzsl-service/RELEASE_CHECKLIST.md).
- Сборка GitHub Pages и сервер Render независимы. Проверяйте публикацию Pages по SHA, версию и готовность Render по работающему экземпляру. Локальная проверка не подтверждает доступность или нагрузочные характеристики удалённого сервиса.

<details>
<summary>Предыдущие изменения личного словаря и интерфейса до c28b02c</summary>

- Reworked the landing page into an Uzbek-language, youth-oriented soft-tech visual system with editorial typography, pastel glass surfaces, a layered 3D-style hand illustration, and restrained motion.
- Updated the app header, navigation, footer, cards, buttons, and form controls to use the new visual system.
- Added a searchable catalog of ten sign languages with a resource link for every card, including CSL. The catalog lets users add a personal sign tagged to a selected language and carry that language into Talk recognition.
- Added language-scoped personal gesture recognition in Talk. Existing untagged recordings remain available under “All trained signs” and are classified as personal/unassigned when a language filter is selected.
- Matched the hand-landmark overlay to the actual `object-fit: cover` camera crop and device pixel ratio; added a persistent optional mirror preview control.
- Replaced TTS provider/voice names with readable language names and a language selector; the browser chooses the best available voice for that language.
- Added an explicit live-gesture recognition action, a clear prompt about the required user-trained samples, and one-click copying for the resulting text sentence.
- Added a not-found route so invalid/deep links show a usable recovery screen rather than a blank page.
- Set Uzbek page metadata and social sharing metadata.
- Added reduced-motion behavior for decorative animation.
- Repaired the hand-tracking loader to use MediaPipe's browser script and the already-open camera stream, avoiding a second camera capture.
- Repaired Talk-page frame updates, restored training samples from IndexedDB on reload, and normalized legacy numeric landmark samples.
- Allowed static handshapes as valid training samples, fixed camera-switch races and stale streams, and made the landmark canvas clear when tracking stops.
- Added usable voice-input controls, transcript insertion, changing speech state, and a notice that browser STT can send audio to the browser vendor.
- Fixed the My Signs camera lifecycle so its conditional video preview receives the active camera stream and starts hand tracking after a sign is selected.
- Serialized MediaPipe initialization so fast page changes cannot mistake an in-flight model load for a ready tracker.
- Remove failed MediaPipe script elements so a retry can fetch the model again after a temporary CDN/network failure.
- Reduced Dynamic Time Warping memory use, filtered malformed frames, and prevent an exact tie between two gesture classes from receiving high confidence.
- Kept gesture frame data in IndexedDB only, avoiding a duplicate large landmark payload in localStorage; made sample add/delete and sign deletion transactional.
- Added a built-in Node test suite for static signs, malformed frames, recognition, ambiguity rejection, unknown gestures, and sequence edge cases.
- Removed an unused third-party browser import map; the development server now binds locally by default and production builds omit publicly served source maps.
- Extracted backup validation into a pure service and added tests for current/legacy backup shape handling before database writes.
- Made Settings load its IndexedDB-backed signs before export and react to browser voice availability changes.
- Changed sign testing to evaluate a short recent sequence of tracked frames instead of a single still frame.
- Fixed sign testing to compare against the trained vocabulary; a one-class self-comparison can no longer report a misleading successful recognition.
- Added a leave-one-recording-out vocabulary consistency diagnostic with per-sign results; the UI explicitly states this does not measure new-signer or real-world accuracy.
- Fixed recognition and accessibility preferences so slider changes persist immediately and saved accessibility classes are restored on page load.
- Fixed quick phrase speech failures to show a useful message, corrected phrase text color classes, and made phrase actions keyboard-accessible without nesting buttons inside a button-like card.
- Added backup file size and shape checks and made sign/sample import transactional, so malformed backups do not partially overwrite the local database.
- Clarified that browser text-to-speech voices and speech recognition may use remote provider services, depending on the browser and selected voice.
- Added an opt-in spaced review flow for the user's own gesture vocabulary, with self-rating and a browser-local review schedule.
- Added a source-linked product research brief covering current learning products, documented pivots/discontinuations, lessons for SIGNAL, and launch gates.

</details>
