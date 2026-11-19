"""Generate synthetic invoices (HTML templates → PDF with WeasyPrint) and their ground truth.

    uv run python -m eval.generate            # 30 eval documents → eval/docs + eval/ground_truth
    uv run python -m eval.generate --samples  # the 5 files in sample_data/ (+ .json ground truth)

Some documents are "printed and re-scanned": the PDF page is rasterised, rotated slightly, blurred
and noised, and saved as PNG/JPG. Everything is seeded, so the output is reproducible.
WeasyPrint needs Pango; see eval/README.md for a one-line Docker command.
"""

import argparse
import html
import io
import json
import random
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EVAL_DOCS = ROOT / "eval" / "docs"
EVAL_TRUTH = ROOT / "eval" / "ground_truth"
SAMPLES = ROOT / "sample_data"

VENDORS = [
    ("Northwind Office Supplies", "1200 Harbor Way, Seattle, WA 98101", "US-91-4410023"),
    ("Acme Logistics & Freight", "742 Evergreen Terrace, Springfield, OR 97477", "US-84-9201948"),
    ("Helios Cloud Hosting Ltd", "14 King Street, London EC2V 8EA", "GB219488390"),
    ("Bluebird Café", "88 Rue de Rivoli, 75004 Paris", "FR40123456789"),
    ("Verdant Landscaping", "55 Elm Road, Toronto, ON M4W 1A1", "CA123456789RT0001"),
    ("Kestrel Print Studio", "9 Market Square, Manchester M1 1AA", "GB998877665"),
    ("Orion IT Services GmbH", "Friedrichstraße 120, 10117 Berlin", "DE298765432"),
    ("Pinecrest Plumbing Co.", "301 Cedar Ave, Denver, CO 80203", "US-47-1102938"),
    ("Sakura Design Agency", "2-11-3 Shibuya, Tokyo 150-0002", "JP1234567890123"),
    ("Harbour Coffee Roasters", "12 Pier Road, Sydney NSW 2000", "AU51824753556"),
]
CUSTOMERS = [
    "Nexus Corp Finance",
    "Brightside Dental Group",
    "Maple & Oak Interiors",
    "Quantum Analytics LLC",
    "Riverbend Veterinary Clinic",
    "Summit Outdoor Gear",
]
ITEMS = [
    ("Copy paper A4, 80gsm (box of 5 reams)", Decimal("24.50")),
    ("Standard freight shipping - Zone 4", Decimal("840.00")),
    ("Fuel surcharge & handling", Decimal("400.00")),
    ("Managed VPS hosting - monthly", Decimal("189.00")),
    ("Object storage 500 GB", Decimal("42.75")),
    ("Flat white", Decimal("4.20")),
    ("Almond croissant", Decimal("3.80")),
    ("Lawn maintenance visit", Decimal("95.00")),
    ("Hedge trimming (per hour)", Decimal("55.00")),
    ("Business cards, 500 pcs", Decimal("68.00")),
    ("Brand identity workshop (half day)", Decimal("1250.00")),
    ("On-site IT support (per hour)", Decimal("120.00")),
    ("Laptop docking station", Decimal("219.99")),
    ("Emergency call-out fee", Decimal("150.00")),
    ("Copper pipe 15mm (per metre)", Decimal("7.35")),
    ("Single-origin beans 1kg", Decimal("38.00")),
]
CURRENCIES = {"USD": "$", "EUR": "€", "GBP": "£", "CAD": "CA$", "AUD": "A$", "JPY": "¥"}
TERMS = ["Net 30", "Net 15", "Due on receipt", "Net 45", "2/10 Net 30"]


def q(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


@dataclass
class Invoice:
    name: str
    template: str
    vendor: tuple[str, str, str]
    customer: str | None
    number: str
    issued: date
    due: date | None
    po: str | None
    currency: str
    items: list[tuple[str, Decimal, Decimal]]  # description, qty, unit price
    tax_rate: Decimal
    terms: str | None
    kind: str = "invoice"
    scan: str | None = None  # None | "png" | "jpg"
    date_format: str = "%Y-%m-%d"
    subtotal_override: Decimal | None = None  # print a wrong subtotal on purpose
    notes: list[str] = field(default_factory=list)

    @property
    def subtotal_true(self) -> Decimal:
        return q(sum((qty * price for _, qty, price in self.items), Decimal("0")))

    @property
    def subtotal(self) -> Decimal:
        return self.subtotal_override if self.subtotal_override is not None else self.subtotal_true

    @property
    def tax(self) -> Decimal:
        return q(self.subtotal * self.tax_rate)

    @property
    def total(self) -> Decimal:
        return q(self.subtotal + self.tax)

    def fmt_money(self, value: Decimal) -> str:
        symbol = CURRENCIES[self.currency]
        return f"{symbol}{value:,.2f}"

    def fmt_date(self, value: date) -> str:
        return value.strftime(self.date_format)

    def truth(self, file_name: str) -> dict[str, object]:
        return {
            "file": file_name,
            "source": "synthetic (eval/generate.py)",
            "license": "MIT, generated for this repo",
            "kind": self.kind,
            "scanned": self.scan is not None,
            "fields": {
                "vendor_name": self.vendor[0],
                "vendor_address": self.vendor[1],
                "vendor_tax_id": self.vendor[2],
                "customer_name": self.customer,
                "invoice_number": self.number,
                "invoice_date": self.issued.isoformat(),
                "due_date": self.due.isoformat() if self.due else None,
                "purchase_order": self.po,
                "currency": self.currency,
                "subtotal": f"{self.subtotal:.2f}",
                "tax_amount": f"{self.tax:.2f}" if self.tax_rate else None,
                "total_amount": f"{self.total:.2f}",
                "amount_due": f"{self.total:.2f}" if self.kind == "invoice" else None,
                "payment_terms": self.terms,
            },
            "line_items": [
                {
                    "description": d,
                    "quantity": str(qty.normalize()),
                    "unit_price": f"{price:.2f}",
                    "amount": f"{q(qty * price):.2f}",
                }
                for d, qty, price in self.items
            ],
            "notes": self.notes,
        }


# --- Templates -----------------------------------------------------------------------------

BASE_CSS = """
@page { size: A4; margin: 18mm; }
body { font-family: 'DejaVu Sans', sans-serif; font-size: 10pt; color: #1f2937; }
table { width: 100%; border-collapse: collapse; }
td, th { padding: 6px 4px; }
.right { text-align: right; }
.muted { color: #6b7280; }
"""


def _rows(inv: Invoice, cols: str = "full") -> str:
    out = []
    for description, qty, price in inv.items:
        amount = inv.fmt_money(q(qty * price))
        if cols == "receipt":
            out.append(
                f"<tr><td>{qty.normalize()} × {html.escape(description)}</td>"
                f"<td class='right'>{amount}</td></tr>"
            )
        else:
            out.append(
                f"<tr><td>{html.escape(description)}</td><td class='right'>{qty.normalize()}</td>"
                f"<td class='right'>{inv.fmt_money(price)}</td><td class='right'>{amount}</td></tr>"
            )
    return "\n".join(out)


def _totals(inv: Invoice, label_tax: str = "Tax") -> str:
    rate = f" ({inv.tax_rate * 100:.0f}%)" if inv.tax_rate else ""
    tax_row = (
        f"<tr><td>{label_tax}{rate}</td><td class='right'>{inv.fmt_money(inv.tax)}</td></tr>"
        if inv.tax_rate
        else ""
    )
    return (
        "<table style='width:45%;margin-left:auto;margin-top:16px'>"
        f"<tr><td>Subtotal</td><td class='right'>{inv.fmt_money(inv.subtotal)}</td></tr>"
        f"{tax_row}"
        f"<tr style='font-weight:bold;border-top:2px solid #111'><td>Total</td>"
        f"<td class='right'>{inv.fmt_money(inv.total)}</td></tr>"
        + (
            f"<tr><td>Amount due</td><td class='right'>{inv.fmt_money(inv.total)}</td></tr>"
            if inv.kind == "invoice"
            else ""
        )
        + "</table>"
    )


def _meta(inv: Invoice) -> str:
    rows = [f"<div>Invoice date: <b>{inv.fmt_date(inv.issued)}</b></div>"]
    if inv.due:
        rows.append(f"<div>Due date: <b>{inv.fmt_date(inv.due)}</b></div>")
    if inv.po:
        rows.append(f"<div>PO number: <b>{html.escape(inv.po)}</b></div>")
    return "".join(rows)


def tpl_modern(inv: Invoice) -> str:
    v = inv.vendor
    return f"""<html><head><style>{BASE_CSS}
    .band {{ background:#1d4ed8; color:white; padding:16px; border-radius:6px; }}
    th {{ background:#eff6ff; text-align:left; }}</style></head><body>
    <div class='band'><div style='font-size:18pt;font-weight:bold'>{html.escape(v[0])}</div>
    <div>{html.escape(v[1])}</div><div>Tax ID: {html.escape(v[2])}</div></div>
    <table style='margin-top:18px'><tr><td style='width:55%'>
    <div class='muted'>BILL TO</div><b>{html.escape(inv.customer or '')}</b></td>
    <td class='right'><div style='font-size:16pt;font-weight:bold'>INVOICE</div>
    <div>Invoice # <b>{html.escape(inv.number)}</b></div>{_meta(inv)}</td></tr></table>
    <table style='margin-top:18px'><tr><th>Description</th><th class='right'>Qty</th>
    <th class='right'>Unit price</th><th class='right'>Amount</th></tr>{_rows(inv)}</table>
    {_totals(inv)}
    <p class='muted' style='margin-top:30px'>Payment terms: {html.escape(inv.terms or '')}</p>
    </body></html>"""


def tpl_classic(inv: Invoice) -> str:
    v = inv.vendor
    return f"""<html><head><style>{BASE_CSS}
    body {{ font-family: 'DejaVu Serif', serif; }}
    th {{ border-bottom:1px solid #111; text-align:left; }}
    td {{ border-bottom:1px dotted #ccc; }}</style></head><body>
    <h1 style='text-align:center;letter-spacing:4px'>INVOICE</h1>
    <table><tr><td style='width:50%;border:none'><b>{html.escape(v[0])}</b><br>
    {html.escape(v[1])}<br>VAT/Tax No. {html.escape(v[2])}</td>
    <td style='border:none' class='right'>No. {html.escape(inv.number)}<br>{_meta(inv)}</td></tr></table>
    <p>Customer: {html.escape(inv.customer or '')}</p>
    <table><tr><th>Item</th><th class='right'>Quantity</th><th class='right'>Rate</th>
    <th class='right'>Line total</th></tr>{_rows(inv)}</table>
    {_totals(inv, 'VAT')}
    <p style='margin-top:24px'>Terms: {html.escape(inv.terms or '')}. Thank you for your business.</p>
    </body></html>"""


def tpl_minimal(inv: Invoice) -> str:
    v = inv.vendor
    return f"""<html><head><style>{BASE_CSS}
    body {{ font-size: 9.5pt; }} th {{ text-align:left; color:#6b7280; font-weight:normal; }}
    </style></head><body>
    <table><tr><td><div style='font-size:22pt'>{html.escape(v[0])}</div>
    <div class='muted'>{html.escape(v[1])} · {html.escape(v[2])}</div></td></tr></table>
    <hr><table><tr><td>Invoice {html.escape(inv.number)}</td><td class='right'>{_meta(inv)}</td></tr>
    <tr><td>For: {html.escape(inv.customer or '')}</td><td></td></tr></table><hr>
    <table><tr><th>Description</th><th class='right'>Qty</th><th class='right'>Price</th>
    <th class='right'>Amount</th></tr>{_rows(inv)}</table>
    {_totals(inv)}
    <p class='muted'>{html.escape(inv.terms or '')}</p></body></html>"""


def tpl_receipt(inv: Invoice) -> str:
    v = inv.vendor
    return f"""<html><head><style>
    @page {{ size: 80mm 200mm; margin: 5mm; }}
    body {{ font-family: 'DejaVu Sans Mono', monospace; font-size: 8.5pt; }}
    table {{ width:100%; border-collapse:collapse; }} .right {{ text-align:right; }}
    </style></head><body>
    <div style='text-align:center'><b>{html.escape(v[0])}</b><br>{html.escape(v[1])}<br>
    Tax ID {html.escape(v[2])}</div><hr>
    <div>Receipt: {html.escape(inv.number)}</div><div>Date: {inv.fmt_date(inv.issued)}</div><hr>
    <table>{_rows(inv, 'receipt')}</table><hr>
    <table><tr><td>Subtotal</td><td class='right'>{inv.fmt_money(inv.subtotal)}</td></tr>
    {f"<tr><td>Tax</td><td class='right'>{inv.fmt_money(inv.tax)}</td></tr>" if inv.tax_rate else ''}
    <tr><td><b>TOTAL {inv.currency}</b></td><td class='right'><b>{inv.fmt_money(inv.total)}</b></td></tr>
    </table><hr><div style='text-align:center'>Thank you!</div></body></html>"""


TEMPLATES = {
    "modern": tpl_modern,
    "classic": tpl_classic,
    "minimal": tpl_minimal,
    "receipt": tpl_receipt,
}


# --- Rendering -----------------------------------------------------------------------------


def render_pdf(inv: Invoice) -> bytes:
    from weasyprint import HTML

    return bytes(HTML(string=TEMPLATES[inv.template](inv)).write_pdf())


def rescan(pdf: bytes, fmt: str, rng: random.Random) -> bytes:
    """Simulate print-and-scan: rasterise at ~150 dpi, slight rotation, blur and noise."""
    import pypdfium2 as pdfium
    from PIL import Image, ImageFilter

    page = pdfium.PdfDocument(pdf)[0]
    image = page.render(scale=150 / 72).to_pil().convert("L")
    image = image.rotate(rng.uniform(-1.8, 1.8), expand=True, fillcolor=255)
    image = image.filter(ImageFilter.GaussianBlur(rng.uniform(0.3, 0.8)))
    noise = Image.effect_noise(image.size, rng.uniform(8, 18))
    image = Image.blend(image, noise, 0.08)
    buffer = io.BytesIO()
    if fmt == "jpg":
        image.convert("RGB").save(buffer, format="JPEG", quality=rng.randint(70, 85))
    else:
        image.save(buffer, format="PNG", optimize=True)
    return buffer.getvalue()


def write(inv: Invoice, docs_dir: Path, truth_dir: Path, rng: random.Random) -> Path:
    pdf = render_pdf(inv)
    if inv.scan:
        data, ext = rescan(pdf, inv.scan, rng), inv.scan
    else:
        data, ext = pdf, "pdf"
    docs_dir.mkdir(parents=True, exist_ok=True)
    truth_dir.mkdir(parents=True, exist_ok=True)
    path = docs_dir / f"{inv.name}.{ext}"
    path.write_bytes(data)
    (truth_dir / f"{inv.name}.json").write_text(
        json.dumps(inv.truth(path.name), indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    return path


# --- Document sets -------------------------------------------------------------------------


def random_invoice(i: int, rng: random.Random) -> Invoice:
    vendor = rng.choice(VENDORS)
    template = ["modern", "classic", "minimal", "receipt"][i % 4]
    receipt = template == "receipt"
    issued = date(2024, 1, 1) + timedelta(days=rng.randint(0, 330))
    currency = rng.choice(["USD", "EUR", "GBP", "CAD", "AUD"])
    items = [
        (desc, Decimal(rng.choice([1, 1, 1, 2, 3, 5, 10])), price)
        for desc, price in rng.sample(ITEMS, rng.randint(1, 3 if receipt else 7))
    ]
    return Invoice(
        name=f"synthetic-{i + 1:02d}-{template}",
        template=template,
        vendor=vendor,
        customer=None if receipt else rng.choice(CUSTOMERS),
        number=("R-" if receipt else rng.choice(["INV-", "", "A", "2024-"]))
        + str(rng.randint(1000, 99999)),
        issued=issued,
        due=None if receipt else issued + timedelta(days=rng.choice([15, 30, 45])),
        po=None if receipt or rng.random() < 0.5 else f"PO-{rng.randint(10000, 99999)}",
        currency=currency,
        items=items,
        tax_rate=rng.choice([Decimal("0"), Decimal("0.05"), Decimal("0.08"), Decimal("0.2")]),
        terms=None if receipt else rng.choice(TERMS),
        kind="receipt" if receipt else "invoice",
        scan=rng.choice([None, None, "png", "jpg"]) if i % 3 == 2 else None,
        date_format=rng.choice(["%Y-%m-%d", "%B %d, %Y", "%d %b %Y", "%d.%m.%Y"]),
    )


def sample_set() -> list[Invoice]:
    d = Decimal
    return [
        Invoice(
            "northwind-office-supplies",
            "modern",
            VENDORS[0],
            "Quantum Analytics LLC",
            "INV-2024-1042",
            date(2024, 9, 12),
            date(2024, 10, 12),
            "PO-55120",
            "USD",
            [
                ("Copy paper A4, 80gsm (box of 5 reams)", d(4), d("24.50")),
                ("Laptop docking station", d(2), d("219.99")),
            ],
            d("0.08"),
            "Net 30",
        ),
        Invoice(
            "acme-logistics-freight",
            "classic",
            VENDORS[1],
            "Nexus Corp Finance",
            "INV-2024-8841",
            date(2024, 9, 22),
            date(2024, 10, 22),
            "PO-99120",
            "USD",
            [
                ("Standard freight shipping - Zone 4", d(1), d("840.00")),
                ("Fuel surcharge & handling", d(1), d("400.00")),
            ],
            d("0"),
            "Net 30",
            subtotal_override=d("1250.00"),
            notes=["Printed subtotal 1250.00 does not match the line items (1240.00)."],
        ),
        Invoice(
            "helios-cloud-hosting",
            "minimal",
            VENDORS[2],
            "Brightside Dental Group",
            "HCH-77310",
            date(2024, 8, 1),
            date(2024, 8, 31),
            None,
            "GBP",
            [
                ("Managed VPS hosting - monthly", d(3), d("189.00")),
                ("Object storage 500 GB", d(1), d("42.75")),
            ],
            d("0.2"),
            "Net 30",
            scan="png",
            date_format="%d %b %Y",
        ),
        Invoice(
            "bluebird-cafe-receipt",
            "receipt",
            VENDORS[3],
            None,
            "R-20931",
            date(2024, 9, 18),
            None,
            None,
            "EUR",
            [("Flat white", d(2), d("4.20")), ("Almond croissant", d(2), d("3.80"))],
            d("0.1"),
            None,
            kind="receipt",
            scan="jpg",
            date_format="%d.%m.%Y",
        ),
        Invoice(
            "verdant-landscaping",
            "modern",
            VENDORS[4],
            "Maple & Oak Interiors",
            "VL-1187",
            date(2024, 9, 30),
            date(2024, 9, 15),
            None,
            "CAD",
            [
                ("Lawn maintenance visit", d(4), d("95.00")),
                ("Hedge trimming (per hour)", d(3), d("55.00")),
            ],
            d("0.05"),
            "Net 15",
            date_format="%B %d, %Y",
            notes=["Due date printed before the invoice date."],
        ),
    ]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--samples", action="store_true", help="write sample_data/ instead")
    parser.add_argument("--count", type=int, default=30)
    parser.add_argument("--seed", type=int, default=20241119)
    args = parser.parse_args()
    rng = random.Random(args.seed)
    if args.samples:
        for inv in sample_set():
            print(write(inv, SAMPLES, SAMPLES, rng))
    else:
        for i in range(args.count):
            print(write(random_invoice(i, rng), EVAL_DOCS, EVAL_TRUTH, rng))


if __name__ == "__main__":
    main()
