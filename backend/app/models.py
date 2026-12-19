import enum
import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    Sequence,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy import (
    false as sa_false,
)
from sqlalchemy.dialects.postgresql import INET, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base

# Znacznik w password_hash: konto bez hasła (np. pracownik logujący się tylko kluczem dostępu).
NO_PASSWORD = "!"


class Role(str, enum.Enum):
    """Role użytkowników aplikacji."""

    admin = "admin"  # Administrator: wszystko, w tym użytkownicy i szablony
    hr = "hr"  # Kadry: pełna kartoteka, dokumenty, karty
    manager = "manager"  # Kierownik: tylko przypisane APT / wydziały
    viewer = "viewer"  # Podgląd: tylko odczyt, bez pełnego PESEL
    agency = "agency"  # Agencja pracy: tylko swoi ludzie – zdjęcia, badania, zgłoszenia nowych osób
    employee = "employee"  # Pracownik: tylko własny rekord (konto założone zaproszeniem od kadr)


ROLE_LABELS = {
    Role.admin: "Administrator",
    Role.hr: "Kadry",
    Role.manager: "Kierownik",
    Role.viewer: "Podgląd",
    Role.employee: "Pracownik",
}


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class Agency(TimestampMixin, Base):
    """Agencja pracy tymczasowej (APT)."""

    __tablename__ = "agencies"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str | None] = mapped_column(String(32), unique=True)
    name: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # adres(y) do comiesięcznego zestawienia osób (kilka – po przecinku)
    email: Mapped[str | None] = mapped_column(String(500))


class Department(TimestampMixin, Base):
    """Wydział."""

    __tablename__ = "departments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str | None] = mapped_column(String(32), unique=True)
    name: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class User(TimestampMixin, Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(200), nullable=False)
    email: Mapped[str | None] = mapped_column(String(254), unique=True)
    role: Mapped[Role] = mapped_column(
        Enum(Role, name="user_role", values_callable=lambda e: [m.value for m in e]),
        nullable=False,
    )
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # konto agencji pracy: której APT dotyczy
    agency_id: Mapped[int | None] = mapped_column(ForeignKey("agencies.id", ondelete="SET NULL"))
    # konto pracownika: do którego rekordu w kartotece należy
    employee_id: Mapped[int | None] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"), unique=True
    )
    must_change_password: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    failed_login_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    password_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # język aplikacji i powiadomień (konto pracownika); puste = polski
    language: Mapped[str | None] = mapped_column(String(12))
    # strefa czasowa (IANA, np. Europe/Kyiv) – wykryta z urządzenia albo ustawiona ręcznie; puste = czas
    # polski
    timezone: Mapped[str | None] = mapped_column(String(64))
    # ustawiona ręcznie: aplikacja nie nadpisuje jej wykrytą strefą urządzenia
    timezone_manual: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false", nullable=False
    )
    # oprowadzenie po aplikacji obejrzane lub pominięte (puste = pokaż przy wejściu)
    tour_done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # „Pierwszy raz tutaj?” zamknięte – klucze „telefon:/ekran” / „komputer:/ekran”, wspólne dla wszystkich
    # przeglądarek na danym rodzaju urządzenia
    seen_hints: Mapped[list[str]] = mapped_column(JSONB, default=list, server_default="[]", nullable=False)
    # strona menu bocznego na komputerze: left / right
    nav_side: Mapped[str] = mapped_column(String(5), default="left", server_default="left", nullable=False)
    # ustawienia wyglądu i wygody (ekran startowy…) – klucze sprawdza PrefsIn
    prefs: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}", nullable=False)
    # konto testowe: administrator może je trwale usunąć (zwykłe konta tylko się wyłącza)
    is_test: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)

    # Logowanie dwuetapowe (TOTP). Sekret zaszyfrowany kluczem APT_DATA_KEY.
    # Gdy totp_enabled_at jest puste, a sekret jest ustawiony – konfiguracja w toku.
    totp_secret_enc: Mapped[bytes | None] = mapped_column(LargeBinary)
    totp_enabled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    totp_last_step: Mapped[int | None] = mapped_column(BigInteger)
    # skróty SHA-256 niewykorzystanych kodów zapasowych
    recovery_codes: Mapped[list[str]] = mapped_column(JSONB, default=list, nullable=False)

    @property
    def mfa_enabled(self) -> bool:
        return self.totp_enabled_at is not None

    @property
    def mfa_required(self) -> bool:
        from app.config import get_settings

        return self.role in MFA_REQUIRED_ROLES and get_settings().mfa_enforce

    @property
    def recovery_codes_left(self) -> int:
        return len(self.recovery_codes or [])

    scopes: Mapped[list["UserScope"]] = relationship(
        back_populates="user", cascade="all, delete-orphan", lazy="selectin"
    )


MFA_REQUIRED_ROLES = frozenset({Role.admin, Role.hr})


class UserScope(Base):
    """Zakres widoczności kierownika: konkretna APT albo wydział."""

    __tablename__ = "user_scopes"
    __table_args__ = (
        CheckConstraint(
            "(agency_id IS NOT NULL) <> (department_id IS NOT NULL)",
            name="ck_user_scopes_one_target",
        ),
        UniqueConstraint("user_id", "agency_id", name="uq_user_scopes_agency"),
        UniqueConstraint("user_id", "department_id", name="uq_user_scopes_department"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    agency_id: Mapped[int | None] = mapped_column(ForeignKey("agencies.id", ondelete="CASCADE"))
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="CASCADE"))

    user: Mapped[User] = relationship(back_populates="scopes")


class UserSession(Base):
    """Sesja logowania. W bazie trzymamy tylko skrót tokenu, nigdy sam token."""

    __tablename__ = "user_sessions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    csrf_token: Mapped[str] = mapped_column(String(64), nullable=False)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # hasło poprawne, czeka na kod z aplikacji (logowanie dwuetapowe)
    mfa_pending: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # sposób zalogowania: password | passkey (klucz dostępu zastępuje drugi składnik)
    auth_method: Mapped[str] = mapped_column(String(10), default="password", nullable=False)
    ip: Mapped[str | None] = mapped_column(INET)
    user_agent: Mapped[str | None] = mapped_column(String(400))
    # symulacja uprawnień (tylko administrator): rola i zakres kierownika
    sim_role: Mapped[str | None] = mapped_column(String(20))
    sim_agency_id: Mapped[int | None] = mapped_column(Integer)
    sim_department_id: Mapped[int | None] = mapped_column(Integer)

    user: Mapped[User] = relationship(lazy="joined")


class AuditLog(Base):
    """Dziennik zdarzeń. Tylko dopisywanie."""

    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    ts: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False, index=True
    )
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    username: Mapped[str | None] = mapped_column(String(64))
    action: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    entity_type: Mapped[str | None] = mapped_column(String(64))
    entity_id: Mapped[str | None] = mapped_column(String(64))
    ip: Mapped[str | None] = mapped_column(INET)
    user_agent: Mapped[str | None] = mapped_column(String(400))
    details: Mapped[dict[str, Any] | None] = mapped_column(JSONB)


class Position(TimestampMixin, Base):
    """Stanowisko (opcjonalnie przypięte do wydziału)."""

    __tablename__ = "positions"
    __table_args__ = (
        UniqueConstraint(
            "name", "department_id", name="uq_positions_name_department", postgresql_nulls_not_distinct=True
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Country(Base):
    """Słownik krajów (obywatelstwo / narodowość)."""

    __tablename__ = "countries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    iso_code: Mapped[str | None] = mapped_column(String(2), unique=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Sex(str, enum.Enum):
    female = "K"
    male = "M"


class EmployeeStatus(str, enum.Enum):
    active = "active"
    terminated = "terminated"


employee_number_seq = Sequence("employee_number_seq", start=1)


class Employee(TimestampMixin, Base):
    __tablename__ = "employees"
    __table_args__ = (
        Index("ix_employees_name", "last_name", "first_name"),
        Index(
            "uq_employees_pesel_hash",
            "pesel_hash",
            unique=True,
            postgresql_where="pesel_hash IS NOT NULL",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # Numer ewidencyjny: nadawany z sekwencji, unikalny i niezmienny.
    number: Mapped[int] = mapped_column(
        Integer, employee_number_seq, server_default=employee_number_seq.next_value(), unique=True
    )
    first_name: Mapped[str] = mapped_column(String(100), nullable=False)
    last_name: Mapped[str] = mapped_column(String(100), nullable=False)
    # czasowa blokada karty (urlop, decyzja kadr): kod z aplikacji nie przechodzi przez skaner
    card_blocked: Mapped[bool] = mapped_column(
        Boolean, server_default=sa_false(), default=False, nullable=False
    )
    sex: Mapped[Sex | None] = mapped_column(
        Enum(Sex, name="employee_sex", values_callable=lambda e: [m.value for m in e])
    )
    birth_date: Mapped[date | None] = mapped_column(Date)
    pesel_enc: Mapped[bytes | None] = mapped_column(LargeBinary)
    pesel_hash: Mapped[str | None] = mapped_column(String(64))
    pesel_last2: Mapped[str | None] = mapped_column(String(2))
    # kontakt: szyfrowany, zapisywany dopiero po potwierdzeniu kodem (SMS / e-mail)
    phone_enc: Mapped[bytes | None] = mapped_column(LargeBinary)
    phone_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    phone_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    # drugi telefon: najwyżej jeden polski (+48) i jeden zagraniczny – który jest który, wynika z numeru
    phone2_enc: Mapped[bytes | None] = mapped_column(LargeBinary)
    phone2_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    phone2_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    email_enc: Mapped[bytes | None] = mapped_column(LargeBinary)
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    email_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    country_id: Mapped[int | None] = mapped_column(ForeignKey("countries.id"))
    agency_id: Mapped[int | None] = mapped_column(ForeignKey("agencies.id"), index=True)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id"), index=True)
    position_id: Mapped[int | None] = mapped_column(ForeignKey("positions.id"))
    hire_date: Mapped[date | None] = mapped_column(Date)
    termination_date: Mapped[date | None] = mapped_column(Date)
    status: Mapped[EmployeeStatus] = mapped_column(
        Enum(EmployeeStatus, name="employee_status", values_callable=lambda e: [m.value for m in e]),
        default=EmployeeStatus.active,
        nullable=False,
        index=True,
    )
    notes: Mapped[str | None] = mapped_column(Text)
    # Wstrzymanie usunięcia po okresie retencji (np. toczące się postępowanie)
    retention_hold_until: Mapped[date | None] = mapped_column(Date)
    retention_hold_reason: Mapped[str | None] = mapped_column(String(500))

    country: Mapped[Country | None] = relationship(lazy="joined")
    agency: Mapped[Agency | None] = relationship(lazy="joined")
    department: Mapped[Department | None] = relationship(lazy="joined")
    position: Mapped[Position | None] = relationship(lazy="joined")
    photo: Mapped["Photo | None"] = relationship(
        back_populates="employee", lazy="joined", uselist=False, cascade="all, delete-orphan"
    )


class Photo(Base):
    """Zdjęcie pracownika. Plik leży na dysku serwera, w bazie tylko opis."""

    __tablename__ = "photos"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    file_name: Mapped[str] = mapped_column(String(200), nullable=False)
    content_type: Mapped[str] = mapped_column(String(50), nullable=False)
    size: Mapped[int] = mapped_column(Integer, nullable=False)
    width: Mapped[int] = mapped_column(Integer, nullable=False)
    height: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    employee: Mapped[Employee] = relationship(back_populates="photo")


class DocumentTemplate(TimestampMixin, Base):
    """Szablon dokumentu .docx. Plik na dysku: templates/<id>_v<wersja>.docx."""

    __tablename__ = "templates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    language: Mapped[str] = mapped_column(String(5), default="pl", nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    file_name: Mapped[str] = mapped_column(String(200), nullable=False)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    variables: Mapped[list[str]] = mapped_column(JSONB, default=list, nullable=False)
    fields: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list, nullable=False)
    sensitive: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Czy Kierownik może używać szablonu (PESEL i data urodzenia zostaną wtedy puste).
    allow_manager: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Formaty do pobrania: "pdf", "docx" albo "both". Podgląd online jest zawsze w PDF.
    download_formats: Mapped[str] = mapped_column(String(8), default="both", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Tryb ścisły: wgrany podpisany PDF musi zaczynać się od oryginału (bajt w bajt).
    strict_pdf: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class GeneratedDocument(Base):
    """Wygenerowany dokument pracownika. Pliki na dysku: documents/<employee_id>/<id>.(docx|pdf)."""

    __tablename__ = "documents"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True
    )
    template_id: Mapped[int | None] = mapped_column(ForeignKey("templates.id", ondelete="SET NULL"))
    template_name: Mapped[str] = mapped_column(String(200), nullable=False)
    template_version: Mapped[int] = mapped_column(Integer, nullable=False)
    has_pdf: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Dokument zawiera PESEL lub datę urodzenia – niedostępny dla Kierownika.
    contains_sensitive: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_by_name: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    # podpis: role z miejscem na podpis w PDF (np. ["pracownika", "firmy"]) i stan
    signature_roles: Mapped[list[str]] = mapped_column(JSONB, default=list, nullable=False)
    signed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # wszyscy podpisali
    has_signed_pdf: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # kosz: dokument usunięty przez człowieka czeka 30 dni na ewentualne przywrócenie
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)
    deleted_by_name: Mapped[str | None] = mapped_column(String(200))
    delete_reason: Mapped[str | None] = mapped_column(String(500))


class DocumentSignature(Base):
    """Prośba o podpis i sam podpis. Pliki: documents/<employee_id>/<document_id>_sig_<id>.(png|pdf|xml)."""

    __tablename__ = "document_signatures"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    document_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("documents.id", ondelete="CASCADE"), index=True, nullable=False
    )
    role: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(
        String(10), default="pending", nullable=False
    )  # pending|signed|cancelled
    token_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    channel: Mapped[str] = mapped_column(String(10), default="link", nullable=False)  # email|sms|link|skan
    sent_to: Mapped[str | None] = mapped_column(String(254))
    signer_name: Mapped[str | None] = mapped_column(String(200))
    method: Mapped[str | None] = mapped_column(String(10))  # ekran|zaufany|skan
    file_name: Mapped[str | None] = mapped_column(String(200))
    original_name: Mapped[str | None] = mapped_column(String(255))
    failed_attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    ip: Mapped[str | None] = mapped_column(INET)
    user_agent: Mapped[str | None] = mapped_column(String(400))
    requested_by_name: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    signed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # potwierdzenie blokadą urządzenia (Face ID / odcisk palca / PIN) przez WebAuthn
    device_check: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    device_challenge: Mapped[str | None] = mapped_column(String(64))
    device_credential: Mapped[str | None] = mapped_column(String(300))
    device_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # wynik weryfikacji pliku podpisanego zaufanym / kwalifikowanym (status, podpisujący, wystawca, uwagi)
    check_result: Mapped[dict[str, Any] | None] = mapped_column(JSONB)


class PasswordToken(Base):
    """Jednorazowy link e-mail: reset hasła albo ustawienie hasła nowego konta. W bazie tylko skrót."""

    __tablename__ = "password_tokens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    purpose: Mapped[str] = mapped_column(String(10), nullable=False)  # reset | invite
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    user: Mapped[User] = relationship(lazy="joined")


class TrainingType(TimestampMixin, Base):
    """Rodzaj szkolenia / uprawnienia (słownik). Własne pola jak w szablonach dokumentów."""

    __tablename__ = "training_types"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    # "general" – zwykłe szkolenie/uprawnienie, "position" – szkolenie stanowiskowe (daty, opiekun, standard)
    kind: Mapped[str] = mapped_column(String(10), default="general", nullable=False)
    # domyślny okres ważności w miesiącach (podpowiada „ważne do”); None = bezterminowe / wpisywane ręcznie
    validity_months: Mapped[int | None] = mapped_column(Integer)
    fields: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list, nullable=False)
    template_id: Mapped[int | None] = mapped_column(ForeignKey("templates.id", ondelete="SET NULL"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class TrainingProgram(TimestampMixin, Base):
    """Pozycja katalogu szkoleń stanowiskowych: nazwa, wydział i standard czasu nauki."""

    __tablename__ = "training_programs"
    __table_args__ = (
        UniqueConstraint(
            "type_id",
            "name",
            "department_id",
            name="uq_training_programs",
            postgresql_nulls_not_distinct=True,
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    type_id: Mapped[int] = mapped_column(
        ForeignKey("training_types.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"))
    standard_days: Mapped[int | None] = mapped_column(Integer)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    department: Mapped[Department | None] = relationship(lazy="joined")
    mentors: Mapped[list["Employee"]] = relationship(
        secondary="training_program_mentors", lazy="selectin", order_by="Employee.last_name"
    )


class TrainingProgramMentor(Base):
    """Kto może prowadzić (być opiekunem) danego szkolenia stanowiskowego z katalogu."""

    __tablename__ = "training_program_mentors"

    program_id: Mapped[int] = mapped_column(
        ForeignKey("training_programs.id", ondelete="CASCADE"), primary_key=True
    )
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"), primary_key=True, index=True
    )


class Training(TimestampMixin, Base):
    """Szkolenie / uprawnienie pracownika. Skan zaświadczenia: trainings/<employee_id>/<id>.<ext>."""

    __tablename__ = "trainings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"), index=True, nullable=False
    )
    type_id: Mapped[int] = mapped_column(ForeignKey("training_types.id"), index=True, nullable=False)
    program_id: Mapped[int | None] = mapped_column(ForeignKey("training_programs.id", ondelete="SET NULL"))
    name: Mapped[str | None] = mapped_column(String(200))
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"))
    start_date: Mapped[date | None] = mapped_column(Date)
    exam_date: Mapped[date | None] = mapped_column(Date)
    end_date: Mapped[date | None] = mapped_column(Date)
    completed_on: Mapped[date | None] = mapped_column(Date)
    valid_until: Mapped[date | None] = mapped_column(Date, index=True)
    mentor_id: Mapped[int | None] = mapped_column(ForeignKey("employees.id", ondelete="SET NULL"))
    standard_days: Mapped[int | None] = mapped_column(Integer)
    values: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)
    scan_file: Mapped[str | None] = mapped_column(String(200))
    scan_name: Mapped[str | None] = mapped_column(String(255))
    scan_type: Mapped[str | None] = mapped_column(String(50))
    created_by_name: Mapped[str | None] = mapped_column(String(200))

    type: Mapped[TrainingType] = relationship(lazy="joined")
    department: Mapped[Department | None] = relationship(lazy="joined")
    mentor: Mapped[Employee | None] = relationship(foreign_keys=[mentor_id], lazy="joined")


class PositionRequirement(Base):
    """Szkolenie wymagane na stanowisku: rodzaj, opcjonalnie konkretna pozycja katalogu."""

    __tablename__ = "position_requirements"
    __table_args__ = (
        UniqueConstraint(
            "position_id",
            "type_id",
            "program_id",
            name="uq_position_requirements",
            postgresql_nulls_not_distinct=True,
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    position_id: Mapped[int] = mapped_column(
        ForeignKey("positions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    type_id: Mapped[int] = mapped_column(ForeignKey("training_types.id", ondelete="CASCADE"), nullable=False)
    program_id: Mapped[int | None] = mapped_column(ForeignKey("training_programs.id", ondelete="CASCADE"))

    type: Mapped[TrainingType] = relationship(lazy="joined")
    program: Mapped[TrainingProgram | None] = relationship(lazy="joined")


class EmploymentPeriod(Base):
    """Zakończony wcześniejszy okres zatrudnienia (przy ponownym zatrudnieniu)."""

    __tablename__ = "employment_periods"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"), index=True, nullable=False
    )
    hire_date: Mapped[date | None] = mapped_column(Date)
    termination_date: Mapped[date | None] = mapped_column(Date)
    agency_name: Mapped[str | None] = mapped_column(String(200))
    department_name: Mapped[str | None] = mapped_column(String(200))
    position_name: Mapped[str | None] = mapped_column(String(200))


class Assignment(Base):
    """Historia przydziału: APT, wydział, stanowisko od danej daty (nazwy zapisane na tamtą chwilę)."""

    __tablename__ = "assignments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"), index=True, nullable=False
    )
    valid_from: Mapped[date] = mapped_column(Date, nullable=False)
    agency_name: Mapped[str | None] = mapped_column(String(200))
    department_name: Mapped[str | None] = mapped_column(String(200))
    position_name: Mapped[str | None] = mapped_column(String(200))
    reason: Mapped[str | None] = mapped_column(String(50))  # zatrudnienie | zmiana | ponowne
    changed_by_name: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class ChecklistTemplateItem(TimestampMixin, Base):
    """Pozycja szablonu checklisty: wdrożenie (od daty zatrudnienia) albo odejście (od daty zwolnienia)."""

    __tablename__ = "checklist_template_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(12), nullable=False)  # onboarding | offboarding
    label: Mapped[str] = mapped_column(String(200), nullable=False)
    responsible: Mapped[str] = mapped_column(String(10), default="hr", nullable=False)  # hr | manager
    due_days: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # automatyczne odhaczenie: photo | card | training:<type_id> | document:<template_id>
    auto: Mapped[str | None] = mapped_column(String(40))
    sort: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # zakres: puste = wszyscy; inaczej tylko osoby z tych APT / wydziałów
    agency_ids: Mapped[list[int]] = mapped_column(JSONB, default=list, nullable=False)
    department_ids: Mapped[list[int]] = mapped_column(JSONB, default=list, nullable=False)


class ChecklistItem(Base):
    """Pozycja checklisty konkretnego pracownika (kopia szablonu z chwili utworzenia)."""

    __tablename__ = "checklist_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"), index=True, nullable=False
    )
    kind: Mapped[str] = mapped_column(String(12), nullable=False)
    template_item_id: Mapped[int | None] = mapped_column(
        ForeignKey("checklist_template_items.id", ondelete="SET NULL")
    )
    label: Mapped[str] = mapped_column(String(200), nullable=False)
    responsible: Mapped[str] = mapped_column(String(10), default="hr", nullable=False)
    due_date: Mapped[date | None] = mapped_column(Date)
    auto: Mapped[str | None] = mapped_column(String(40))
    sort: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    done_by_name: Mapped[str | None] = mapped_column(String(200))
    skipped: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    note: Mapped[str | None] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class PlannedChange(Base):
    """Zaplanowana zmiana APT / wydziału / stanowiska – wprowadzana automatycznie w dniu effective_date."""

    __tablename__ = "planned_changes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"), index=True, nullable=False
    )
    effective_date: Mapped[date] = mapped_column(Date, index=True, nullable=False)
    changes: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)  # {"department_id": 3, ...}
    created_by_name: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    applied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class MedicalExam(Base):
    """Badanie lekarskie (medycyna pracy). Plik: medical/<employee_id>/<id>.<ext>."""

    __tablename__ = "medical_exams"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"), index=True, nullable=False
    )
    kind: Mapped[str] = mapped_column(String(20), nullable=False)  # wstepne | okresowe | kontrolne
    exam_date: Mapped[date] = mapped_column(Date, nullable=False)
    valid_until: Mapped[date | None] = mapped_column(Date, index=True)
    file_name: Mapped[str | None] = mapped_column(String(200))
    original_name: Mapped[str | None] = mapped_column(String(255))
    notes: Mapped[str | None] = mapped_column(String(500))
    created_by_name: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class WorkPermit(Base):
    """Dokument pobytowy lub uprawniający do pracy cudzoziemca (karta pobytu, zezwolenie, wiza)."""

    __tablename__ = "work_permits"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"), index=True, nullable=False
    )
    kind: Mapped[str] = mapped_column(String(30), nullable=False)
    valid_from: Mapped[date | None] = mapped_column(Date)
    valid_until: Mapped[date] = mapped_column(Date, index=True, nullable=False)
    notes: Mapped[str | None] = mapped_column(String(500))
    created_by_name: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class ServiceNotice(Base):
    """Komunikat techniczny administratora: planowane prace, wdrożenie, prace naprawcze, awaria, informacja.
    Widoczny dla wszystkich (także na ekranie logowania); „blokujący” w czasie od–do pokazuje przerwę
    techniczną."""

    __tablename__ = "service_notices"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(12), nullable=False)  # planned|deploy|repair|incident|info
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    body: Mapped[str] = mapped_column(Text, default="", nullable=False)
    starts_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    blocking: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    published: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_by_name: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class Broadcast(Base):
    """Komunikat kadr do grupy pracowników (agencja / wydział) z potwierdzeniem przeczytania."""

    __tablename__ = "broadcasts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(10), default="info", server_default="info", nullable=False)
    subject: Mapped[str] = mapped_column(String(120), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    agency_id: Mapped[int | None] = mapped_column(ForeignKey("agencies.id"))
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id"))
    # wysłany do listy odbiorców – nazwa z chwili wysyłki (lista może się potem zmienić albo zniknąć)
    list_name: Mapped[str | None] = mapped_column(String(120))
    created_by_name: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)
    files: Mapped[list["BroadcastFile"]] = relationship(
        back_populates="broadcast", cascade="all, delete-orphan", order_by="BroadcastFile.id"
    )
    recipients: Mapped[list["BroadcastRecipient"]] = relationship(
        back_populates="broadcast", cascade="all, delete-orphan"
    )


class BroadcastFile(Base):
    """Załącznik komunikatu (PDF / JPG / PNG); plik w katalogu danych: broadcasts/<id>/<plik>."""

    __tablename__ = "broadcast_files"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    broadcast_id: Mapped[int] = mapped_column(
        ForeignKey("broadcasts.id", ondelete="CASCADE"), index=True, nullable=False
    )
    file_name: Mapped[str] = mapped_column(String(100), nullable=False)
    original_name: Mapped[str] = mapped_column(String(255), nullable=False)
    content_type: Mapped[str] = mapped_column(String(50), nullable=False)
    size: Mapped[int] = mapped_column(Integer, nullable=False)
    broadcast: Mapped[Broadcast] = relationship(back_populates="files")


class BroadcastRecipient(Base):
    __tablename__ = "broadcast_recipients"

    broadcast_id: Mapped[int] = mapped_column(
        ForeignKey("broadcasts.id", ondelete="CASCADE"), primary_key=True
    )
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # pierwsze otwarcie
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # archiwum pracownika
    broadcast: Mapped[Broadcast] = relationship(back_populates="recipients")


class EmployeeRequest(Base):
    """Zgłoszenie nowej osoby przez agencję – kadry zatwierdzają (powstaje pracownik) albo odrzucają."""

    __tablename__ = "employee_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    agency_id: Mapped[int] = mapped_column(ForeignKey("agencies.id"), index=True, nullable=False)
    first_name: Mapped[str] = mapped_column(String(100), nullable=False)
    last_name: Mapped[str] = mapped_column(String(100), nullable=False)
    pesel_enc: Mapped[bytes | None] = mapped_column(LargeBinary)
    country_id: Mapped[int | None] = mapped_column(ForeignKey("countries.id"))
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id"))
    position_id: Mapped[int | None] = mapped_column(ForeignKey("positions.id"))
    hire_date: Mapped[date | None] = mapped_column(Date)
    notes: Mapped[str | None] = mapped_column(String(1000))
    status: Mapped[str] = mapped_column(String(10), default="pending", nullable=False, index=True)
    created_by_name: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    decided_by_name: Mapped[str | None] = mapped_column(String(200))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reject_reason: Mapped[str | None] = mapped_column(String(500))
    employee_id: Mapped[int | None] = mapped_column(ForeignKey("employees.id", ondelete="SET NULL"))

    agency: Mapped[Agency] = relationship(lazy="joined")


class ContactVerification(Base):
    """Kod potwierdzający nowy telefon / e-mail pracownika (jednorazowy, krótko ważny)."""

    __tablename__ = "contact_verifications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True
    )
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    value_enc: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    code_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class DataLink(Base):
    """Link „aktualizacja danych” dla pracownika bez konta (data urodzenia, limit prób, ważność)."""

    __tablename__ = "data_links"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True
    )
    token_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    status: Mapped[str] = mapped_column(
        String(10), default="active", nullable=False
    )  # active | cancelled | used
    failed_attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    first_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class HrThread(Base):
    """Wątek „Napisz do kadr”: temat z listy, status (new / in_progress / done).

    Rozmowa jednej osoby z kadrami ma employee_id. Rozmowa grupowa (is_group) nie ma employee_id –
    uczestnicy są w hr_thread_members (każdy ze swoim „przeczytane” i archiwum). batch_id łączy osobne
    rozmowy z jednej wysyłki do kilku osób."""

    __tablename__ = "hr_threads"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    employee_id: Mapped[int | None] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"), nullable=True, index=True
    )
    batch_id: Mapped[str | None] = mapped_column(String(32), index=True)
    batch_size: Mapped[int | None] = mapped_column(Integer)
    is_group: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    subject: Mapped[str] = mapped_column(String(80), nullable=False)
    # rozmowa grupowa: własna nazwa od kadr (widzą ją wszyscy w rozmowie; bez niej – nazwiska)
    group_name: Mapped[str | None] = mapped_column(String(80))
    # rozmowa grupowa: ikona z listy (nazwa) albo zdjęcie (plik w katalogu zdjęć) – ustawiają kadry
    icon: Mapped[str | None] = mapped_column(String(40))
    photo_file: Mapped[str | None] = mapped_column(String(80))
    # ikona spoza wbudowanych („t:nazwa” z katalogu Tabler) – jej kształt (lista elementów SVG)
    icon_nodes: Mapped[list | None] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(String(12), default="new", nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    staff_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    employee_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # archiwum: każda strona archiwizuje osobno; nowa wiadomość lub otwarcie rozmowy czyści oba znaczniki
    staff_archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    employee_archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    employee: Mapped["Employee | None"] = relationship(lazy="joined")
    messages: Mapped[list["HrMessage"]] = relationship(
        back_populates="thread", order_by="HrMessage.id", cascade="all, delete-orphan"
    )
    members: Mapped[list["HrThreadMember"]] = relationship(
        back_populates="thread", cascade="all, delete-orphan", lazy="selectin"
    )


class RecipientList(Base):
    """Lista odbiorców wiadomości (kadry): stały zestaw osób i innych list – do szybkiego wybierania w „Do”.

    Prywatna (widzi tylko autor) albo wspólna dla wszystkich z kadr. Listy mogą zawierać listy, bez zapętleń.
    """

    __tablename__ = "recipient_lists"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    owner_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    shared: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    items: Mapped[list["RecipientListItem"]] = relationship(
        cascade="all, delete-orphan", foreign_keys="RecipientListItem.list_id", lazy="selectin"
    )
    owner: Mapped["User | None"] = relationship(lazy="joined")


class RecipientListItem(Base):
    """Pozycja listy: osoba albo inna lista (dokładnie jedno z dwóch)."""

    __tablename__ = "recipient_list_items"
    __table_args__ = (
        CheckConstraint("(employee_id IS NULL) <> (child_list_id IS NULL)", name="ck_recipient_item_one"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    list_id: Mapped[int] = mapped_column(ForeignKey("recipient_lists.id", ondelete="CASCADE"), index=True)
    employee_id: Mapped[int | None] = mapped_column(ForeignKey("employees.id", ondelete="CASCADE"))
    child_list_id: Mapped[int | None] = mapped_column(ForeignKey("recipient_lists.id", ondelete="CASCADE"))


class HrThreadMember(Base):
    """Uczestnik rozmowy grupowej: własne „przeczytane do” i archiwum."""

    __tablename__ = "hr_thread_members"

    thread_id: Mapped[int] = mapped_column(ForeignKey("hr_threads.id", ondelete="CASCADE"), primary_key=True)
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    thread: Mapped["HrThread"] = relationship(back_populates="members")
    employee: Mapped["Employee"] = relationship(lazy="joined")


class HrMessage(Base):
    __tablename__ = "hr_messages"
    __table_args__ = (
        Index("uq_hr_messages_thread_client_key", "thread_id", "author_id", "client_key", unique=True),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    thread_id: Mapped[int] = mapped_column(
        ForeignKey("hr_threads.id", ondelete="CASCADE"), nullable=False, index=True
    )
    from_staff: Mapped[bool] = mapped_column(Boolean, nullable=False)
    author_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    body: Mapped[str] = mapped_column(Text, nullable=False)
    # "message" albo "status" (zdarzenie zmiany statusu; body = nowy status)
    kind: Mapped[str] = mapped_column(String(10), default="message", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    # klucz z urządzenia (kolejka bez sieci): ponowne wysłanie tej samej wiadomości nie tworzy duplikatu
    client_key: Mapped[str | None] = mapped_column(String(40))
    author: Mapped["User | None"] = relationship(lazy="joined")
    thread: Mapped[HrThread] = relationship(back_populates="messages")
    files: Mapped[list["HrMessageFile"]] = relationship(
        back_populates="message", cascade="all, delete-orphan", lazy="selectin", order_by="HrMessageFile.id"
    )


class HrMessageFile(Base):
    """Zdjęcie albo PDF w wiadomości; plik szyfrowany w katalogu danych: messages/<wątek>/<plik>.

    Zdjęcia są zapisywane po obróbce (obrót wg EXIF, bez metadanych, do 2000 px) z miniaturą <id>_t.jpg."""

    __tablename__ = "hr_message_files"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    message_id: Mapped[int] = mapped_column(
        ForeignKey("hr_messages.id", ondelete="CASCADE"), index=True, nullable=False
    )
    file_name: Mapped[str] = mapped_column(String(100), nullable=False)
    original_name: Mapped[str] = mapped_column(String(255), nullable=False)
    content_type: Mapped[str] = mapped_column(String(120), nullable=False)
    size: Mapped[int] = mapped_column(Integer, nullable=False)
    width: Mapped[int | None] = mapped_column(Integer)
    height: Mapped[int | None] = mapped_column(Integer)
    message: Mapped[HrMessage] = relationship(back_populates="files")


class WebauthnCredential(Base):
    """Klucz dostępu (Face ID / odcisk palca / PIN urządzenia) przypisany do konta."""

    __tablename__ = "webauthn_credentials"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    credential_id: Mapped[str] = mapped_column(String(400), unique=True, nullable=False)
    public_key: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    sign_count: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    name: Mapped[str] = mapped_column(String(100), default="Klucz dostępu", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class WebauthnChallenge(Base):
    """Krótkotrwałe wyzwanie WebAuthn (logowanie lub rejestracja klucza)."""

    __tablename__ = "webauthn_challenges"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    challenge: Mapped[str] = mapped_column(String(100), nullable=False)
    purpose: Mapped[str] = mapped_column(String(10), nullable=False)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class PushSubscription(Base):
    """Urządzenie użytkownika zapisane na powiadomienia push (Web Push)."""

    __tablename__ = "push_subscriptions"
    __table_args__ = (UniqueConstraint("user_id", "endpoint", name="uq_push_user_endpoint"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    endpoint: Mapped[str] = mapped_column(Text, index=True, nullable=False)
    p256dh: Mapped[str] = mapped_column(String(200), nullable=False)
    auth: Mapped[str] = mapped_column(String(100), nullable=False)
    user_agent: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    last_ok_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class UiTranslation(Base):
    """Zapamiętane tłumaczenie stałego tekstu aplikacji (klucz: język + skrót polskiego oryginału)."""

    __tablename__ = "ui_translations"

    lang: Mapped[str] = mapped_column(String(12), primary_key=True)
    source_hash: Mapped[str] = mapped_column(String(40), primary_key=True)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # polski oryginał (do ekranu „Tłumaczenia”; starsze wpisy uzupełniają się przy kolejnym użyciu)
    source: Mapped[str | None] = mapped_column(Text)
    # poprawka administratora – nie nadpisuje jej ani słownik, ani Google
    manual: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    updated_by_name: Mapped[str | None] = mapped_column(String(200))
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SiteInfo(Base):
    """Pomoc i prywatność (jeden wiersz, id=1): kontakt w sprawie aplikacji i informacja o przetwarzaniu
    danych.
    Treść wpisuje administrator; strona jest publiczna (widoczna także przed logowaniem)."""

    __tablename__ = "site_info"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    contact_name: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    contact_email: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    contact_phone: Mapped[str] = mapped_column(String(40), default="", nullable=False)
    contact_hours: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    privacy_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_by_name: Mapped[str | None] = mapped_column(String(200))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class AppError(Base):
    """Błąd aplikacji (API 5xx albo błąd w przeglądarce) – zgrupowany po „odcisku”, bez danych osobowych:
    adres jako szablon trasy, z treści wycięte ciągi cyfr i adresy e-mail. Wpisy starsze niż 30 dni są
    usuwane."""

    __tablename__ = "app_errors"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    fingerprint: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    source: Mapped[str] = mapped_column(String(8), nullable=False)  # api|browser
    kind: Mapped[str] = mapped_column(String(120), nullable=False)
    message: Mapped[str] = mapped_column(String(500), default="", nullable=False)
    path: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    status: Mapped[int | None] = mapped_column(Integer)
    role: Mapped[str | None] = mapped_column(String(20))
    count: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    first_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    last_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    # „Rozwiązany” – wpis zostaje w archiwum; gdy błąd wróci, wraca do bieżących (reopened)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_by: Mapped[str | None] = mapped_column(String(120))
    reopened: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class VoiceCall(Base):
    """Rozmowa głosowa w aplikacji (kadry → pracownik). Bez nagrania: kto, do kogo, kiedy, ile i notatka.

    status: ringing → completed (odebrana) / missed (nieodebrana w 30 s) / declined (odrzucona) / failed."""

    __tablename__ = "voice_calls"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True
    )
    staff_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    # rozmowa tekstowa z wpisem „Rozmowa głosowa · …” (ta, z której dzwoniono, albo ostatnia otwarta)
    thread_id: Mapped[int | None] = mapped_column(ForeignKey("hr_threads.id", ondelete="SET NULL"))
    status: Mapped[str] = mapped_column(String(12), default="ringing", nullable=False)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    note: Mapped[str | None] = mapped_column(String(2000))
    staff_user: Mapped["User | None"] = relationship(lazy="joined")
