from __future__ import annotations


def quote_in_document(quote: str, document_text: str) -> bool:
    """Return whether quote occurs after normalizing CRLF and CR line endings."""
    return _normalize_line_endings(quote) in _normalize_line_endings(document_text)


def _normalize_line_endings(value: str) -> str:
    return value.replace("\r\n", "\n").replace("\r", "\n")
