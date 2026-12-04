from __future__ import annotations

from dataclasses import dataclass

from fastapi import FastAPI

from invisible_crew.auth import ProxySignatureGuard
from invisible_crew.clock import Clock, OffsetClock, SystemClock
from invisible_crew.config import Settings
from invisible_crew.crew import Crew, CrewLoader, router as crew_router
from invisible_crew.delay_service import router as delay_router
from invisible_crew.errors import register_error_handlers
from invisible_crew.locale import LocaleMiddleware
from invisible_crew.series_service import router as series_router
from invisible_crew.store import SqliteStore, Store
from invisible_crew.timeline_service import router as timeline_router


@dataclass(frozen=True, slots=True)
class Deps:
    settings: Settings
    crew: Crew
    clock: Clock
    store: Store
    agent: object
    memory: object
    renderer: object
    scheduler: object


@dataclass(frozen=True, slots=True)
class _PendingPort:
    name: str


def create_app(deps: Deps) -> FastAPI:
    application = FastAPI(title="invisible-crew")
    application.state.deps = deps
    application.state.crew = deps.crew
    application.add_middleware(ProxySignatureGuard)
    application.add_middleware(LocaleMiddleware, crew=deps.crew)
    register_error_handlers(application)
    application.include_router(crew_router, prefix="/api")
    application.include_router(series_router, prefix="/api")
    application.include_router(timeline_router, prefix="/api")
    application.include_router(delay_router, prefix="/api")

    @application.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    return application


def build_default_deps() -> Deps:
    settings = Settings.load()
    if settings.crew_dir is None:
        raise SystemExit("CREW_DIR: missing or empty")

    crew = CrewLoader().load(settings.crew_dir)
    store = SqliteStore.from_data_dir(settings.data_dir)
    clock: Clock
    if settings.demo_now is None:
        clock = SystemClock()
    else:
        clock = OffsetClock(settings.demo_now)
    return Deps(
        settings=settings,
        crew=crew,
        clock=clock,
        store=store,
        agent=_PendingPort("agent"),
        memory=_PendingPort("memory"),
        renderer=_PendingPort("renderer"),
        scheduler=_PendingPort("scheduler"),
    )


app = create_app(build_default_deps())
