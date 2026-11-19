"""Evaluation: field accuracy, line-item F1, auto-cleared share, seconds and cost per document.

    uv run python -m eval.run            # writes eval/results.json and eval/results.md

Runs twice over the test set: Azure only, then Azure + Gemini fallback (SPEC section 8).
Every Azure and Gemini response is cached in eval/cache/ (keyed by file hash), so once the cache is
committed the numbers reproduce exactly with no keys and no API calls. Uncached documents need
AZURE_DI_* (and GEMINI_API_KEY for the fallback run); the script throttles Gemini to the free tier.
"""

import hashlib
import json
import time
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from typing import Any

from app import azure_di, llm
from app.config import get_settings
from app.extraction import ExtractedValue, ExtractionResult
from app.fields import FIELD_NAMES, REQUIRED_FIELDS
from app.normalize import comparable, normalize_field, parse_amount
from app.validation import Rules, validate

ROOT = Path(__file__).resolve().parent
DOCS, TRUTH, CACHE = ROOT / "docs", ROOT / "ground_truth", ROOT / "cache"
THRESHOLD = 0.8
GEMINI_MIN_INTERVAL_S = 13.0  # free tier ≈ 5 requests/minute
CONTENT_TYPES = {".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg"}
_last_gemini_call = 0.0


@dataclass
class Prediction:
    fields: dict[str, ExtractedValue]
    line_items: list[dict[str, str | None]]
    seconds: float
    cost: Decimal


def _cached(path: Path, compute: Any) -> dict[str, Any]:
    if path.exists():
        cached: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
        return cached
    value = compute()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=1, ensure_ascii=False), encoding="utf-8")
    return dict(value)


def azure_result(data: bytes, content_type: str, digest: str) -> dict[str, Any]:
    def call() -> dict[str, Any]:
        started = time.monotonic()
        raw = azure_di.analyze(data, content_type, get_settings())
        return {"latency_s": round(time.monotonic() - started, 3), "analyzeResult": raw}

    return _cached(CACHE / "azure" / f"{digest}.json", call)


def gemini_result(data: bytes, content_type: str, digest: str, names: list[str]) -> dict[str, Any]:
    key = hashlib.sha256(",".join(names).encode()).hexdigest()[:10]

    def call() -> dict[str, Any]:
        global _last_gemini_call
        wait = GEMINI_MIN_INTERVAL_S - (time.monotonic() - _last_gemini_call)
        if wait > 0:
            time.sleep(wait)
        _last_gemini_call = time.monotonic()
        answer = llm.extract_fields(data, content_type, names, get_settings())
        return {
            "latency_s": answer.latency_ms / 1000,
            "model": answer.model,
            "input_tokens": answer.input_tokens,
            "output_tokens": answer.output_tokens,
            "values": {n: g.model_dump() for n, g in answer.values.items()},
        }

    return _cached(CACHE / "gemini" / f"{digest}-{key}.json", call)


def predict(path: Path, use_llm: bool) -> Prediction:
    settings = get_settings()
    data = path.read_bytes()
    content_type = CONTENT_TYPES[path.suffix.lower()]
    digest = hashlib.sha256(data).hexdigest()
    azure = azure_result(data, content_type, digest)
    result: ExtractionResult = azure_di.parse_result(azure["analyzeResult"])
    seconds = float(azure["latency_s"])
    cost = settings.azure_price_per_page * result.pages_billed

    weak = sorted(
        n
        for n in REQUIRED_FIELDS
        if result.fields[n].value is None or (result.fields[n].confidence or 0) < THRESHOLD
    )
    if use_llm and weak:
        answer = gemini_result(data, content_type, digest, weak)
        seconds += float(answer["latency_s"])
        cost += (
            settings.llm_price_per_mtok_in * answer["input_tokens"]
            + settings.llm_price_per_mtok_out * answer["output_tokens"]
        ) / Decimal(1_000_000)
        for name, raw in answer["values"].items():
            guess = llm.FieldGuess(**raw)
            if guess.value is None:
                continue
            confidence = llm.grounded_confidence(name, guess, result.content)
            current = result.fields[name]
            if current.value is None or confidence > (current.confidence or 0):
                result.fields[name] = ExtractedValue(guess.value, confidence, "llm")

    fields = {
        n: ExtractedValue(
            normalize_field(n, result.fields[n].value),
            result.fields[n].confidence,
            result.fields[n].source,
        )
        for n in FIELD_NAMES
    }
    items = [
        {"description": i.description, "amount": normalize_field("subtotal", i.amount)}
        for i in result.line_items
    ]
    return Prediction(fields, items, seconds, cost)


def auto_cleared(prediction: Prediction) -> bool:
    values = {n: v.value for n, v in prediction.fields.items()}
    issues = validate(values, [i["amount"] for i in prediction.line_items], Rules())
    if any(i.severity == "error" for i in issues):
        return False
    return all(
        (v.value is None and n not in REQUIRED_FIELDS) or (v.confidence or 0) >= THRESHOLD
        for n, v in prediction.fields.items()
    )


def _item_key(item: dict[str, Any]) -> tuple[str, str | None]:
    description = " ".join(str(item.get("description") or "").split()).casefold()
    amount = parse_amount(item.get("amount"))
    return description, None if amount is None else f"{amount:.2f}"


def line_item_counts(
    truth: list[dict[str, Any]], predicted: list[dict[str, Any]]
) -> tuple[int, int, int]:
    remaining = [_item_key(i) for i in truth]
    tp = 0
    for item in predicted:
        key = _item_key(item)
        if key in remaining:
            remaining.remove(key)
            tp += 1
    return tp, len(predicted) - tp, len(remaining)


def evaluate(use_llm: bool) -> dict[str, Any]:
    per_field = {n: [0, 0] for n in FIELD_NAMES}  # correct, total
    tp = fp = fn = 0
    cleared = seconds = 0.0
    cost = Decimal("0")
    evaluated, skipped = 0, []
    for truth_path in sorted(TRUTH.glob("*.json")):
        truth = json.loads(truth_path.read_text(encoding="utf-8"))
        doc = DOCS / truth["file"]
        try:
            prediction = predict(doc, use_llm)
        except Exception as exc:  # missing key and no cache, or an API error
            skipped.append(f"{truth['file']}: {type(exc).__name__}: {exc}")
            continue
        evaluated += 1
        for name in FIELD_NAMES:
            expected = truth["fields"].get(name)
            if expected is None:
                continue
            per_field[name][1] += 1
            if comparable(name, prediction.fields[name].value) == comparable(name, str(expected)):
                per_field[name][0] += 1
        t, f_p, f_n = line_item_counts(truth.get("line_items", []), prediction.line_items)
        tp, fp, fn = tp + t, fp + f_p, fn + f_n
        cleared += auto_cleared(prediction)
        seconds += prediction.seconds
        cost += prediction.cost

    correct = sum(c for c, _ in per_field.values())
    total = sum(t for _, t in per_field.values())
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    return {
        "documents": evaluated,
        "skipped": skipped,
        "field_accuracy": round(correct / total, 4) if total else None,
        "per_field_accuracy": {
            n: round(c / t, 4) if t else None for n, (c, t) in per_field.items()
        },
        "line_items": {
            "precision": round(precision, 4),
            "recall": round(recall, 4),
            "f1": round(2 * precision * recall / (precision + recall), 4) if tp else 0.0,
        },
        "auto_cleared_share": round(cleared / evaluated, 4) if evaluated else None,
        "avg_seconds_per_doc": round(seconds / evaluated, 2) if evaluated else None,
        "avg_cost_usd_per_doc": f"{cost / evaluated:.4f}" if evaluated else None,
    }


def pct(value: float | None) -> str:
    return "–" if value is None else f"{value * 100:.1f}%"


def to_markdown(results: dict[str, Any]) -> str:
    runs = results["runs"]
    a, b = runs["azure_only"], runs["azure_llm"]
    lines = [
        "# Evaluation results",
        "",
        f"Generated by `uv run python -m eval.run` · test set: {results['test_set']} · "
        f"confidence threshold {THRESHOLD} · model {results['llm_model']}",
        "",
        "| Metric | Azure only | Azure + LLM fallback |",
        "|---|---:|---:|",
        f"| Documents evaluated | {a['documents']} | {b['documents']} |",
        f"| Field accuracy (14 fields, exact match) | {pct(a['field_accuracy'])} | {pct(b['field_accuracy'])} |",
        f"| Line-item F1 | {pct(a['line_items']['f1'])} | {pct(b['line_items']['f1'])} |",
        f"| Auto-cleared (no review needed) | {pct(a['auto_cleared_share'])} | {pct(b['auto_cleared_share'])} |",
        f"| Avg seconds / document | {a['avg_seconds_per_doc']} | {b['avg_seconds_per_doc']} |",
        f"| Avg cost / document (list price) | ${a['avg_cost_usd_per_doc']} | ${b['avg_cost_usd_per_doc']} |",
        "",
        "## Per-field accuracy",
        "",
        "| Field | Azure only | Azure + LLM |",
        "|---|---:|---:|",
    ]
    for name in FIELD_NAMES:
        lines.append(
            f"| {name} | {pct(a['per_field_accuracy'][name])} | {pct(b['per_field_accuracy'][name])} |"
        )
    skipped = sorted(set(a["skipped"]) | set(b["skipped"]))
    if skipped:
        lines += ["", "## Skipped", "", *[f"- {s}" for s in skipped]]
    lines += [
        "",
        "Accuracy counts a field only where the ground truth has a value. Costs use list prices "
        "(Azure prebuilt-invoice $0.01/page; Gemini per-token prices in app/config.py) even though "
        "development runs on free tiers.",
    ]
    return "\n".join(lines) + "\n"


def main() -> None:
    n_docs = len(list(TRUTH.glob("*.json")))
    results: dict[str, Any] = {
        "test_set": f"{n_docs} documents (eval/DATASETS.md)",
        "llm_model": get_settings().llm_model,
        "runs": {"azure_only": evaluate(use_llm=False), "azure_llm": evaluate(use_llm=True)},
    }
    (ROOT / "results.json").write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
    (ROOT / "results.md").write_text(to_markdown(results), encoding="utf-8")
    best = results["runs"]["azure_llm"]
    print(to_markdown(results))
    print(
        f"README line: Extracts 14 invoice fields at {pct(best['field_accuracy'])} accuracy on "
        f"{best['documents']} test documents; {pct(best['auto_cleared_share'])} need no review; "
        f"~{best['avg_seconds_per_doc']} seconds and ${best['avg_cost_usd_per_doc']} per document."
    )


if __name__ == "__main__":
    main()
