"""Download ~20 receipts from CORD v2 (CC BY 4.0) and convert their labels to our ground truth.

    uv run python -m eval.fetch_receipts --count 20

Source: https://huggingface.co/datasets/naver-clova-ix/cord-v2 (Clova AI, CC BY 4.0), test split,
read through the Hugging Face datasets-server API. CORD labels totals and menu lines but not the
store name, tax ID or dates, so only those labelled fields are scored for these documents
(fields with no ground truth are skipped by eval/run.py).
"""

import argparse
import json
from pathlib import Path
from typing import Any

import httpx

from app.normalize import money, parse_amount

ROOT = Path(__file__).resolve().parent
API = "https://datasets-server.huggingface.co/rows"
DATASET = "naver-clova-ix/cord-v2"


def _amount(value: Any) -> str | None:
    if isinstance(value, list):
        value = value[0] if value else None
    parsed = parse_amount(str(value)) if value is not None else None
    return money(parsed) if parsed is not None else None


def convert(index: int, parse: dict[str, Any]) -> dict[str, Any]:
    menu = parse.get("menu") or []
    if isinstance(menu, dict):
        menu = [menu]
    sub = parse.get("sub_total") or {}
    total = parse.get("total") or {}
    items = []
    for line in menu:
        name = line.get("nm")
        if isinstance(name, list):
            name = " ".join(name)
        items.append(
            {
                "description": name,
                "quantity": str(line.get("cnt") or "1").strip("x "),
                "unit_price": _amount(line.get("unitprice")),
                "amount": _amount(line.get("price")),
            }
        )
    return {
        "file": f"cord-{index:03d}.png",
        "source": f"CORD v2 test split, row {index} (https://huggingface.co/datasets/{DATASET})",
        "license": "CC BY 4.0",
        "kind": "receipt",
        "scanned": True,
        "fields": {
            "subtotal": _amount(sub.get("subtotal_price")),
            "tax_amount": _amount(sub.get("tax_price")),
            "total_amount": _amount(total.get("total_price")),
        },
        "line_items": items,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--count", type=int, default=20)
    args = parser.parse_args()
    with httpx.Client(timeout=60, follow_redirects=True) as http:
        rows = http.get(
            API,
            params={
                "dataset": DATASET,
                "config": "default",
                "split": "test",
                "offset": 0,
                "length": args.count,
            },
        ).json()["rows"]
        for entry in rows:
            index, row = entry["row_idx"], entry["row"]
            truth = convert(index, json.loads(row["ground_truth"])["gt_parse"])
            image = http.get(row["image"]["src"]).content
            if image.startswith(b"\xff\xd8"):
                truth["file"] = truth["file"].replace(".png", ".jpg")
            (ROOT / "docs" / truth["file"]).write_bytes(image)
            (ROOT / "ground_truth" / f"cord-{index:03d}.json").write_text(
                json.dumps(truth, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
            )
            print(truth["file"])


if __name__ == "__main__":
    main()
