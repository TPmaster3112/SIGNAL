"""Class order and feature configuration for the approved UzSL checkpoint."""

MAX_LEN = 32
CHANNELS = 708
NUM_CLASSES = 50
MODEL_DIM = 192
BUFFER_SIZE = MAX_LEN
HAND_DISAPPEAR_TOLERANCE = 5

# Keep this order in sync with the public checkpoint's training labels.
DEFAULT_SIGNS = [
    'assalomu_alaykum', 'bahor', 'birga', "bo'sh", 'bosh_kiyim', 'boshlanishi',
    'bozor', 'eshik', 'futbol', 'iltimos', 'internet', 'javob', 'jismoniy_tarbiya',
    'karam', 'kartoshka', 'kichik', 'kitob', "ko'prik", 'likopcha', 'maktab',
    'mehmonxona', 'mehribon', 'metro', 'musiqa', "o'simlik_yog'i", "o'ynash",
    'ochish', 'ot', 'ovqat_tayyorlash', 'oxiri', 'poezd', 'pomidor', 'qidirish',
    'qish', "qo'ziqorin", 'qor', "qorong'i", 'quyon', 'restoran', "sariyog'",
    'shokolad', 'sovun', 'stakan', 'televizor', 'tosh', 'toza', 'turish',
    "yomg'ir", 'yopish', 'yordam_berish',
]
