from __future__ import annotations

import asyncio
from dataclasses import replace
from pathlib import Path

from fastapi.testclient import TestClient

from invisible_crew.app import Deps, create_app
from invisible_crew.crew import CrewLoader
from invisible_crew.scheduler import ManualScheduler
from invisible_crew.seed import seed_crew
from invisible_crew.store import SqliteStore

ROOT = Path(__file__).resolve().parents[2]


def test_get_roster_returns_windowed_assignments_and_whole_series_counts(
    deps: Deps,
    tmp_path: Path,
) -> None:
    data_dir = tmp_path / "data"
    asyncio.run(seed_crew("study-crew", data_dir=data_dir))
    store = SqliteStore.from_data_dir(data_dir)
    crew = CrewLoader().load(ROOT / "apps" / "study-crew")
    api_deps = replace(
        deps,
        crew=crew,
        store=store,
        scheduler=ManualScheduler(store),
    )
    try:
        with TestClient(create_app(api_deps)) as client:
            response = client.get(
                "/api/series/kelas-web-dasar/roster"
                "?from=2027-01-20&to=2027-01-31"
            )

        assert response.status_code == 200
        body = response.json()
        assert body["role"] == "mentor"
        assert [item["date"] for item in body["assignments"]] == [
            "2027-01-23",
            "2027-01-30",
        ]
        assert body["counts"] == {
            "m-putu": 2,
            "m-made": 2,
            "m-rizky": 1,
            "m-nadia": 1,
        }
        assert body["balanced"] is True
        assert body["members"][0]["unavailable"] == ["2027-01-23"]
    finally:
        store.close()


def test_get_roster_is_empty_before_roster_is_set(client: TestClient) -> None:
    response = client.get("/api/series/missing/roster")
    assert response.status_code == 404
