from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any, Literal, cast

import yaml
from fastapi import APIRouter, Request
from jsonschema import Draft202012Validator
from jsonschema.exceptions import ValidationError
from pydantic import BaseModel, ConfigDict, Field

Locale = Literal["id", "en"]
Role = Literal["herald", "timekeeper", "concierge", "promoter", "archivist", "roster"]
CrewKind = Literal["series", "program"]


class CrewConfigError(Exception):
    def __init__(self, paths: Sequence[str]) -> None:
        self.paths = sorted(set(paths))
        super().__init__(f"invalid crew configuration: {', '.join(self.paths)}")


class TimelineConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    unit: Literal[1, 5, 10, 15]
    compress_min: float


class ReminderConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    template: str
    before_minutes: int


class PluginConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    config: dict[str, Any] = Field(default_factory=dict)


class ConciergeConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    docs: list[str]
    faq: str | None = None
    neutral: bool = False


class PromoterConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    cadence: Literal["weekly", "per_occurrence", "per_phase"]
    approval: Literal[True]


class CrewDescription(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    displayName: str
    kind: CrewKind
    default_locale: Locale
    locales: list[Locale]
    roles: list[Role]
    plugins: list[PluginConfig]


class Crew(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    displayName: str
    kind: CrewKind
    timezone: str = "Asia/Makassar"
    default_locale: Locale
    locales: list[Locale]
    roles: list[Role]
    timeline: TimelineConfig
    reminders: list[ReminderConfig]
    plugins: list[PluginConfig]
    concierge: ConciergeConfig | None = None
    promoter: PromoterConfig | None = None
    root: Path = Field(exclude=True)

    def description(self) -> CrewDescription:
        return CrewDescription.model_validate(
            self.model_dump(
                include={
                    "name",
                    "displayName",
                    "kind",
                    "default_locale",
                    "locales",
                    "roles",
                    "plugins",
                }
            )
        )


class CrewLoader:
    def __init__(self, schema_path: Path | None = None) -> None:
        self.schema_path = schema_path

    def load(self, crew_dir: Path) -> Crew:
        root = crew_dir.resolve()
        config = _read_mapping(root / "crew.yaml", "crew.yaml", yaml.safe_load)
        manifest = _read_mapping(root / "app.json", "app.json", json.loads)
        schema_path = self.schema_path or _find_schema(root)
        schema = _read_mapping(schema_path, "docs/crew.schema.json", json.loads)

        paths = _schema_error_paths(config, schema)
        paths.extend(_identity_error_paths(config, manifest, root))
        paths.extend(_concierge_path_errors(config, root))
        paths.extend(_plugin_id_errors(config))
        paths.extend(_default_locale_errors(config))
        if paths:
            raise CrewConfigError(paths)

        return Crew.model_validate({**config, "root": root})


router = APIRouter()


@router.get("/crew", response_model=CrewDescription)
def get_crew(request: Request) -> CrewDescription:
    crew = getattr(request.app.state, "crew", None)
    if not isinstance(crew, Crew):
        raise RuntimeError("crew is not loaded")
    return crew.description()


def _read_mapping(
    path: Path,
    label: str,
    parser: Any,
) -> dict[str, Any]:
    try:
        value = parser(path.read_text(encoding="utf-8"))
    except (OSError, ValueError, yaml.YAMLError) as exc:
        raise CrewConfigError([label]) from exc
    if not isinstance(value, dict):
        raise CrewConfigError([label])
    return cast(dict[str, Any], value)


def _find_schema(crew_root: Path) -> Path:
    candidates = [
        *(ancestor / "docs" / "crew.schema.json" for ancestor in (crew_root, *crew_root.parents)),
        Path(__file__).resolve().parents[3] / "docs" / "crew.schema.json",
    ]
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    raise CrewConfigError(["docs/crew.schema.json"])


def _schema_error_paths(
    config: dict[str, Any], schema: dict[str, Any]
) -> list[str]:
    validator = Draft202012Validator(schema)
    paths: list[str] = []
    for error in validator.iter_errors(config):
        paths.extend(_validation_error_paths(error))
    return paths


def _validation_error_paths(error: ValidationError) -> list[str]:
    base_parts = list(error.absolute_path)
    if error.validator == "required" and isinstance(error.instance, Mapping):
        required = cast(Sequence[object], error.validator_value)
        missing = [item for item in required if item not in error.instance]
        return [_format_path([*base_parts, item]) for item in missing]
    if error.validator == "additionalProperties" and isinstance(error.instance, Mapping):
        properties = error.schema.get("properties", {})
        if isinstance(properties, Mapping):
            extras = [key for key in error.instance if key not in properties]
            return [_format_path([*base_parts, key]) for key in extras]
    return [_format_path(base_parts)]


def _format_path(parts: Sequence[object]) -> str:
    if not parts:
        return "$"
    path = ""
    for part in parts:
        if isinstance(part, int):
            path += f"[{part}]"
        elif path:
            path += f".{part}"
        else:
            path = str(part)
    return path


def _identity_error_paths(
    config: Mapping[str, Any], manifest: Mapping[str, Any], root: Path
) -> list[str]:
    paths: list[str] = []
    name = config.get("name")
    if name != manifest.get("name") or name != root.name:
        paths.append("name")
    if config.get("displayName") != manifest.get("displayName"):
        paths.append("displayName")
    return paths


def _concierge_path_errors(config: Mapping[str, Any], root: Path) -> list[str]:
    concierge = config.get("concierge")
    if not isinstance(concierge, Mapping):
        return []

    entries: list[tuple[str, object]] = []
    docs = concierge.get("docs")
    if isinstance(docs, list):
        entries.extend((f"concierge.docs[{index}]", value) for index, value in enumerate(docs))
    if "faq" in concierge:
        entries.append(("concierge.faq", concierge.get("faq")))

    errors: list[str] = []
    for path, value in entries:
        if not isinstance(value, str):
            continue
        resolved = (root / value).resolve()
        if not resolved.is_relative_to(root) or not resolved.exists():
            errors.append(path)
    return errors


def _plugin_id_errors(config: Mapping[str, Any]) -> list[str]:
    plugins = config.get("plugins")
    if not isinstance(plugins, list):
        return []

    first_index: dict[str, int] = {}
    errors: list[str] = []
    for index, plugin in enumerate(plugins):
        if not isinstance(plugin, Mapping) or not isinstance(plugin.get("id"), str):
            continue
        plugin_id = cast(str, plugin["id"])
        previous = first_index.get(plugin_id)
        if previous is None:
            first_index[plugin_id] = index
            continue
        errors.extend((f"plugins[{previous}].id", f"plugins[{index}].id"))
    return errors


def _default_locale_errors(config: Mapping[str, Any]) -> list[str]:
    locales = config.get("locales")
    default_locale = config.get("default_locale")
    if isinstance(locales, list) and default_locale not in locales:
        return ["default_locale"]
    return []
