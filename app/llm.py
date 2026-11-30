"""The only module that talks to an LLM. Swapping Gemini for OpenAI/Azure OpenAI changes only this
file: `extract_fields()` takes the document and the field names to fill, and returns values with a
confidence and token counts.

Gemini is called over its REST API with a response schema; the answer is then validated with a
Pydantic model, so a malformed reply is rejected instead of written to the database.
"""

import base64
import json
import time
from dataclasses import dataclass
from typing import Any

import httpx
from pydantic import BaseModel, Field, ValidationError, create_model

from app.config import Settings
from app.extraction import (
    SETUP_PROBLEM,
    ExtractionError,
    PermanentExtractionError,
    request_with_retry,
)
from app.fields import FIELDS_BY_NAME
from app.normalize import parse_amount

API_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"


class FieldGuess(BaseModel):
    value: str | None = None
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)


@dataclass
class LLMResult:
    values: dict[str, FieldGuess]
    input_tokens: int
    output_tokens: int
    latency_ms: int
    model: str


def _response_model(field_names: list[str]) -> type[BaseModel]:
    definitions: dict[str, Any] = {name: (FieldGuess, FieldGuess()) for name in field_names}
    return create_model("FallbackFields", **definitions)


def _gemini_schema(field_names: list[str]) -> dict[str, Any]:
    guess = {
        "type": "OBJECT",
        "properties": {
            "value": {"type": "STRING", "nullable": True},
            "confidence": {"type": "NUMBER"},
        },
        "required": ["value", "confidence"],
    }
    return {
        "type": "OBJECT",
        "properties": {name: guess for name in field_names},
        "required": field_names,
    }


def _prompt(field_names: list[str]) -> str:
    lines = []
    for name in field_names:
        definition = FIELDS_BY_NAME[name]
        hint = {
            "date": "ISO date YYYY-MM-DD",
            "amount": "number only, no currency symbol or thousands separator, e.g. 1250.00",
            "currency": "ISO 4217 code, e.g. USD",
            "text": "exactly as printed",
        }[definition.kind]
        lines.append(f"- {name} ({definition.label}): {hint}")
    return (
        "You read invoices and receipts. Extract ONLY these fields from the attached document:\n"
        + "\n".join(lines)
        + "\nFor each field return `value` (null if the document does not show it; never guess) "
        "and `confidence` between 0 and 1 for how sure you are the value is printed on the "
        "document exactly like that."
    )


def extract_fields(
    data: bytes,
    content_type: str,
    field_names: list[str],
    settings: Settings,
    client: httpx.Client | None = None,
) -> LLMResult:
    if not settings.gemini_api_key:
        raise PermanentExtractionError("GEMINI_API_KEY is not set.", user_message=SETUP_PROBLEM)
    body = {
        "contents": [
            {
                "role": "user",
                "parts": [
                    {
                        "inline_data": {
                            "mime_type": content_type,
                            "data": base64.b64encode(data).decode(),
                        }
                    },
                    {"text": _prompt(field_names)},
                ],
            }
        ],
        "generationConfig": {
            "temperature": 0,
            "responseMimeType": "application/json",
            "responseSchema": _gemini_schema(field_names),
        },
    }
    url = API_URL.format(model=settings.llm_model)
    headers = {"x-goog-api-key": settings.gemini_api_key}
    owns_client = client is None
    http = client or httpx.Client(timeout=httpx.Timeout(60.0, connect=10.0))
    started = time.monotonic()
    try:
        # The free tier allows ~5 requests a minute, so back off generously on 429.
        response = request_with_retry(
            lambda: http.post(url, json=body, headers=headers), attempts=5, base_delay=12.0
        )
    finally:
        if owns_client:
            http.close()
    latency_ms = int((time.monotonic() - started) * 1000)
    if response.status_code in (400, 401, 403):
        raise PermanentExtractionError(
            f"Gemini rejected the request ({response.status_code}).", user_message=SETUP_PROBLEM
        )
    if response.status_code == 404:
        # Retired or misspelled model: retrying cannot help.
        raise PermanentExtractionError(
            f"Gemini model {settings.llm_model!r} was not found (check LLM_MODEL).",
            user_message=SETUP_PROBLEM,
        )
    if response.status_code != 200:
        raise ExtractionError(f"Gemini returned {response.status_code}")

    payload = response.json()
    usage = payload.get("usageMetadata", {})
    try:
        text = payload["candidates"][0]["content"]["parts"][0]["text"]
        parsed = _response_model(field_names).model_validate(json.loads(text))
    except (KeyError, IndexError, json.JSONDecodeError, ValidationError) as exc:
        raise ExtractionError(f"Gemini returned an unexpected response: {exc}") from exc

    values = {name: getattr(parsed, name) for name in field_names}
    return LLMResult(
        values=values,
        input_tokens=int(usage.get("promptTokenCount", 0)),
        output_tokens=int(usage.get("candidatesTokenCount", 0)),
        latency_ms=latency_ms,
        model=settings.llm_model,
    )


def grounded_confidence(name: str, guess: FieldGuess, ocr_text: str) -> float:
    """Halve the model's self-reported confidence when the value can't be found in Azure's OCR
    text. A cheap check against hallucinated values."""
    if guess.value is None or not ocr_text:
        return guess.confidence
    kind = FIELDS_BY_NAME[name].kind
    haystack = " ".join(ocr_text.split()).casefold()
    if kind == "text":
        found = " ".join(guess.value.split()).casefold() in haystack
    elif kind == "amount":
        amount = parse_amount(guess.value)
        digits = haystack.replace(",", "").replace(" ", "")
        found = amount is not None and f"{amount:.2f}" in digits
    else:
        return guess.confidence
    return guess.confidence if found else round(guess.confidence * 0.5, 4)
