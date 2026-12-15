from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="APT_", env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://apt:apt@localhost:5432/apt"
    secret_key: str = "dev-only-change-me"

    cookie_secure: bool = True
    session_cookie_name: str = "apt_session"
    csrf_header_name: str = "X-CSRF-Token"

    session_idle_minutes: int = 30
    session_max_hours: int = 12

    login_max_failures: int = 5
    login_lock_minutes: int = 15

    password_min_length: int = 12

    # Logowanie dwuetapowe obowiązkowe dla Administratora i Kadr.
    # Wyłączać tylko w testach / lokalnie.
    mfa_enforce: bool = True

    # Retencja: dane zwolnionego pracownika przechowujemy tyle lat, licząc od końca roku
    # kalendarzowego, w którym nastąpiło zwolnienie. Potem administrator usuwa je trwale.
    retention_years: int = 10

    # E-mail (SMTP), np. konto pocztowe w hostingu. Puste smtp_host = wysyłka wyłączona.
    smtp_host: str = ""
    smtp_port: int = 465
    smtp_security: str = "ssl"  # ssl (port 465) | starttls (port 587) | none
    smtp_user: str = ""
    smtp_password: str = ""
    mail_from: str = ""  # np. "Identyfikacja APT <powiadomienia@aptid.pl>"
    # Adres aplikacji do linków w e-mailach, np. https://aptid.pl
    public_url: str = "http://localhost"
    # SMS przez SMSAPI.pl (opcjonalnie): token API i nazwa nadawcy zarejestrowana w SMSAPI
    smsapi_token: str = ""
    sms_sender: str = ""
    # Tłumaczenie wiadomości (Google Cloud Translation, Basic v2): klucz API z konsoli Google Cloud.
    # Pusty klucz = funkcja wyłączona (nic nie opuszcza serwera).
    google_translate_key: str = ""
    # Miesięczny limit znaków wysyłanych do tłumacza (0 = bez limitu). Darmowa pula Google to 500 000 znaków.
    translate_monthly_chars: int = 400_000
    # ważność linku do podpisu dokumentu (godziny)
    sign_link_hours: int = 72
    # kraje, których krajowe listy zaufania (kwalifikowani dostawcy podpisu) sprawdzamy – kody po przecinku
    trust_countries: str = "PL"
    # Zaufany znacznik czasu (RFC 3161). Pusty adres wyłącza funkcję. FreeTSA: darmowy, niekwalifikowany.
    tsa_url: str = "https://freetsa.org/tsr"
    tsa_timeout: float = 10.0
    # limit żądań na minutę z jednego adresu IP do publicznych adresów podpisu (0 = bez limitu)
    sign_rate_get: int = 300
    sign_rate_post: int = 40
    # limit prób logowania / resetu hasła / zaproszeń na minutę z jednego adresu IP (0 = bez limitu)
    auth_rate_post: int = 30
    # dokumentacja API (/api/docs) tylko na życzenie – na serwerze produkcyjnym wyłączona
    enable_docs: bool = False

    # Klucz do szyfrowania danych wrażliwych (PESEL): 32 bajty w base64url.
    # Trzymany poza bazą danych. Wygeneruj: python -m app.cli generate-key
    data_key: str = ""

    # Katalog na pliki (zdjęcia). W Dockerze: wolumen /app/data.
    data_dir: str = "./data"
    photo_max_upload_mb: int = 10
    # model do wycinania postaci przy automatycznej poprawie zdjęcia (pobierany przy budowie obrazu)
    photo_seg_model: str = "/opt/models/u2net_human_seg.onnx"

    # Tryb demo (piaskownica z własną bazą). Tylko w kontenerze api-demo – NIGDY na prawdziwej instancji.
    demo: bool = False
    # produkcja: domena piaskownicy (np. demo.aptid.pl) – pokazuje adminowi „Otwórz tryb demo”
    demo_domain: str = ""
    # demo: adres prawdziwej aplikacji (powrót) i wewnętrzny adres jej API (realizacja przepustki)
    demo_home_url: str = ""
    demo_home_domain: str = ""  # zapas, gdy w .env nie ma APT_PUBLIC_URL: domena aplikacji (APT_DOMAIN)
    demo_redeem_url: str = "http://api:8000"
    # demo: godzina nocnego resetu danych (czas serwera)
    demo_reset_hour: int = 3
    # rozmowy głosowe: serwer TURN (coturn, use-auth-secret), adresy po przecinku,
    # np. "turn:aptid.pl:3478?transport=udp,turn:aptid.pl:3478?transport=tcp"
    turn_urls: str = ""
    turn_secret: str = ""

    @property
    def demo_url(self) -> str:
        host = self.demo_domain.split(",")[0].strip()
        if not host:
            return ""
        # lokalne sprawdzanie (localhost:5174) – http; prawdziwa domena zawsze https
        return f"{'http' if host.startswith('localhost') else 'https'}://{host}"


def _demo_keys(s: Settings) -> None:
    """Demo bez sekretów od właściciela: klucze losowane przy pierwszym starcie, trzymane w wolumenie demo."""
    import base64
    import json
    import os
    from pathlib import Path

    path = Path(s.data_dir) / "demo-keys.json"
    try:
        keys = json.loads(path.read_text())
    except (OSError, ValueError):
        keys = {
            "secret_key": base64.urlsafe_b64encode(os.urandom(48)).decode(),
            "data_key": base64.urlsafe_b64encode(os.urandom(32)).decode().rstrip("="),
        }
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(keys))
        path.chmod(0o600)
    if not s.data_key:
        s.data_key = keys["data_key"]
    if s.secret_key == "dev-only-change-me":
        s.secret_key = keys["secret_key"]


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    if s.demo:
        _demo_keys(s)
        host = s.demo_home_domain.split(",")[0].strip()
        if not s.demo_home_url.startswith("https://") and host and host != "localhost":
            s.demo_home_url = f"https://{host}"
    return s
