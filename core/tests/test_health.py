from dataclasses import replace

from fastapi.testclient import TestClient

from invisible_crew.app import Deps, create_app


def test_health(client: TestClient) -> None:
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_cors_allows_configured_browser_headers(deps: Deps) -> None:
    origin = "http://localhost:5173"
    cors_deps = replace(
        deps,
        settings=replace(deps.settings, cors_origins=(origin,)),
    )
    with TestClient(create_app(cors_deps)) as client:
        preflight = client.options(
            "/api/events/example/ask",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": (
                    "Content-Type, Accept-Language, X-Organizer-Token"
                ),
            },
        )
        response = client.get("/api/crew", headers={"Origin": origin})

    assert preflight.status_code == 200
    assert preflight.headers["Access-Control-Allow-Origin"] == origin
    allowed_headers = preflight.headers["Access-Control-Allow-Headers"].lower()
    assert "content-type" in allowed_headers
    assert "accept-language" in allowed_headers
    assert "x-organizer-token" in allowed_headers
    assert response.headers["Access-Control-Expose-Headers"] == "Content-Language"
