"""Upload → extraction job → review → correction audit → approve → CSV export → duplicate."""

import csv
import io

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from tests.conftest import run_jobs, upload

SAMPLE = "northwind-office-supplies.pdf"


def test_sample_upload_extracts_fields_with_confidence(
    client: TestClient, reviewer: dict[str, str]
) -> None:
    doc = upload(client, reviewer, SAMPLE)[0]
    assert doc["status"] == "uploaded"
    assert run_jobs() == 1

    detail = client.get(f"/documents/{doc['id']}").json()
    assert detail["status"] == "needs_review"
    assert len(detail["fields"]) == 14
    by_name = {f["name"]: f for f in detail["fields"]}
    assert by_name["invoice_number"]["value"] == "INV-2024-1042"
    assert by_name["total_amount"]["value"] == "581.02"
    assert all(0 <= f["confidence"] <= 1 for f in detail["fields"] if f["value"] is not None)
    assert detail["flagged_fields"] >= 1  # the mock lowers two confidences below 0.8
    assert any(f["flagged"] for f in detail["fields"])
    assert detail["line_items"] and detail["issues"] == []


def test_correction_is_audited_and_revalidated(
    client: TestClient, reviewer: dict[str, str]
) -> None:
    doc_id = upload(client, reviewer, SAMPLE)[0]["id"]
    run_jobs()
    response = client.patch(
        f"/documents/{doc_id}", json={"fields": {"total_amount": "$999.00"}}, headers=reviewer
    )
    assert response.status_code == 200, response.text
    detail = response.json()
    total = next(f for f in detail["fields"] if f["name"] == "total_amount")
    assert total["value"] == "999.00" and total["source"] == "manual"
    correction = detail["corrections"][0]
    assert correction["field"] == "total_amount"
    assert correction["old_value"] == "581.02"
    assert correction["new_value"] == "999.00"
    assert correction["user_email"] == "reviewer@example.com"
    assert {i["rule"] for i in detail["issues"]} == {"totals"}  # 537.98 + 43.04 ≠ 999.00

    # Editing line items is audited too.
    items = [{"description": "Paper", "quantity": "1", "unit_price": "10", "amount": "10"}]
    detail = client.patch(
        f"/documents/{doc_id}", json={"line_items": items}, headers=reviewer
    ).json()
    assert detail["corrections"][0]["field"] == "line_items"
    assert "line_items_sum" in {i["rule"] for i in detail["issues"]}


def test_printed_arithmetic_error_is_flagged(client: TestClient, reviewer: dict[str, str]) -> None:
    doc_id = upload(client, reviewer, "acme-logistics-freight.pdf")[0]["id"]
    run_jobs()
    detail = client.get(f"/documents/{doc_id}").json()
    assert "line_items_sum" in {i["rule"] for i in detail["issues"]}
    assert next(f for f in detail["fields"] if f["name"] == "subtotal")["flagged"]


def test_approve_and_export_csv(client: TestClient, reviewer: dict[str, str]) -> None:
    doc_id = upload(client, reviewer, SAMPLE)[0]["id"]
    run_jobs()
    assert (
        client.post(f"/documents/{doc_id}/approve", headers=reviewer).json()["status"] == "approved"
    )

    response = client.get("/exports/csv", params={"ids": doc_id})
    assert response.status_code == 200
    rows = list(csv.DictReader(io.StringIO(response.text)))
    assert rows[0]["invoice_number"] == "INV-2024-1042"
    lines = client.get("/exports/csv", params={"ids": doc_id, "kind": "line_items"}).text
    assert "Laptop docking station" in lines
    assert client.get(f"/documents/{doc_id}").json()["status"] == "exported"


def test_reupload_is_flagged_as_duplicate(client: TestClient, reviewer: dict[str, str]) -> None:
    first = upload(client, reviewer, SAMPLE)[0]["id"]
    run_jobs()
    second = upload(client, reviewer, SAMPLE)[0]["id"]
    run_jobs()
    assert client.get(f"/documents/{first}").json()["issues"] == []
    issues = client.get(f"/documents/{second}").json()["issues"]
    assert [i["rule"] for i in issues] == ["duplicate"]


def test_rejected_duplicate_is_not_a_match(
    client: TestClient, reviewer: dict[str, str], db: Session
) -> None:
    first = upload(client, reviewer, SAMPLE)[0]["id"]
    run_jobs()
    client.post(f"/documents/{first}/reject", json={"reason": "test"}, headers=reviewer)
    second = upload(client, reviewer, SAMPLE)[0]["id"]
    run_jobs()
    assert client.get(f"/documents/{second}").json()["issues"] == []


def test_list_stats_pages_and_bulk_approve(client: TestClient, reviewer: dict[str, str]) -> None:
    ids = [d["id"] for d in upload(client, reviewer, SAMPLE, "helios-cloud-hosting.png")]
    run_jobs()
    listing = client.get("/documents", params={"status": "needs_review"}).json()
    assert listing["total"] == 2 and listing["counts"]["needs_review"] == 2
    assert client.get("/documents", params={"q": "helios"}).json()["total"] == 1
    stats = client.get("/documents/stats").json()
    assert stats["total"] == 2 and stats["needs_review"] == 2
    page = client.get(f"/documents/{ids[1]}/pages/1")
    assert page.status_code == 200 and page.headers["content-type"] == "image/png"
    assert client.get(f"/documents/{ids[0]}/pages/9").status_code == 404
    # Both samples have low-confidence fields at the default threshold: bulk approve skips them.
    assert client.post("/documents/bulk-approve", json={"ids": ids}, headers=reviewer).json() == {
        "updated": 0,
        "skipped": 2,
    }
    assert client.get("/documents/stats").json()["needs_review"] == 2


def test_bulk_approve_approves_only_clean_documents(
    client: TestClient, reviewer: dict[str, str], set_env: object
) -> None:
    set_env("CONFIDENCE_THRESHOLD", "0.6")  # type: ignore[operator]
    clean = upload(client, reviewer, SAMPLE)[0]["id"]
    run_jobs()
    duplicate = upload(client, reviewer, SAMPLE)[0]["id"]  # same invoice again: duplicate error
    run_jobs()
    result = client.post(
        "/documents/bulk-approve", json={"ids": [clean, duplicate]}, headers=reviewer
    ).json()
    assert result == {"updated": 1, "skipped": 1}
    assert client.get(f"/documents/{clean}").json()["status"] == "approved"
    assert client.get(f"/documents/{duplicate}").json()["status"] == "needs_review"


def test_reject_reason_is_returned(client: TestClient, reviewer: dict[str, str]) -> None:
    doc_id = upload(client, reviewer, SAMPLE)[0]["id"]
    run_jobs()
    client.post(f"/documents/{doc_id}/reject", json={"reason": "Not ours"}, headers=reviewer)
    body = client.get(f"/documents/{doc_id}").json()
    assert body["status"] == "rejected" and body["reject_reason"] == "Not ours"


def test_threshold_change_recounts_flags_in_list(client: TestClient, admin: dict[str, str]) -> None:
    doc_id = upload(client, admin, SAMPLE)[0]["id"]
    run_jobs()

    def listed() -> int:
        items = client.get("/documents").json()["items"]
        return int(next(d["flagged_fields"] for d in items if d["id"] == doc_id))

    before = listed()
    assert before > 0
    assert (
        client.put("/settings", json={"confidence_threshold": 0.6}, headers=admin).status_code
        == 200
    )
    after = listed()
    assert after < before
    assert after == client.get(f"/documents/{doc_id}").json()["flagged_fields"]


def test_auto_approve_clears_clean_documents(
    client: TestClient, reviewer: dict[str, str], set_env: object
) -> None:
    set_env("AUTO_APPROVE", "true")  # type: ignore[operator]
    set_env("CONFIDENCE_THRESHOLD", "0.6")  # type: ignore[operator]
    doc_id = upload(client, reviewer, SAMPLE)[0]["id"]
    run_jobs()
    assert client.get(f"/documents/{doc_id}").json()["status"] == "approved"


def test_upload_rejects_wrong_type_and_too_many_files(
    client: TestClient, reviewer: dict[str, str]
) -> None:
    fake = [("files", ("invoice.pdf", b"MZ not really a pdf", "application/pdf"))]
    assert client.post("/documents", files=fake, headers=reviewer).status_code == 415
    many = [("files", (f"{i}.pdf", b"%PDF-1.4", "application/pdf")) for i in range(21)]
    assert client.post("/documents", files=many, headers=reviewer).status_code == 400


def test_recheck_refreshes_stored_check_messages(
    client: TestClient, reviewer: dict[str, str], db: Session
) -> None:
    from app.cli import main
    from app.models import ValidationIssue

    doc_id = upload(client, reviewer, "acme-logistics-freight.pdf")[0]["id"]
    run_jobs()
    issue = db.query(ValidationIssue).filter_by(rule="line_items_sum").one()
    issue.message = "old wording"
    db.commit()

    assert main(["recheck"]) == 0

    detail = client.get(f"/documents/{doc_id}").json()
    message = next(i["message"] for i in detail["issues"] if i["rule"] == "line_items_sum")
    assert message.startswith("The line items add up to")
    assert detail["status"] == "needs_review"
