"""Sprawdzone tłumaczenia najważniejszych słów aplikacji (pierwszeństwo przed Google).

Google tłumaczy każdy napis osobno, bez kontekstu – krótkie etykiety bywają dwuznaczne („Język” → „tongue”,
„Kadry” → „frames”, „Brak” → po rosyjsku „брак” = małżeństwo / wada). Tu są wersje sprawdzone w kontekście
aplikacji kadrowej. Klucz to dokładny polski tekst z kodu (`t("…")`). Poprawka administratora na ekranie
„Tłumaczenia” ma pierwszeństwo przed tym słownikiem.
"""

# polski tekst: (ukraiński, rosyjski, angielski)
_ROWS: dict[str, tuple[str, str, str]] = {
    # nawigacja i konto
    "Moje konto": ("Мій акаунт", "Мой аккаунт", "My account"),
    "Moje dane": ("Мої дані", "Мои данные", "My details"),
    "Do podpisu": ("На підпис", "На подпись", "To sign"),
    "Komunikaty": ("Оголошення", "Объявления", "Announcements"),
    "Komunikat": ("Оголошення", "Объявление", "Announcement"),
    "Wiadomości": ("Повідомлення", "Сообщения", "Messages"),
    "Nowa wiadomość": ("Нове повідомлення", "Новое сообщение", "New message"),
    "Kadry": ("Відділ кадрів", "Отдел кадров", "HR"),
    "Napisz do kadr": ("Написати до відділу кадрів", "Написать в отдел кадров", "Message HR"),
    "Więcej": ("Більше", "Ещё", "More"),
    "Wyloguj": ("Вийти", "Выйти", "Sign out"),
    "Logowanie i powiadomienia": ("Вхід і сповіщення", "Вход и уведомления", "Sign-in & notifications"),
    "Pomoc i prywatność": ("Допомога і конфіденційність", "Помощь и конфиденциальность", "Help & privacy"),
    "Język": ("Мова", "Язык", "Language"),
    "Język aplikacji": ("Мова застосунку", "Язык приложения", "App language"),
    "Motyw": ("Тема", "Тема", "Theme"),
    "Jasny": ("Світла", "Светлая", "Light"),
    "Ciemny": ("Темна", "Тёмная", "Dark"),
    "System": ("Як у системі", "Как в системе", "System"),
    "Strona główna": ("Головна", "Главная", "Home"),
    # logowanie
    "Login": ("Логін", "Логин", "Username"),
    "Hasło": ("Пароль", "Пароль", "Password"),
    "Zaloguj": ("Увійти", "Войти", "Sign in"),
    "Zaloguj kluczem dostępu": (
        "Увійти з ключем доступу",
        "Войти с ключом доступа",
        "Sign in with a passkey",
    ),
    "Użyj klucza z innego urządzenia": (
        "Використати ключ з іншого пристрою",
        "Использовать ключ с другого устройства",
        "Use a passkey from another device",
    ),
    "Kod z aplikacji": ("Код із застосунку", "Код из приложения", "Code from the app"),
    "Dodaj klucz": ("Додати ключ", "Добавить ключ", "Add passkey"),
    "Twoje klucze": ("Ваші ключі", "Ваши ключи", "Your passkeys"),
    "Dodaj inne urządzenie": ("Додати інший пристрій", "Добавить другое устройство", "Add another device"),
    # dane pracownika
    "Data urodzenia": ("Дата народження", "Дата рождения", "Date of birth"),
    "Telefon": ("Телефон", "Телефон", "Phone"),
    "Numer telefonu": ("Номер телефону", "Номер телефона", "Phone number"),
    "Adres e-mail": ("Електронна пошта", "Электронная почта", "Email address"),
    "E-mail": ("Електронна пошта", "Эл. почта", "Email"),
    "Wydział": ("Відділ", "Отдел", "Department"),
    "Stanowisko": ("Посада", "Должность", "Position"),
    "Agencja": ("Агентство", "Агентство", "Agency"),
    "Zatrudnienie": ("Працевлаштування", "Трудоустройство", "Employment"),
    "Zatrudniony od": ("Працює з", "Работает с", "Employed since"),
    "Zdjęcie do karty": ("Фото для картки", "Фото для пропуска", "ID card photo"),
    "Brak": ("Немає", "Нет", "None"),
    "Nie podano": ("Не вказано", "Не указано", "Not provided"),
    "potwierdzony": ("підтверджено", "подтверждён", "verified"),
    "niepotwierdzony": ("не підтверджено", "не подтверждён", "not verified"),
    # dokumenty i podpis
    "Podpis": ("Підпис", "Подпись", "Signature"),
    "Podpisz": ("Підписати", "Подписать", "Sign"),
    "Podpisane": ("Підписані", "Подписанные", "Signed"),
    "Pobierz PDF": ("Завантажити PDF", "Скачать PDF", "Download PDF"),
    "Podgląd dokumentu": ("Перегляд документа", "Просмотр документа", "Document preview"),
    "strony": ("сторінки", "страницы", "pages"),
    "stron": ("сторінок", "страниц", "pages"),
    "1 strona": ("1 сторінка", "1 страница", "1 page"),
    # komunikaty
    "Aktywne": ("Активні", "Активные", "Active"),
    "Archiwum": ("Архів", "Архив", "Archive"),
    "Potwierdzone": ("Підтверджено", "Подтверждено", "Confirmed"),
    "Do potwierdzenia": ("Потрібно підтвердити", "Нужно подтвердить", "Needs confirmation"),
    "Przeczytałem(-am)": ("Я прочитав(-ла)", "Я прочитал(-а)", "I have read it"),
    "Zapoznałem(-am) się": ("Я ознайомився(-лася)", "Я ознакомился(-ась)", "I have read and understood"),
    "Odsłuchaj": ("Прослухати", "Прослушать", "Listen"),
    # przyciski
    "Dalej": ("Далі", "Далее", "Next"),
    "Wstecz": ("Назад", "Назад", "Back"),
    "Wróć": ("Назад", "Назад", "Back"),
    "Anuluj": ("Скасувати", "Отмена", "Cancel"),
    "Zamknij": ("Закрити", "Закрыть", "Close"),
    "Usuń": ("Видалити", "Удалить", "Delete"),
    "Otwórz": ("Відкрити", "Открыть", "Open"),
    "Gotowe": ("Готово", "Готово", "Done"),
    "Potwierdź": ("Підтвердити", "Подтвердить", "Confirm"),
    "Wyślij": ("Надіслати", "Отправить", "Send"),
    "Wyślij kod": ("Надіслати код", "Отправить код", "Send code"),
    "Wybierz": ("Вибрати", "Выбрать", "Choose"),
    # kalendarz i zegar (pola daty i godziny)
    "Dziś": ("Сьогодні", "Сегодня", "Today"),
    "Godzina": ("Година", "Час", "Hour"),
    "Minuty": ("Хвилини", "Минуты", "Minutes"),
    "Poprzedni miesiąc": ("Попередній місяць", "Предыдущий месяц", "Previous month"),
    "Następny miesiąc": ("Наступний місяць", "Следующий месяц", "Next month"),
    "Wybierz miesiąc i rok": ("Вибрати місяць і рік", "Выбрать месяц и год", "Choose month and year"),
    "Poprzedni rok": ("Попередній рік", "Предыдущий год", "Previous year"),
    "Następny rok": ("Наступний рік", "Следующий год", "Next year"),
    "Wcześniejsze lata": ("Попередні роки", "Предыдущие годы", "Earlier years"),
    "Późniejsze lata": ("Наступні роки", "Следующие годы", "Later years"),
    "Wybierz godzinę": ("Вибрати час", "Выбрать время", "Choose time"),
    "Wybierz z kalendarza": ("Вибрати в календарі", "Выбрать в календаре", "Choose from calendar"),
    "Godzina 00:00–23:59": ("Час 00:00–23:59", "Время 00:00–23:59", "Time 00:00–23:59"),
    "Data poza dozwolonym zakresem.": (
        "Дата поза дозволеним діапазоном.",
        "Дата вне допустимого диапазона.",
        "Date outside the allowed range.",
    ),
    "Nieprawidłowa data – wpisz dzień, miesiąc i rok (np. 05.11.2026).": (
        "Неправильна дата – введіть день, місяць і рік (напр. 05.11.2026).",
        "Неверная дата – введите день, месяц и год (напр. 05.11.2026).",
        "Invalid date – enter day, month and year (e.g. 05.11.2026).",
    ),
    # komunikat techniczny: kiedy (szablony z polami)
    "Planowane prace": ("Планові роботи", "Плановые работы", "Planned maintenance"),
    "Wdrożenie nowej funkcji": (
        "Впровадження нової функції",
        "Внедрение новой функции",
        "New feature rollout",
    ),
    "Prace naprawcze": ("Ремонтні роботи", "Ремонтные работы", "Repair work"),
    "Awaria": ("Збій", "Сбой", "Outage"),
    "Informacja": ("Інформація", "Информация", "Information"),
    "Przerwa techniczna": ("Технічна перерва", "Технический перерыв", "Scheduled maintenance"),
    "dziś, {time}": ("сьогодні, {time}", "сегодня, {time}", "today, {time}"),
    "jutro, {time}": ("завтра, {time}", "завтра, {time}", "tomorrow, {time}"),
    "wczoraj, {time}": ("вчора, {time}", "вчера, {time}", "yesterday, {time}"),
    "{time} czasu polskiego": (
        "{time} за польським часом",
        "{time} по польскому времени",
        "{time} Polish time",
    ),
    "Trwa": ("Триває", "Идёт", "In progress"),
    "Trwa · do {when}": ("Триває · до {when}", "Идёт · до {when}", "In progress · until {when}"),
    "Od {when}": ("З {when}", "С {when}", "From {when}"),
    "Zakończone": ("Завершено", "Завершено", "Finished"),
    "Zakończone {when}": ("Завершено {when}", "Завершено {when}", "Finished {when}"),
    # zaznaczanie („Zaznaczono 4 z 16”)
    "Zaznaczono": ("Вибрано", "Выбрано", "Selected"),
    "z": ("з", "из", "of"),
    # wiadomości, nagrania, podgląd (11.2026) – własne tłumaczenia; do sprawdzenia przez osobę znającą język
    "Czeka na sieć": ("Очікує на мережу", "Ожидает сети", "Waiting for network"),
    "Nie wysłano": ("Не надіслано", "Не отправлено", "Not sent"),
    "Spróbuj ponownie": ("Спробувати ще раз", "Попробовать снова", "Try again"),
    "Pliki": ("Файли", "Файлы", "Files"),
    "Brak sieci – wiadomości wyślą się same, gdy wróci": (
        "Немає мережі – повідомлення надішлються самі, коли вона з’явиться",
        "Нет сети – сообщения отправятся сами, когда она появится",
        "No network – messages will send automatically when it's back",
    ),
    "Wysłano": ("Надіслано", "Отправлено", "Sent"),
    "Wysyłanie…": ("Надсилання…", "Отправка…", "Sending…"),
    "Przeczytano": ("Прочитано", "Прочитано", "Read"),
    "Przeczytało": ("Прочитали", "Прочитали", "Read by"),
    "Przeczytali": ("Прочитали", "Прочитали", "Read"),
    "Przeczytali wszyscy": ("Прочитали всі", "Прочитали все", "Read by everyone"),
    "Jeszcze nie": ("Ще ні", "Ещё нет", "Not yet"),
    "Wysłano – nie wszyscy jeszcze przeczytali": (
        "Надіслано – ще не всі прочитали",
        "Отправлено – ещё не все прочитали",
        "Sent – not everyone has read it yet",
    ),
    "rozmowa otwarta": ("розмову відкрито", "разговор открыт", "conversation opened"),
    "Godzina – ostatnie otwarcie rozmowy.": (
        "Час – коли розмову відкрили востаннє.",
        "Время – когда разговор открыли в последний раз.",
        "Time – when the conversation was last opened.",
    ),
    "Informacje o wiadomości": ("Інформація про повідомлення", "Информация о сообщении", "Message info"),
    "Nieprzeczytane": ("Непрочитані", "Непрочитанные", "Unread"),
    "Ty:": ("Ви:", "Вы:", "You:"),
    "Do": ("Кому", "Кому", "To"),
    "Temat": ("Тема", "Тема", "Subject"),
    "Treść": ("Текст повідомлення", "Текст сообщения", "Message"),
    "Twoja wiadomość": ("Ваше повідомлення", "Ваше сообщение", "Your message"),
    "Napisz wiadomość": ("Напишіть повідомлення", "Напишите сообщение", "Write a message"),
    "Dodaj zdjęcie lub plik": ("Додати фото або файл", "Добавить фото или файл", "Add a photo or file"),
    "Dodaj zdjęcie lub plik (opcjonalnie)": (
        "Додати фото або файл (необов’язково)",
        "Добавить фото или файл (необязательно)",
        "Add a photo or file (optional)",
    ),
    "Wiadomość głosowa": ("Голосове повідомлення", "Голосовое сообщение", "Voice message"),
    "Odtwórz nagranie": ("Відтворити запис", "Воспроизвести запись", "Play recording"),
    "Przewiń nagranie": ("Перемотати запис", "Перемотать запись", "Seek recording"),
    "Usuń nagranie": ("Видалити запис", "Удалить запись", "Delete recording"),
    "Pauza": ("Пауза", "Пауза", "Pause"),
    "zablokuj ›": ("закріпити ›", "закрепить ›", "lock ›"),
    "‹ Anuluj": ("‹ Скасувати", "‹ Отмена", "‹ Cancel"),
    "Puść, aby anulować": ("Відпустіть, щоб скасувати", "Отпустите, чтобы отменить", "Release to cancel"),
    "Dyktuj głosem": ("Диктувати голосом", "Диктовать голосом", "Dictate"),
    "Zatrzymaj": ("Зупинити", "Остановить", "Stop"),
    "Dostęp do mikrofonu": ("Доступ до мікрофона", "Доступ к микрофону", "Microphone access"),
    "Włącz mikrofon": ("Увімкніть мікрофон", "Включите микрофон", "Turn on the microphone"),
    "Zezwól na mikrofon": ("Дозволити мікрофон", "Разрешить микрофон", "Allow microphone"),
    "Nie teraz": ("Не зараз", "Не сейчас", "Not now"),
    "Pobierz": ("Завантажити", "Скачать", "Download"),
    "Przybliż": ("Збільшити", "Увеличить", "Zoom in"),
    "Oddal": ("Зменшити", "Уменьшить", "Zoom out"),
    "Dopasuj do okna": ("Підігнати до вікна", "Вписать в окно", "Fit to window"),
    "Otwórz zdjęcie": ("Відкрити фото", "Открыть фото", "Open photo"),
    "Otwórz podgląd": ("Відкрити перегляд", "Открыть просмотр", "Open preview"),
    "W toku": ("В роботі", "В работе", "In progress"),
    "zakończona": ("завершена", "завершена", "closed"),
    "Archiwizuj": ("Архівувати", "Архивировать", "Archive"),
    "Przywróć z archiwum": ("Повернути з архіву", "Вернуть из архива", "Restore from archive"),
    "Wszystkie": ("Усі", "Все", "All"),
    "Brak zdjęcia": ("Немає фото", "Нет фото", "No photo"),
    "Bez zdjęcia": ("Без фото", "Без фото", "No photo"),
    "Zdjęcie": ("Фото", "Фото", "Photo"),
    "Uzupełnij": ("Заповнити", "Заполнить", "Fill in"),
    "uzupełnij": ("заповнити", "заполнить", "fill in"),
    "Wymaga uwagi": ("Потребує уваги", "Требует внимания", "Needs attention"),
    "Rozumiem": ("Зрозуміло", "Понятно", "Got it"),
    "Dane": ("Дані", "Данные", "Details"),
    "Praca": ("Робота", "Работа", "Work"),
    "Okres": ("Період", "Период", "Period"),
}

_COL = {"uk": 0, "ru": 1, "en": 2}


def lookup(text: str, lang: str) -> str | None:
    """Sprawdzone tłumaczenie albo None (wtedy decyduje zapamiętane tłumaczenie lub Google)."""
    col = _COL.get(lang.split("-")[0].lower())
    if col is None:
        return None
    row = _ROWS.get(text)
    return row[col] if row else None


def entries(lang: str) -> dict[str, str]:
    col = _COL.get(lang.split("-")[0].lower())
    return {} if col is None else {k: v[col] for k, v in _ROWS.items()}


LANGS = tuple(_COL)
