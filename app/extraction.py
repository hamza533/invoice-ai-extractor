"""Shared types for extraction results, plus retry/backoff for external HTTP calls."""

import random
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import httpx


class ExtractionError(Exception):
    """Extraction failed in a way that retrying may fix (network, 429, 5xx)."""


class PermanentExtractionError(ExtractionError):
    """Extraction failed in a way that retrying will not fix (bad key, unreadable file)."""


@dataclass
class ExtractedValue:
    value: str | None
    confidence: float | None
    source: str  # azure | llm | manual
    bbox: dict[str, Any] | None = None


@dataclass
class ExtractedLineItem:
    description: str | None = None
    quantity: str | None = None
    unit_price: str | None = None
    amount: str | None = None
    confidence: dict[str, float | None] = field(default_factory=dict)


@dataclass
class ExtractionResult:
    fields: dict[str, ExtractedValue]
    line_items: list[ExtractedLineItem]
    page_count: int
    content: str = ""  # full OCR text, used to ground LLM answers
    pages_billed: int = 0
    latency_ms: int = 0


RETRYABLE_STATUS = {408, 429, 500, 502, 503, 504}


def request_with_retry(
    send: Callable[[], httpx.Response],
    *,
    attempts: int = 5,
    base_delay: float = 2.0,
    max_delay: float = 60.0,
    sleep: Callable[[float], None] = time.sleep,
) -> httpx.Response:
    """Call `send` and retry on network errors and retryable status codes, with exponential
    backoff, full jitter, and the server's Retry-After when it gives one."""
    last_exc: Exception | None = None
    for attempt in range(attempts):
        try:
            response = send()
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            last_exc = exc
            response = None
        if response is not None and response.status_code not in RETRYABLE_STATUS:
            return response
        if attempt == attempts - 1:
            break
        delay = min(max_delay, base_delay * 2**attempt) * random.uniform(0.5, 1.0)  # noqa: S311
        if response is not None:
            retry_after = response.headers.get("retry-after")
            if retry_after and retry_after.isdigit():
                delay = min(max_delay, float(retry_after))
        sleep(delay)
    if last_exc is not None and response is None:
        raise ExtractionError(f"request failed after {attempts} attempts: {last_exc}") from last_exc
    assert response is not None
    return response
