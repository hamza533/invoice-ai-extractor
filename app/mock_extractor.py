"""EXTRACTION_MODE=mock: an offline stand-in for Azure, for tests, CI e2e and keyless local demos.

It only works for files whose ground truth we generated ourselves (`sample_data/*.json`,
`eval/ground_truth/*.json`). It returns those values with deterministic confidences, two of them
below the default threshold, so the review flow has something to review. It is never used for the
evaluation numbers.
"""

import hashlib
import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.extraction import (
    ExtractedLineItem,
    ExtractedValue,
    ExtractionResult,
    PermanentExtractionError,
)
from app.fields import FIELD_NAMES

ROOT = Path(__file__).resolve().parent.parent
GROUND_TRUTH_DIRS = (
    (ROOT / "sample_data", ROOT / "sample_data"),
    (ROOT / "eval" / "ground_truth", ROOT / "eval" / "docs"),
)


@lru_cache
def _index() -> dict[str, dict[str, Any]]:
    index: dict[str, dict[str, Any]] = {}
    for truth_dir, file_dir in GROUND_TRUTH_DIRS:
        for path in sorted(truth_dir.glob("*.json")):
            truth = json.loads(path.read_text(encoding="utf-8"))
            document = file_dir / truth.get("file", "")
            if document.is_file():
                index[hashlib.sha256(document.read_bytes()).hexdigest()] = truth
    return index


def extract(data: bytes) -> ExtractionResult:
    digest = hashlib.sha256(data).hexdigest()
    truth = _index().get(digest)
    if truth is None:
        raise PermanentExtractionError(
            "EXTRACTION_MODE=mock only knows the bundled sample files. "
            "Set AZURE_DI_ENDPOINT/AZURE_DI_KEY and EXTRACTION_MODE=azure for real documents.",
            user_message=(
                "This test setup can only read the sample invoices. Use “Try with sample "
                "invoices” on the Upload page."
            ),
        )
    seed = int(digest[:8], 16)
    present = [n for n in FIELD_NAMES if truth["fields"].get(n) is not None]
    low = {present[seed % len(present)], present[(seed // 7) % len(present)]} if present else set()
    fields = {}
    for i, name in enumerate(FIELD_NAMES):
        value = truth["fields"].get(name)
        confidence = None
        if value is not None:
            confidence = (
                0.62 + (seed >> i) % 13 / 100 if name in low else 0.9 + (seed >> i) % 9 / 100
            )
        fields[name] = ExtractedValue(
            None if value is None else str(value), confidence, "azure", None
        )
    items = [
        ExtractedLineItem(
            description=item.get("description"),
            quantity=None if item.get("quantity") is None else str(item["quantity"]),
            unit_price=None if item.get("unit_price") is None else str(item["unit_price"]),
            amount=None if item.get("amount") is None else str(item["amount"]),
            confidence={"description": 0.95, "quantity": 0.93, "unit_price": 0.94, "amount": 0.96},
        )
        for item in truth.get("line_items", [])
    ]
    return ExtractionResult(fields=fields, line_items=items, page_count=1, pages_billed=0)
