"""Azure Document Intelligence `prebuilt-invoice` over its REST API.

`analyze()` does the network call; `parse_result()` maps Azure's JSON to our 14 fields and is
pure, so it is unit-tested with recorded responses.
"""

import time
from typing import Any

import httpx

from app.config import Settings
from app.extraction import (
    SETUP_PROBLEM,
    ExtractedLineItem,
    ExtractedValue,
    ExtractionError,
    ExtractionResult,
    PermanentExtractionError,
    request_with_retry,
)
from app.fields import FIELDS
from app.normalize import normalize_currency

MODEL_ID = "prebuilt-invoice"


def analyze(
    data: bytes,
    content_type: str,
    settings: Settings,
    client: httpx.Client | None = None,
    poll_interval: float = 1.0,
    timeout_s: float = 120.0,
) -> dict[str, Any]:
    """Submit the document and poll until the analysis finishes. Returns `analyzeResult`."""
    if not settings.azure_di_endpoint or not settings.azure_di_key:
        raise PermanentExtractionError(
            "Azure Document Intelligence is not configured.", user_message=SETUP_PROBLEM
        )
    endpoint = settings.azure_di_endpoint.rstrip("/")
    url = (
        f"{endpoint}/documentintelligence/documentModels/{MODEL_ID}:analyze"
        f"?api-version={settings.azure_di_api_version}"
    )
    headers = {"Ocp-Apim-Subscription-Key": settings.azure_di_key}
    owns_client = client is None
    http = client or httpx.Client(timeout=httpx.Timeout(30.0, connect=10.0))
    try:
        submit = request_with_retry(
            lambda: http.post(url, content=data, headers={**headers, "Content-Type": content_type})
        )
        if submit.status_code in (401, 403):
            raise PermanentExtractionError(
                "Azure rejected the key (check AZURE_DI_KEY).", user_message=SETUP_PROBLEM
            )
        if submit.status_code == 400:
            raise PermanentExtractionError(f"Azure could not read the file: {_error(submit)}")
        if submit.status_code != 202:
            raise ExtractionError(f"Azure analyze returned {submit.status_code}")
        operation_url = submit.headers["operation-location"]

        deadline = time.monotonic() + timeout_s
        while time.monotonic() < deadline:
            poll = request_with_retry(lambda: http.get(operation_url, headers=headers))
            body = poll.json()
            status = body.get("status")
            if status == "succeeded":
                result: dict[str, Any] = body["analyzeResult"]
                return result
            if status == "failed":
                raise PermanentExtractionError(f"Azure analysis failed: {body.get('error')}")
            wait = poll.headers.get("retry-after")
            time.sleep(float(wait) if wait and wait.isdigit() else poll_interval)
        raise ExtractionError("Azure analysis timed out")
    finally:
        if owns_client:
            http.close()


def _error(response: httpx.Response) -> str:
    try:
        return str(response.json().get("error", {}).get("message", response.text))[:300]
    except ValueError:
        return response.text[:300]


def parse_result(result: dict[str, Any]) -> ExtractionResult:
    pages = result.get("pages") or []
    documents = result.get("documents") or []
    azure_fields: dict[str, Any] = documents[0].get("fields", {}) if documents else {}

    fields: dict[str, ExtractedValue] = {}
    for definition in FIELDS:
        if definition.azure_key is None:
            continue
        raw = azure_fields.get(definition.azure_key)
        fields[definition.name] = ExtractedValue(
            value=_value(raw),
            confidence=raw.get("confidence") if raw else None,
            source="azure",
            bbox=_bbox(raw, pages),
        )
    fields["currency"] = _currency(azure_fields)

    line_items = [
        _line_item(item)
        for item in (azure_fields.get("Items") or {}).get("valueArray", [])
        if item.get("valueObject")
    ]
    return ExtractionResult(
        fields=fields,
        line_items=line_items,
        page_count=max(len(pages), 1),
        content=result.get("content", ""),
        pages_billed=max(len(pages), 1),
    )


def _value(raw: dict[str, Any] | None) -> str | None:
    if not raw:
        return None
    if "valueCurrency" in raw:
        amount = raw["valueCurrency"].get("amount")
        return None if amount is None else str(amount)
    for key in ("valueDate", "valueString", "valueNumber", "valueInteger"):
        if raw.get(key) is not None:
            return str(raw[key])
    content = raw.get("content")
    return str(content) if content else None


def _currency(azure_fields: dict[str, Any]) -> ExtractedValue:
    for key in ("InvoiceTotal", "AmountDue", "SubTotal", "TotalTax"):
        raw = azure_fields.get(key)
        currency = (raw or {}).get("valueCurrency") or {}
        code = currency.get("currencyCode") or normalize_currency(currency.get("currencySymbol"))
        if code:
            return ExtractedValue(code, raw.get("confidence") if raw else None, "azure")
    return ExtractedValue(None, None, "azure")


def _bbox(raw: dict[str, Any] | None, pages: list[dict[str, Any]]) -> dict[str, Any] | None:
    regions = (raw or {}).get("boundingRegions") or []
    if not regions:
        return None
    region = regions[0]
    page_number = int(region.get("pageNumber", 1))
    polygon = region.get("polygon") or []
    if len(polygon) < 8 or page_number > len(pages):
        return None
    page = pages[page_number - 1]
    width, height = float(page.get("width") or 0), float(page.get("height") or 0)
    if not width or not height:
        return None
    xs, ys = polygon[0::2], polygon[1::2]
    x0, x1 = max(min(xs) / width, 0.0), min(max(xs) / width, 1.0)
    y0, y1 = max(min(ys) / height, 0.0), min(max(ys) / height, 1.0)
    return {
        "page": page_number,
        "x": round(x0, 4),
        "y": round(y0, 4),
        "w": round(x1 - x0, 4),
        "h": round(y1 - y0, 4),
    }


def _line_item(item: dict[str, Any]) -> ExtractedLineItem:
    obj = item["valueObject"]
    columns = {
        "description": obj.get("Description"),
        "quantity": obj.get("Quantity"),
        "unit_price": obj.get("UnitPrice"),
        "amount": obj.get("Amount"),
    }
    return ExtractedLineItem(
        description=_value(columns["description"]),
        quantity=_value(columns["quantity"]),
        unit_price=_value(columns["unit_price"]),
        amount=_value(columns["amount"]),
        confidence={k: (v or {}).get("confidence") for k, v in columns.items() if v},
    )
