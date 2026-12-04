"""Authentication and crew capability guards.

Proxy signature verification is intentionally disabled because ``docs/spike.md``
leaves ``verify_proxy_request`` parameters, failure behavior, and FastAPI body
handling unverified. Direct requests remain accepted, and ``/health`` remains
outside proxy verification.
"""

from __future__ import annotations

import hmac
from collections.abc import Callable

from fastapi import Request
from starlette.types import ASGIApp, Receive, Scope, Send

from invisible_crew.crew import Crew, CrewKind, Role
from invisible_crew.errors import ApiError


class OrganizerGuard:
    def __init__(self, organizer_token: str) -> None:
        self._organizer_token = organizer_token.encode("utf-8")

    def __call__(self, request: Request) -> None:
        supplied_token = request.headers.get("X-Organizer-Token")
        if supplied_token is None:
            raise ApiError(401, "organizer_token_required")
        if not hmac.compare_digest(
            supplied_token.encode("utf-8"), self._organizer_token
        ):
            raise ApiError(403, "organizer_token_invalid")


def require_role(role: Role) -> Callable[[Request], None]:
    def guard(request: Request) -> None:
        crew = _request_crew(request)
        if role not in crew.roles:
            raise ApiError(404, "not_found")

    return guard


def require_kind(kind: CrewKind) -> Callable[[Request], None]:
    def guard(request: Request) -> None:
        crew = _request_crew(request)
        if crew.kind != kind:
            raise ApiError(409, "kind_not_supported", {"kind": crew.kind})

    return guard


class ProxySignatureGuard:
    """Pass requests through while proxy verification remains unverified."""

    enabled: bool = False

    def __init__(self, app: ASGIApp) -> None:
        self._app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope.get("path") == "/health":
            await self._app(scope, receive, send)
            return
        await self._app(scope, receive, send)


def _request_crew(request: Request) -> Crew:
    crew = getattr(request.app.state, "crew", None)
    if not isinstance(crew, Crew):
        raise RuntimeError("crew is not loaded")
    return crew
