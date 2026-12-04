from __future__ import annotations

import json
import re
import shutil
import tempfile
from pathlib import Path
from typing import Any, cast

import yaml

from invisible_crew.crew import CrewConfigError, CrewLoader

_NAME_PATTERN = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
_MAX_NAME_LENGTH = 64


class ScaffoldError(ValueError):
    pass


def find_repository_root(start: Path | None = None) -> Path:
    """Find a source checkout containing the scaffold inputs."""
    search_starts = (
        [start]
        if start is not None
        else [Path.cwd(), Path(__file__).resolve()]
    )

    visited: set[Path] = set()
    for search_start in search_starts:
        current = search_start.resolve()
        if current.is_file():
            current = current.parent
        for candidate in (current, *current.parents):
            if candidate in visited:
                continue
            visited.add(candidate)
            if _is_repository_root(candidate):
                return candidate
    raise ScaffoldError(
        "repository root not found; expected apps/, starter/, and docs/crew.schema.json"
    )


def create_crew(name: str, *, repository_root: Path | None = None) -> Path:
    """Create and validate a crew from the repository starter."""
    _validate_name(name)
    root = find_repository_root(repository_root)
    apps_root = root / "apps"
    starter_root = root / "starter"
    schema_path = root / "docs" / "crew.schema.json"
    destination = apps_root / name

    if destination.exists() or destination.is_symlink():
        raise ScaffoldError(f"crew already exists: {destination}")

    try:
        staging_parent = Path(
            tempfile.mkdtemp(prefix=f".{name}-", dir=apps_root)
        )
    except OSError as error:
        raise ScaffoldError(f"could not create crew {name!r}: {error}") from error

    staged_destination = staging_parent / name
    try:
        shutil.copytree(starter_root, staged_destination)
        _rewrite_identity(staged_destination, name, _display_name(name))
        CrewLoader(schema_path=schema_path).load(staged_destination)
        if destination.exists() or destination.is_symlink():
            raise ScaffoldError(f"crew already exists: {destination}")
        staged_destination.rename(destination)
    except ScaffoldError:
        raise
    except CrewConfigError as error:
        raise ScaffoldError(str(error)) from error
    except (OSError, ValueError, yaml.YAMLError) as error:
        raise ScaffoldError(f"could not create crew {name!r}: {error}") from error
    finally:
        shutil.rmtree(staging_parent, ignore_errors=True)

    return destination


def _is_repository_root(path: Path) -> bool:
    return (
        (path / "apps").is_dir()
        and (path / "starter").is_dir()
        and (path / "docs" / "crew.schema.json").is_file()
    )


def _validate_name(name: str) -> None:
    if len(name) > _MAX_NAME_LENGTH or _NAME_PATTERN.fullmatch(name) is None:
        raise ScaffoldError(
            "crew name must be kebab-case using lowercase letters and digits, "
            f"with at most {_MAX_NAME_LENGTH} characters"
        )


def _display_name(name: str) -> str:
    return name.replace("-", " ").title()


def _rewrite_identity(crew_dir: Path, name: str, display_name: str) -> None:
    manifest_path = crew_dir / "app.json"
    config_path = crew_dir / "crew.yaml"
    manifest = _read_json_mapping(manifest_path)

    manifest["name"] = name
    manifest["displayName"] = display_name

    manifest_path.write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    _rewrite_yaml_identity(config_path, name, display_name)


def _rewrite_yaml_identity(path: Path, name: str, display_name: str) -> None:
    text = path.read_text(encoding="utf-8")
    value = yaml.safe_load(text)
    if not isinstance(value, dict):
        raise ScaffoldError(f"{path.name} must contain a mapping")

    for key, replacement in (("name", name), ("displayName", display_name)):
        text, count = re.subn(
            rf"(?m)^{re.escape(key)}:[^\r\n]*$",
            f"{key}: {replacement}",
            text,
        )
        if count != 1:
            raise ScaffoldError(f"{path.name} must contain one top-level {key} field")
    path.write_text(text, encoding="utf-8")


def _read_json_mapping(path: Path) -> dict[str, Any]:
    value = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(value, dict):
        raise ScaffoldError(f"{path.name} must contain an object")
    return cast(dict[str, Any], value)
