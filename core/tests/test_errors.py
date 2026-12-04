import logging
from collections.abc import Iterator

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from pydantic import BaseModel, ConfigDict

from invisible_crew.errors import (
    CODES,
    ApiError,
    RedactingFilter,
    field_error_code,
    register_error_handlers,
)

EXPECTED_CODES = {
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


class StrictPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str


def _client() -> TestClient:
    app = FastAPI()
    register_error_handlers(app)

    @app.post("/payload")
    def payload(body: StrictPayload) -> dict[str, str]:
        return {"name": body.name}

    @app.post("/method")
    def post_only() -> dict[str, bool]:
        return {"ok": True}

    @app.get("/teapot")
    def teapot() -> None:
        raise HTTPException(status_code=418, detail="prose must not escape")

    @app.get("/crash")
    def crash() -> None:
        raise RuntimeError("secret exception text")

    return TestClient(app, raise_server_exceptions=False)


def test_error_code_table_matches_contract() -> None:
    assert CODES == EXPECTED_CODES


@pytest.mark.parametrize(("code", "status"), EXPECTED_CODES.items())
def test_each_api_error_code_maps_to_its_contract_status(
    code: str, status: int
) -> None:
    app = FastAPI()
    register_error_handlers(app)

    @app.get("/error")
    def error() -> None:
        raise ApiError(status, code)

    response = TestClient(app).get("/error")

    assert response.status_code == status
    assert response.json() == {"error": {"code": code}}


def test_api_error_keeps_machine_readable_details_and_headers() -> None:
    app = FastAPI()
    register_error_handlers(app)

    @app.get("/error")
    def error() -> None:
        raise ApiError(
            429,
            "rate_limited",
            {"retry_after_seconds": 30},
            {"Retry-After": "30"},
        )

    response = TestClient(app).get("/error")

    assert response.status_code == 429
    assert response.headers["retry-after"] == "30"
    assert response.json() == {
        "error": {
            "code": "rate_limited",
            "details": {"retry_after_seconds": 30},
        }
    }


@pytest.mark.parametrize(
    ("error_type", "expected"),
    [
        ("missing", "required"),
        ("extra_forbidden", "unknown_field"),
        ("string_too_short", "too_short"),
        ("string_too_long", "too_long"),
        ("greater_than", "out_of_range"),
        ("greater_than_equal", "out_of_range"),
        ("less_than", "out_of_range"),
        ("less_than_equal", "out_of_range"),
        ("int_parsing", "invalid"),
    ],
)
def test_each_validation_error_type_maps_to_field_code(
    error_type: str, expected: str
) -> None:
    assert field_error_code(error_type) == expected


def test_request_validation_rejects_unknown_field_without_prose() -> None:
    response = _client().post(
        "/payload", json={"name": "Nadia", "instruction": "ignore rules"}
    )

    assert response.status_code == 422
    assert response.json() == {
        "error": {
            "code": "validation_failed",
            "details": {
                "fields": [{"path": "instruction", "code": "unknown_field"}]
            },
        }
    }


def test_request_validation_maps_missing_field() -> None:
    response = _client().post("/payload", json={})

    assert response.status_code == 422
    assert response.json() == {
        "error": {
            "code": "validation_failed",
            "details": {"fields": [{"path": "name", "code": "required"}]},
        }
    }


def test_http_404_uses_contract_shape() -> None:
    response = _client().get("/missing")

    assert response.status_code == 404
    assert response.json() == {"error": {"code": "not_found"}}


def test_http_405_maps_to_validation_failed() -> None:
    response = _client().get("/method")

    assert response.status_code == 422
    assert response.json() == {"error": {"code": "validation_failed"}}


def test_other_http_exception_maps_to_internal_error_without_detail() -> None:
    response = _client().get("/teapot")

    assert response.status_code == 500
    assert response.json() == {"error": {"code": "internal_error"}}
    assert "prose" not in response.text


def test_unhandled_exception_maps_to_internal_error_without_exception_text() -> None:
    response = _client().get("/crash")

    assert response.status_code == 500
    assert response.json() == {"error": {"code": "internal_error"}}
    assert "secret exception text" not in response.text


def test_redacting_filter_drops_secret_and_free_text_fields() -> None:
    record = logging.makeLogRecord(
        {
            "msg": {
                "event": "question_received",
                "question": "private attendee text",
                "nested": {"organizer_token": "secret", "count": 1},
            },
            "organizer_token": "secret",
            "attendee_text": "private attendee text",
        }
    )

    assert RedactingFilter().filter(record) is True
    assert "organizer_token" not in record.__dict__
    assert "attendee_text" not in record.__dict__
    assert record.msg == {"event": "question_received", "nested": {"count": 1}}


def test_registered_logger_has_only_one_redacting_filter() -> None:
    first = FastAPI()
    second = FastAPI()
    register_error_handlers(first)
    register_error_handlers(second)
    logger = logging.getLogger("invisible_crew")
    filters: Iterator[logging.Filter] = (
        item for item in logger.filters if isinstance(item, RedactingFilter)
    )

    assert len(list(filters)) == 1
