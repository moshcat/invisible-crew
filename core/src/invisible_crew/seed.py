from __future__ import annotations

import asyncio
import os
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Annotated, Literal, TypeAlias

import yaml
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from invisible_crew.agent import FakeAgentGateway
from invisible_crew.clock import Clock, SystemClock
from invisible_crew.crew import Crew, CrewLoader
from invisible_crew.models.program import Program
from invisible_crew.models.roster import Member, Roster
from invisible_crew.models.series import SeriesDef, SeriesException, Slug
from invisible_crew.program_service import ProgramFile, ProgramService
from invisible_crew.roster import assign
from invisible_crew.schedule import expand
from invisible_crew.series_service import SeriesService
from invisible_crew.store import SqliteStore

_REPO_ROOT = Path(__file__).resolve().parents[3]


class SeedError(ValueError):
    pass


class _RosterSeed(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: str = Field(min_length=1, max_length=40)
    source_file: str | None = None
    members: list[Member] = Field(min_length=1, max_length=100)


class _SeriesSeed(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["series"]
    slug: Slug
    source_files: list[str] = Field(min_length=1)
    series: SeriesDef
    exceptions: list[SeriesException] = Field(default_factory=list)
    roster: _RosterSeed | None = None


class _ProgramSourceFile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    path: str = Field(min_length=1)
    content_type: str = Field(min_length=1)


class _ProgramSeed(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["program"]
    slug: Slug
    source_files: list[_ProgramSourceFile] = Field(min_length=1)
    fixture: str = Field(min_length=1)


_SeedManifest: TypeAlias = Annotated[
    _SeriesSeed | _ProgramSeed,
    Field(discriminator="kind"),
]
_SEED_ADAPTER = TypeAdapter(_SeedManifest)


@dataclass(frozen=True, slots=True)
class _ConfiguredClock:
    value: datetime

    def now(self) -> datetime:
        return self.value


async def seed_crew(
    crew_name: str,
    *,
    apps_root: Path = _REPO_ROOT / "apps",
    samples_root: Path = _REPO_ROOT / "samples",
    data_dir: Path | None = None,
    clock: Clock | None = None,
) -> list[str]:
    del samples_root
    available = _available_crews(apps_root)
    if crew_name not in available:
        raise SeedError(
            f"unknown crew {crew_name!r}; available crews: {', '.join(available)}"
        )

    app_root = apps_root / crew_name
    crew = CrewLoader().load(app_root)
    manifest = _load_manifest(app_root / "seed.yaml")
    if manifest.kind != crew.kind:
        raise SeedError(
            f"seed kind {manifest.kind!r} does not match crew kind {crew.kind!r}"
        )

    selected_clock = clock or _configured_clock()
    store = SqliteStore.from_data_dir(data_dir)
    try:
        if isinstance(manifest, _SeriesSeed):
            _seed_series(store, crew, app_root, manifest, selected_clock)
        else:
            await _seed_program(store, crew, app_root, manifest)
        return [manifest.slug]
    finally:
        store.close()


def _load_manifest(path: Path) -> _SeedManifest:
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
        return _SEED_ADAPTER.validate_python(raw)
    except OSError as error:
        raise SeedError(f"could not read seed manifest: {path}") from error
    except (ValidationError, yaml.YAMLError) as error:
        raise SeedError(f"invalid seed manifest: {path}") from error


def _seed_series(
    store: SqliteStore,
    crew: Crew,
    app_root: Path,
    manifest: _SeriesSeed,
    clock: Clock,
) -> None:
    if manifest.series.slug != manifest.slug:
        raise SeedError("series slug must match seed slug")
    _read_sources(app_root, manifest.source_files)

    service = SeriesService(store, crew, clock)
    if store.fetch_one(
        "SELECT 1 FROM events WHERE slug = ?", (manifest.slug,)
    ) is None:
        service.confirm_create(manifest.series)

    for exception in manifest.exceptions:
        if store.fetch_one(
            "SELECT 1 FROM exceptions WHERE slug = ? AND date = ?",
            (manifest.slug, exception.date.isoformat()),
        ) is None:
            service.confirm_exception(manifest.slug, exception)

    roster_seed = manifest.roster
    if roster_seed is None:
        return
    if roster_seed.source_file is not None:
        _read_source(app_root, roster_seed.source_file)
    if store.fetch_one(
        "SELECT 1 FROM roster WHERE slug = ?", (manifest.slug,)
    ) is not None:
        return

    roster = Roster(role=roster_seed.role, members=roster_seed.members)
    occurrences = expand(manifest.series, manifest.exceptions)
    assignments = assign(
        roster.members,
        [occurrence.date for occurrence in occurrences],
        [member.id for member in roster.members],
    )
    with store.transaction() as connection:
        connection.execute(
            "INSERT INTO roster(slug, json) VALUES (?, ?)",
            (manifest.slug, roster.model_dump_json()),
        )
        connection.executemany(
            "INSERT INTO assignments(slug, date, member_id, swapped) "
            "VALUES (?, ?, ?, ?)",
            [
                (
                    manifest.slug,
                    assignment.date.isoformat(),
                    assignment.member_id,
                    int(assignment.swapped),
                )
                for assignment in assignments
            ],
        )


async def _seed_program(
    store: SqliteStore,
    crew: Crew,
    app_root: Path,
    manifest: _ProgramSeed,
) -> None:
    existing = store.fetch_one(
        "SELECT status, revision FROM events WHERE slug = ? AND kind = 'program'",
        (manifest.slug,),
    )
    if existing is not None and existing["status"] == "confirmed":
        return

    files = [
        ProgramFile(
            filename=Path(source.path).name,
            content_type=source.content_type,
            content=_read_source(app_root, source.path),
        )
        for source in manifest.source_files
    ]
    fixture_key = "+".join(file.filename for file in files)
    fake = FakeAgentGateway()
    fake.add_response(
        "program-builder",
        fixture_key,
        _read_source(app_root, manifest.fixture).decode("utf-8"),
    )
    service = ProgramService(store, crew, fake)
    if existing is None:
        program = await service.create(
            manifest.slug,
            files,
            timezone=crew.timezone,
        )
    else:
        row = store.fetch_one(
            "SELECT json FROM events WHERE slug = ?", (manifest.slug,)
        )
        if row is None:
            raise RuntimeError("program disappeared during seed")
        program = Program.model_validate_json(row["json"])
    service.confirm(program.slug, program.revision)


def _read_sources(app_root: Path, paths: Sequence[str]) -> None:
    for path in paths:
        _read_source(app_root, path)


def _read_source(app_root: Path, path: str) -> bytes:
    try:
        return (app_root / path).read_bytes()
    except OSError as error:
        raise SeedError(f"could not read seed source: {path}") from error


def _configured_clock() -> Clock:
    configured = os.environ.get("DEMO_NOW")
    if configured is None:
        return SystemClock()
    try:
        value = datetime.fromisoformat(configured.strip())
    except ValueError as error:
        raise SeedError("DEMO_NOW must be an ISO 8601 datetime with offset") from error
    if value.utcoffset() is None:
        raise SeedError("DEMO_NOW must be an ISO 8601 datetime with offset")
    return _ConfiguredClock(value)


def _available_crews(apps_root: Path) -> list[str]:
    if not apps_root.is_dir():
        return []
    return sorted(path.name for path in apps_root.iterdir() if path.is_dir())


def main(argv: Sequence[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if len(args) != 2 or args[0] != "seed":
        print("usage: python -m invisible_crew seed <crew>", file=sys.stderr)
        return 2
    data_dir_value = os.environ.get("DATA_DIR")
    data_dir = None if data_dir_value is None else Path(data_dir_value)
    try:
        slugs = asyncio.run(seed_crew(args[1], data_dir=data_dir))
    except (SeedError, OSError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print("loaded: " + ", ".join(slugs))
    return 0
