"""Pure logic: normalisation, validation rules, Azure mapping, LLM client, upload sniffing."""

import json
from decimal import Decimal

import httpx
import pytest

from app import azure_di, llm, pipeline
from app.config import Settings
from app.extraction import ExtractionError, PermanentExtractionError, request_with_retry
from app.files import UploadRejected, inspect, render_page, sniff
from app.normalize import comparable, normalize_field, parse_amount, parse_date
from app.validation import DuplicateMatch, Rules, validate


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("$1,250.00", Decimal("1250.00")),
        ("1.250,50 €", Decimal("1250.50")),
        ("€4,810.50", Decimal("4810.50")),
        ("1 234,5", Decimal("1234.5")),
        ("(12.00)", Decimal("-12.00")),
        ("abc", None),
    ],
)
def test_parse_amount(raw: str, expected: Decimal | None) -> None:
    assert parse_amount(raw) == expected


@pytest.mark.parametrize(
    ("raw", "iso"),
    [
        ("2024-09-22", "2024-09-22"),
        ("Sep 22, 2024", "2024-09-22"),
        ("September 22,2024", "2024-09-22"),
        ("22.09.2024", "2024-09-22"),
        ("22 Sep 2024", "2024-09-22"),
    ],
)
def test_parse_date(raw: str, iso: str) -> None:
    parsed = parse_date(raw)
    assert parsed is not None and parsed.isoformat() == iso


def test_normalize_field_and_comparable() -> None:
    assert normalize_field("total_amount", "$1,240") == "1240.00"
    assert normalize_field("currency", "£") == "GBP"
    assert normalize_field("currency", "usd") == "USD"
    assert normalize_field("vendor_name", "  Acme   Ltd ") == "Acme Ltd"
    assert normalize_field("invoice_date", "not a date") == "not a date"  # kept for the rule
    assert comparable("vendor_name", "ACME  ltd") == comparable("vendor_name", "Acme Ltd")


GOOD = {
    "vendor_name": "Acme",
    "invoice_number": "INV-1",
    "invoice_date": "2024-09-22",
    "due_date": "2024-10-22",
    "currency": "USD",
    "subtotal": "1240.00",
    "tax_amount": "0.00",
    "total_amount": "1240.00",
}


def rules_of(issues: list[object]) -> set[str]:
    return {i.rule for i in issues}  # type: ignore[attr-defined]


def test_clean_invoice_has_no_issues() -> None:
    assert validate(GOOD, ["840.00", "400.00"], Rules()) == []


def test_line_items_must_sum_to_subtotal_within_a_cent() -> None:
    assert validate(GOOD, ["840.00", "400.01"], Rules()) == []
    issues = validate(
        {**GOOD, "subtotal": "1250.00", "total_amount": "1250.00"}, ["840", "400"], Rules()
    )
    assert rules_of(issues) == {"line_items_sum"}
    assert "difference -10.00" in issues[0].message


def test_subtotal_plus_tax_must_equal_total() -> None:
    issues = validate({**GOOD, "tax_amount": "10.00"}, [], Rules())
    assert rules_of(issues) == {"totals"}


def test_dates_must_parse_and_due_after_issue() -> None:
    assert rules_of(validate({**GOOD, "due_date": "2024-09-01"}, [], Rules())) == {"due_date"}
    assert rules_of(validate({**GOOD, "invoice_date": "32/13/2024"}, [], Rules())) == {"date_parse"}


def test_currency_must_be_iso_4217() -> None:
    assert rules_of(validate({**GOOD, "currency": "XYZ"}, [], Rules())) == {"currency"}


def test_required_fields_and_duplicate() -> None:
    issues = validate(
        {**GOOD, "vendor_name": None},
        [],
        Rules(),
        DuplicateMatch("INV-1", "a.pdf", "2024-09-01 10:00 UTC"),
    )
    assert rules_of(issues) == {"required_missing", "duplicate"}


def test_rules_can_be_switched_off() -> None:
    bad = {**GOOD, "currency": "XYZ", "due_date": "2024-01-01", "tax_amount": "5"}
    assert validate(bad, [], Rules(totals=False, dates=False, currency=False)) == []


AZURE_RESULT = {
    "content": "ACME LOGISTICS ... Subtotal $1,250.00 Total $1,240.00",
    "pages": [{"pageNumber": 1, "width": 8.5, "height": 11, "unit": "inch"}],
    "documents": [
        {
            "fields": {
                "VendorName": {
                    "type": "string",
                    "valueString": "Acme Logistics Ltd",
                    "content": "Acme Logistics Ltd",
                    "confidence": 0.99,
                    "boundingRegions": [
                        {"pageNumber": 1, "polygon": [0.85, 1.1, 3.4, 1.1, 3.4, 1.4, 0.85, 1.4]}
                    ],
                },
                "VendorAddress": {
                    "type": "address",
                    "content": "742 Evergreen Terrace",
                    "confidence": 0.92,
                },
                "InvoiceId": {"type": "string", "valueString": "INV-2024-8841", "confidence": 0.98},
                "InvoiceDate": {"type": "date", "valueDate": "2024-09-22", "confidence": 0.95},
                "SubTotal": {
                    "type": "currency",
                    "valueCurrency": {"amount": 1250.0, "currencySymbol": "$"},
                    "confidence": 0.74,
                },
                "InvoiceTotal": {
                    "type": "currency",
                    "valueCurrency": {"amount": 1240.0, "currencyCode": "USD"},
                    "confidence": 0.71,
                },
                "Items": {
                    "type": "array",
                    "valueArray": [
                        {
                            "type": "object",
                            "valueObject": {
                                "Description": {"valueString": "Freight", "confidence": 0.96},
                                "Quantity": {"valueNumber": 1, "confidence": 0.9},
                                "Amount": {"valueCurrency": {"amount": 840.0}, "confidence": 0.95},
                            },
                        }
                    ],
                },
            }
        }
    ],
}


def test_azure_parse_maps_fields_currency_bbox_and_items() -> None:
    result = azure_di.parse_result(AZURE_RESULT)
    assert result.fields["vendor_name"].value == "Acme Logistics Ltd"
    assert result.fields["invoice_number"].confidence == 0.98
    assert result.fields["subtotal"].value == "1250.0"
    assert result.fields["currency"].value == "USD"
    assert result.fields["due_date"].value is None
    bbox = result.fields["vendor_name"].bbox
    assert bbox == {"page": 1, "x": 0.1, "y": 0.1, "w": 0.3, "h": 0.0273}
    assert len(result.line_items) == 1
    assert result.line_items[0].amount == "840.0"
    assert result.line_items[0].confidence["description"] == 0.96
    assert result.page_count == 1


def test_azure_analyze_submits_and_polls() -> None:
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.method)
        if request.method == "POST":
            assert request.headers["Ocp-Apim-Subscription-Key"] == "k"
            return httpx.Response(202, headers={"operation-location": "https://di/op/1"})
        if len(calls) == 2:
            return httpx.Response(200, json={"status": "running"}, headers={"retry-after": "0"})
        return httpx.Response(200, json={"status": "succeeded", "analyzeResult": AZURE_RESULT})

    settings = Settings(azure_di_endpoint="https://di", azure_di_key="k")
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        result = azure_di.analyze(b"%PDF-1.4", "application/pdf", settings, client, poll_interval=0)
    assert result["documents"]
    assert calls == ["POST", "GET", "GET"]


def test_retry_backs_off_on_429_then_succeeds() -> None:
    responses = [httpx.Response(429, headers={"retry-after": "1"}), httpx.Response(200)]
    slept: list[float] = []
    response = request_with_retry(lambda: responses.pop(0), sleep=slept.append)
    assert response.status_code == 200
    assert slept == [1.0]


def test_llm_fills_fields_with_validated_structured_output() -> None:
    answer = {
        "currency": {"value": "USD", "confidence": 0.9},
        "subtotal": {"value": "1250.00", "confidence": 0.8},
    }

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        assert body["generationConfig"]["responseMimeType"] == "application/json"
        assert set(body["generationConfig"]["responseSchema"]["properties"]) == {
            "currency",
            "subtotal",
        }
        return httpx.Response(
            200,
            json={
                "candidates": [{"content": {"parts": [{"text": json.dumps(answer)}]}}],
                "usageMetadata": {"promptTokenCount": 1800, "candidatesTokenCount": 60},
            },
        )

    settings = Settings(gemini_api_key="g", llm_model="gemini-3.6-flash")
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        result = llm.extract_fields(
            b"%PDF", "application/pdf", ["currency", "subtotal"], settings, client
        )
    assert result.values["subtotal"].value == "1250.00"
    assert result.input_tokens == 1800 and result.output_tokens == 60


def test_llm_unknown_model_is_a_permanent_error() -> None:
    # A retired model returns 404; retrying forever would only burn the job's attempts.
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(404, json={"error": {"status": "NOT_FOUND"}})

    settings = Settings(gemini_api_key="g", llm_model="gemini-retired")
    with (
        httpx.Client(transport=httpx.MockTransport(handler)) as client,
        pytest.raises(PermanentExtractionError, match="LLM_MODEL"),
    ):
        llm.extract_fields(b"%PDF", "application/pdf", ["currency"], settings, client)


def test_failed_llm_fallback_keeps_the_azure_result(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = Settings(
        extraction_mode="azure",
        azure_di_endpoint="https://di",
        azure_di_key="k",
        gemini_api_key="g",
    )
    monkeypatch.setattr(pipeline, "get_settings", lambda: settings)
    monkeypatch.setattr(azure_di, "analyze", lambda *args, **kwargs: AZURE_RESULT)
    calls: list[list[str]] = []

    def gemini_down(data: bytes, content_type: str, names: list[str], s: Settings) -> None:
        calls.append(names)
        raise ExtractionError("Gemini returned 503")

    monkeypatch.setattr(llm, "extract_fields", gemini_down)
    # threshold 1.0 makes every required field "weak", so the fallback is attempted
    result, usage, llm_model = pipeline.run_extraction(b"%PDF", "application/pdf", 1.0, True)
    assert calls, "the fallback should have been tried"
    assert llm_model is None
    assert [u.provider for u in usage] == ["azure"]
    assert result.fields["invoice_number"].value == "INV-2024-8841"
    assert result.fields["invoice_number"].source == "azure"


def test_llm_confidence_is_halved_when_value_is_not_in_ocr_text() -> None:
    text = "Vendor: Acme Logistics Ltd Total $1,240.00"
    assert (
        llm.grounded_confidence(
            "vendor_name", llm.FieldGuess(value="Acme Logistics Ltd", confidence=0.9), text
        )
        == 0.9
    )
    assert (
        llm.grounded_confidence("vendor_name", llm.FieldGuess(value="Globex", confidence=0.9), text)
        == 0.45
    )
    assert (
        llm.grounded_confidence("total_amount", llm.FieldGuess(value="1240", confidence=0.8), text)
        == 0.8
    )


def test_upload_is_checked_by_magic_bytes_not_name() -> None:
    assert sniff(b"%PDF-1.7 ...")[0] == "application/pdf"
    assert sniff(b"\x89PNG\r\n\x1a\n....")[0] == "image/png"
    with pytest.raises(UploadRejected):
        sniff(b"MZ\x90\x00 this is an exe called invoice.pdf")
    with pytest.raises(UploadRejected):
        inspect(b"%PDF-1.4 truncated garbage")  # right magic, unreadable body
    with pytest.raises(UploadRejected):
        inspect(b"%PDF-" + b"0" * (10 * 1024 * 1024))


def test_page_preview_keeps_greyscale_and_converts_other_modes_to_rgb() -> None:
    import io

    from PIL import Image

    def png_of(mode: str) -> bytes:
        buffer = io.BytesIO()
        Image.new(mode, (40, 30), 128 if mode == "L" else (10, 20, 30, 255)).save(buffer, "PNG")
        return buffer.getvalue()

    grey = Image.open(io.BytesIO(render_page(png_of("L"), "image/png", 1)))
    assert (grey.format, grey.mode, grey.size) == ("PNG", "L", (40, 30))
    rgba = Image.open(io.BytesIO(render_page(png_of("RGBA"), "image/png", 1)))
    assert (rgba.format, rgba.mode) == ("PNG", "RGB")
    with pytest.raises(IndexError):
        render_page(png_of("L"), "image/png", 2)
