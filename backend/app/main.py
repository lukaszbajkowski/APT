import logging

from fastapi import FastAPI
from sqlalchemy import text

from app import hardening
from app.config import get_settings
from app.deps import DbSession
from app.routers import (
    access_review,
    agency_portal,
    agency_reports,
    app_errors,
    app_updates,
    audit_log,
    auth,
    broadcasts,
    cards,
    competence,
    dashboard,
    data_link,
    dictionaries,
    documents,
    employees,
    hr_messages,
    i18n,
    imports,
    lifecycle,
    me,
    me_signatures,
    passkeys,
    permits,
    pilot,
    push,
    quality,
    recipient_lists,
    reports,
    retention,
    service_notices,
    signatures,
    site_info,
    system_status,
    training_import,
    trainings,
    translate,
    users,
    work_queue,
)
from app.routers import demo as demo_router
from app.routers import live as live_router

_settings = get_settings()
app = FastAPI(
    title="Identyfikacja pracowników APT",
    version="0.1.0",
    docs_url="/api/docs" if _settings.enable_docs else None,
    redoc_url=None,
    openapi_url="/api/openapi.json" if _settings.enable_docs else None,
)


hardening.install_log_filter()
app.middleware("http")(hardening.sign_rate_limit)


@app.middleware("http")
async def _record_server_errors(request, call_next):  # type: ignore[no-untyped-def]
    """Błędy 5xx z API do „Stan systemu → Błędy” – adres jako szablon trasy, bez parametrów i treści
    zapytania."""
    from starlette.concurrency import run_in_threadpool

    from app import errors

    def where() -> str:
        route = request.scope.get("route")
        return getattr(route, "path", None) or request.url.path

    try:
        response = await call_next(request)
    except Exception as exc:  # noqa: BLE001 – zapisujemy i oddajemy dalej (FastAPI zwróci 500)
        await run_in_threadpool(
            errors.record, "api", type(exc).__name__, str(exc), f"{request.method} {where()}", 500
        )
        raise
    if response.status_code >= 500 and request.url.path.startswith("/api/"):
        await run_in_threadpool(
            errors.record,
            "api",
            f"HTTP {response.status_code}",
            "",
            f"{request.method} {where()}",
            response.status_code,
        )
    return response


@app.on_event("startup")
def _check_secrets() -> None:
    """Ostrzeżenie w logach, gdy na serwerze klucz jest domyślny lub krótki (nie blokuje startu)."""
    s = get_settings()
    if s.cookie_secure and (s.secret_key == "dev-only-change-me" or len(s.secret_key) < 32):
        logging.getLogger("uvicorn.error").error(
            "APT_SECRET_KEY jest pusty, domyślny albo krótszy niż 32 znaki – ustaw długi losowy klucz w .env."
        )


@app.middleware("http")
async def _live_changed(request, call_next):  # type: ignore[no-untyped-def]
    """Po każdej udanej zmianie w wiadomościach – zdarzenie „msg” dla otwartych aplikacji."""
    response = await call_next(request)
    if (
        request.method in ("POST", "PUT", "PATCH", "DELETE")
        and response.status_code < 300
        and request.url.path.startswith(("/api/hr-messages", "/api/me/messages", "/api/broadcasts"))
    ):
        from app import live

        live.changed()
    return response


@app.middleware("http")
async def _demo_echo(request, call_next):  # type: ignore[no-untyped-def]
    """Piaskownica: po wiadomości lub komunikacie od kadr „pracownicy” po chwili odpisują i czytają."""
    response = await call_next(request)
    if (
        get_settings().demo
        and request.method == "POST"
        and response.status_code < 300
        and request.url.path.startswith(("/api/hr-messages", "/api/broadcasts"))
    ):
        from app import demo
        from app.db import SessionLocal

        demo.echo_later(SessionLocal)
    return response


@app.on_event("startup")
def _demo_start() -> None:
    """Tylko kontener piaskownicy (APT_DEMO=true): znacznik bazy, dane startowe, nocny reset."""
    if not get_settings().demo:
        return
    from app import demo
    from app.db import SessionLocal

    demo.start(SessionLocal)


@app.on_event("startup")
def _apply_planned_changes() -> None:
    """Zaległe zaplanowane zmiany (np. gdy serwer był wyłączony w nocy, gdy działa zadanie dzienne)."""
    from app import lifecycle
    from app.db import SessionLocal

    try:
        with SessionLocal() as db:
            lifecycle.apply_due_changes(db)
    except Exception:  # noqa: BLE001 – start aplikacji nie może zależeć od tego kroku (np. przed migracją)
        pass


app.include_router(demo_router.router)
app.include_router(app_errors.router)
app.include_router(auth.router)
app.include_router(passkeys.router)
app.include_router(me.router)
app.include_router(me_signatures.router)
app.include_router(data_link.staff_router)
app.include_router(data_link.public_router)
app.include_router(hr_messages.me_router)
app.include_router(hr_messages.staff_router)
app.include_router(live_router.router)
app.include_router(recipient_lists.router)
app.include_router(users.router)
app.include_router(dictionaries.router)
app.include_router(audit_log.router)
app.include_router(employees.router)
app.include_router(imports.router)
app.include_router(cards.router)
app.include_router(documents.router)
app.include_router(push.router)
app.include_router(i18n.router)
app.include_router(translate.router)
app.include_router(access_review.router)
app.include_router(permits.router)
app.include_router(system_status.router)
app.include_router(work_queue.router)
app.include_router(broadcasts.router)
app.include_router(broadcasts.me_router)
app.include_router(dashboard.router)
app.include_router(retention.router)
app.include_router(reports.router)
app.include_router(quality.router)
app.include_router(trainings.router)
app.include_router(competence.router)
app.include_router(lifecycle.router)
app.include_router(signatures.router)
app.include_router(training_import.router)
app.include_router(agency_reports.router)
app.include_router(agency_portal.router)
app.include_router(service_notices.router)
app.include_router(site_info.router)
app.include_router(pilot.router)
app.include_router(app_updates.router)


@app.get("/api/health", tags=["system"])
def health(db: DbSession) -> dict[str, str]:
    db.execute(text("SELECT 1"))
    return {"status": "ok"}
