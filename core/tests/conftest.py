from __future__ import annotations

import atexit
import os
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
_TEST_DATA_DIR = TemporaryDirectory(prefix="invisible-crew-tests-")
atexit.register(_TEST_DATA_DIR.cleanup)
os.environ["ORGANIZER_TOKEN"] = "test-organizer-token"
os.environ["CREW_DIR"] = str(ROOT / "apps" / "study-crew")
os.environ["DATA_DIR"] = _TEST_DATA_DIR.name
os.environ.pop("KIROCREW_HOME", None)
os.environ.pop("KIROCREW_APP_NAME", None)

from invisible_crew.app import Deps, create_app
from invisible_crew.config import Settings
from invisible_crew.crew import CrewLoader
from invisible_crew.store import SqliteStore


@dataclass(slots=True)
class FakeClock:
    current: datetime

    def now(self) -> datetime:
        return self.current


@dataclass(slots=True)
class FakeAgentGateway:
    responses: dict[tuple[str, str], str] = field(default_factory=dict)


@pytest.fixture
def fake_clock() -> FakeClock:
    return FakeClock(datetime(2027, 1, 1, 9, 0, tzinfo=timezone.utc))


@pytest.fixture
def in_memory_store() -> Iterator[SqliteStore]:
    store = SqliteStore(":memory:")
    try:
        yield store
    finally:
        store.close()


@pytest.fixture
def store(in_memory_store: SqliteStore) -> SqliteStore:
    return in_memory_store


@pytest.fixture
def fake_agent() -> FakeAgentGateway:
    return FakeAgentGateway()


@pytest.fixture
def deps(
    fake_clock: FakeClock,
    store: SqliteStore,
    fake_agent: FakeAgentGateway,
) -> Deps:
    crew_dir = ROOT / "apps" / "study-crew"
    return Deps(
        settings=Settings(
            organizer_token="test-organizer-token",
            demo_now=None,
            data_dir=None,
            crew_dir=crew_dir,
        ),
        crew=CrewLoader().load(crew_dir),
        clock=fake_clock,
        store=store,
        agent=fake_agent,
        memory=object(),
        renderer=object(),
        scheduler=object(),
    )


@pytest.fixture
def client(deps: Deps) -> Iterator[TestClient]:
    with TestClient(create_app(deps)) as test_client:
        yield test_client
