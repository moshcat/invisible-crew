from dataclasses import dataclass

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

from invisible_crew.errors import ApiError, register_error_handlers
from invisible_crew.locale import LocaleMiddleware, resolve_locale


@dataclass(frozen=True)
class CrewLocales:
    default_locale: str
    locales: tuple[str, ...]


CREW = CrewLocales(default_locale="id", locales=("id", "en"))


@pytest.mark.parametrize(
    ("header", "expected"),
    [
        ("en", "en"),
        ("en-US", "en"),
        ("fr, en", "en"),
        ("en;q=0.4, id;q=0.9", "id"),
        ("fr;q=0.9, en;q=0.5", "en"),
        ("fr, en;q=0.8, id;q=0.8", "en"),
    ],
)
def test_resolve_locale_selects_supported_language(
    header: str, expected: str
) -> None:
    assert resolve_locale(header, CREW) == expected


@pytest.mark.parametrize(
    "header",
    [None, "", "fr", "*", "en;q=0", "en;q=invalid", "en;q=2"],
)
def test_resolve_locale_falls_back_to_crew_default(header: str | None) -> None:
    assert resolve_locale(header, CREW) == "id"


def _client() -> TestClient:
    app = FastAPI()
    register_error_handlers(app)
    app.add_middleware(LocaleMiddleware, crew=CREW)

    @app.get("/locale")
    def locale(request: Request) -> dict[str, str]:
        return {"locale": request.state.locale}

    @app.get("/error")
    def error() -> None:
        raise ApiError(404, "not_found")

    @app.get("/crash")
    def crash() -> None:
        raise RuntimeError("private text")

    return TestClient(app, raise_server_exceptions=False)


def test_locale_middleware_sets_request_state_and_response_header() -> None:
    response = _client().get("/locale", headers={"Accept-Language": "en-US"})

    assert response.status_code == 200
    assert response.json() == {"locale": "en"}
    assert response.headers["content-language"] == "en"


def test_locale_middleware_sets_header_on_api_error() -> None:
    response = _client().get("/error", headers={"Accept-Language": "en"})

    assert response.status_code == 404
    assert response.headers["content-language"] == "en"


def test_locale_middleware_sets_header_on_unhandled_error() -> None:
    response = _client().get("/crash", headers={"Accept-Language": "en"})

    assert response.status_code == 500
    assert response.headers["content-language"] == "en"
    assert response.json() == {"error": {"code": "internal_error"}}
