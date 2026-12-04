from __future__ import annotations

from pathlib import Path

from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from invisible_crew.auth import (
    OrganizerGuard,
    ProxySignatureGuard,
    require_kind,
    require_role,
)
from invisible_crew.crew import CrewKind, CrewLoader, Role
from invisible_crew.errors import register_error_handlers

ROOT = Path(__file__).resolve().parents[2]
STUDY_CREW = ROOT / "apps" / "study-crew"
ORGANIZER_TOKEN = "expected-organizer-token"


def _client(
    *,
    roles: list[Role] | None = None,
    kind: CrewKind = "series",
) -> TestClient:
    crew = CrewLoader().load(STUDY_CREW)
    crew = crew.model_copy(
        update={
            "kind": kind,
            "roles": crew.roles if roles is None else roles,
        }
    )
    test_app = FastAPI()
    test_app.add_middleware(ProxySignatureGuard)
    test_app.state.crew = crew
    register_error_handlers(test_app)

    @test_app.get(
        "/api/organizer",
        dependencies=[Depends(OrganizerGuard(ORGANIZER_TOKEN))],
    )
    def organizer_endpoint() -> dict[str, bool]:
        return {"ok": True}

    @test_app.get(
        "/api/promos",
        dependencies=[Depends(require_role("promoter"))],
    )
    def promoter_endpoint() -> dict[str, bool]:
        return {"ok": True}

    @test_app.get(
        "/api/programs",
        dependencies=[Depends(require_kind("program"))],
    )
    def program_endpoint() -> dict[str, bool]:
        return {"ok": True}

    @test_app.get("/api/public")
    def public_endpoint() -> dict[str, bool]:
        return {"ok": True}

    @test_app.get("/health")
    def health_endpoint() -> dict[str, str]:
        return {"status": "ok"}

    return TestClient(test_app)


def test_organizer_guard_requires_header() -> None:
    response = _client().get("/api/organizer")

    assert response.status_code == 401
    assert response.json() == {"error": {"code": "organizer_token_required"}}


def test_organizer_guard_rejects_wrong_token() -> None:
    response = _client().get(
        "/api/organizer",
        headers={"X-Organizer-Token": "wrong-token"},
    )

    assert response.status_code == 403
    assert response.json() == {"error": {"code": "organizer_token_invalid"}}


def test_organizer_guard_treats_empty_token_as_invalid() -> None:
    response = _client().get(
        "/api/organizer",
        headers={"X-Organizer-Token": ""},
    )

    assert response.status_code == 403
    assert response.json() == {"error": {"code": "organizer_token_invalid"}}


def test_organizer_guard_accepts_matching_token() -> None:
    response = _client().get(
        "/api/organizer",
        headers={"X-Organizer-Token": ORGANIZER_TOKEN},
    )

    assert response.status_code == 200
    assert response.json() == {"ok": True}


def test_require_role_hides_disabled_role() -> None:
    response = _client(roles=["herald"]).get("/api/promos")

    assert response.status_code == 404
    assert response.json() == {"error": {"code": "not_found"}}


def test_require_role_accepts_enabled_role() -> None:
    response = _client(roles=["promoter"]).get("/api/promos")

    assert response.status_code == 200
    assert response.json() == {"ok": True}


def test_require_kind_reports_actual_unsupported_kind() -> None:
    response = _client(kind="series").get("/api/programs")

    assert response.status_code == 409
    assert response.json() == {
        "error": {"code": "kind_not_supported", "details": {"kind": "series"}}
    }


def test_require_kind_accepts_supported_kind() -> None:
    response = _client(kind="program").get("/api/programs")

    assert response.status_code == 200
    assert response.json() == {"ok": True}


def test_disabled_proxy_guard_allows_direct_requests_and_health() -> None:
    client = _client()

    assert ProxySignatureGuard.enabled is False
    assert client.get("/api/public").status_code == 200
    assert client.get("/health").json() == {"status": "ok"}
