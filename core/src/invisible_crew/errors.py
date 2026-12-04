from __future__ import annotations

import logging
import traceback
from collections.abc import Mapping
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

CODES: dict[str, int] = {
    "validation_failed": 422,
    "organizer_token_required": 401,
    "organizer_token_invalid": 403,
    "not_found": 404,
    "kind_not_supported": 409,
    "slug_taken": 409,
    "not_an_occurrence": 422,
    "exception_conflict": 409,
    "file_required": 422,
    "too_many_files": 422,
    "file_type_unsupported": 415,
    "file_too_large": 413,
    "parse_failed": 422,
    "agent_unavailable": 503,
    "revision_mismatch": 409,
    "program_already_confirmed": 409,
    "program_not_confirmed": 409,
    "no_event_today": 409,
    "event_ended": 409,
    "no_pending_delay": 409,
    "delay_preview_stale": 409,
    "checkin_code_invalid": 403,
    "checkin_closed": 409,
    "roster_empty": 409,
    "swap_invalid": 422,
    "member_unavailable": 422,
    "question_already_answered": 409,
    "promo_not_ready": 409,
    "rate_limited": 429,
    "internal_error": 500,
}

_FIELD_CODES: dict[str, str] = {
    "missing": "required",
    "extra_forbidden": "unknown_field",
    "string_too_short": "too_short",
    "string_too_long": "too_long",
}
_DROP_LOG_FIELDS = frozenset(
    {
        "answer",
        "api_key",
        "attendee_text",
        "authorization",
        "body",
        "content",
        "cookie",
        "correction",
        "organizer_token",
        "password",
        "prompt",
        "q",
        "question",
        "request_body",
        "secret",
        "text",
        "token",
        "x_organizer_token",
    }
)
_LOGGER = logging.getLogger("invisible_crew")


class ApiError(Exception):
    def __init__(
        self,
        status: int,
        code: str,
        details: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        expected_status = CODES.get(code)
        if expected_status is None:
            raise ValueError(f"unknown API error code: {code}")
        if status != expected_status:
            raise ValueError(
                f"status {status} does not match {code}: expected {expected_status}"
            )
        super().__init__(code)
        self.status = status
        self.code = code
        self.details = details
        self.headers = headers


class RedactingFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        for key in tuple(record.__dict__):
            if _normalized_key(key) in _DROP_LOG_FIELDS:
                record.__dict__.pop(key, None)

        if isinstance(record.msg, Mapping):
            record.msg = _drop_mapping_fields(record.msg)
        record.args = _clean_log_args(record.args)
        return True


def register_error_handlers(app: FastAPI) -> None:
    if not any(isinstance(item, RedactingFilter) for item in _LOGGER.filters):
        _LOGGER.addFilter(RedactingFilter())
    app.add_exception_handler(ApiError, api_error_handler)
    app.add_exception_handler(RequestValidationError, validation_error_handler)
    app.add_exception_handler(StarletteHTTPException, http_exception_handler)
    app.add_exception_handler(Exception, unhandled_exception_handler)


async def api_error_handler(request: Request, exc: ApiError) -> JSONResponse:
    return _response(
        request,
        status=exc.status,
        code=exc.code,
        details=exc.details,
        headers=exc.headers,
    )


async def validation_error_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    fields = [
        {
            "path": _field_path(error.get("loc", ())),
            "code": field_error_code(str(error.get("type", ""))),
        }
        for error in exc.errors()
    ]
    return _response(
        request,
        status=CODES["validation_failed"],
        code="validation_failed",
        details={"fields": fields},
    )


async def http_exception_handler(
    request: Request, exc: StarletteHTTPException
) -> JSONResponse:
    if exc.status_code == 404:
        return _response(request, CODES["not_found"], "not_found", headers=exc.headers)
    if exc.status_code == 405:
        return _response(
            request,
            CODES["validation_failed"],
            "validation_failed",
            headers=exc.headers,
        )
    return _response(request, CODES["internal_error"], "internal_error")


async def unhandled_exception_handler(
    request: Request, exc: Exception
) -> JSONResponse:
    frames = [
        {"file": frame.filename, "line": frame.lineno, "function": frame.name}
        for frame in traceback.extract_tb(exc.__traceback__)
    ]
    _LOGGER.error(
        "Unhandled exception",
        extra={"exception_type": type(exc).__name__, "traceback_frames": frames},
    )
    return _response(request, CODES["internal_error"], "internal_error")


def field_error_code(error_type: str) -> str:
    direct = _FIELD_CODES.get(error_type)
    if direct is not None:
        return direct
    if error_type.startswith(("greater_than", "less_than")):
        return "out_of_range"
    return "invalid"


def _response(
    request: Request,
    status: int,
    code: str,
    details: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    error: dict[str, Any] = {"code": code}
    if details is not None:
        error["details"] = details

    response_headers = dict(headers or {})
    locale = getattr(request.state, "locale", None)
    if isinstance(locale, str):
        response_headers["Content-Language"] = locale
    return JSONResponse(
        status_code=status,
        content={"error": error},
        headers=response_headers,
    )


def _field_path(location: Any) -> str:
    parts = list(location) if isinstance(location, (tuple, list)) else [location]
    if parts and parts[0] in {"body", "path", "query", "header", "cookie"}:
        parts = parts[1:]

    path = ""
    for part in parts:
        if isinstance(part, int):
            path += f"[{part}]"
        elif path:
            path += f".{part}"
        else:
            path = str(part)
    return path


def _normalized_key(key: object) -> str:
    return str(key).lower().replace("-", "_")


def _drop_mapping_fields(value: Mapping[object, object]) -> dict[object, object]:
    return {
        key: _drop_mapping_fields(item) if isinstance(item, Mapping) else item
        for key, item in value.items()
        if _normalized_key(key) not in _DROP_LOG_FIELDS
    }


def _clean_log_args(args: object) -> object:
    if isinstance(args, Mapping):
        return _drop_mapping_fields(args)
    if isinstance(args, tuple):
        return tuple(
            _drop_mapping_fields(item) if isinstance(item, Mapping) else item
            for item in args
        )
    return args
