from __future__ import annotations

from collections.abc import Sequence
from typing import Protocol

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send


class LocaleConfig(Protocol):
    default_locale: str
    locales: Sequence[str]


def resolve_locale(accept_language: str | None, crew: LocaleConfig) -> str:
    supported = {locale.lower(): locale for locale in crew.locales}
    candidates = _parse_accept_language(accept_language)
    for tag, _quality, _position in sorted(
        candidates, key=lambda item: (-item[1], item[2])
    ):
        primary = tag.split("-", 1)[0].lower()
        if primary in supported:
            return supported[primary]
    return crew.default_locale


class LocaleMiddleware:
    def __init__(self, app: ASGIApp, crew: LocaleConfig) -> None:
        self.app = app
        self.crew = crew

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = Headers(scope=scope)
        locale = resolve_locale(headers.get("accept-language"), self.crew)
        scope.setdefault("state", {})["locale"] = locale

        async def send_with_locale(message: Message) -> None:
            if message["type"] == "http.response.start":
                response_headers = MutableHeaders(scope=message)
                effective_locale = scope.get("state", {}).get("locale", locale)
                response_headers["Content-Language"] = str(effective_locale)
            await send(message)

        await self.app(scope, receive, send_with_locale)


def _parse_accept_language(header: str | None) -> list[tuple[str, float, int]]:
    if header is None:
        return []

    parsed: list[tuple[str, float, int]] = []
    for position, raw_item in enumerate(header.split(",")):
        parts = [part.strip() for part in raw_item.split(";")]
        tag = parts[0]
        if not tag or tag == "*":
            continue

        quality = 1.0
        invalid = False
        for parameter in parts[1:]:
            name, separator, value = parameter.partition("=")
            if separator and name.strip().lower() == "q":
                try:
                    quality = float(value.strip())
                except ValueError:
                    invalid = True
                if not 0.0 <= quality <= 1.0:
                    invalid = True
                break
        if not invalid and quality > 0.0:
            parsed.append((tag, quality, position))
    return parsed
