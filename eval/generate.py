"""Generate synthetic invoices (drawn straight to PDF with the standard PDF fonts) and their ground truth.

    uv run python -m eval.generate            # 30 eval documents → eval/docs + eval/ground_truth
    uv run python -m eval.generate --samples  # the 5 files in sample_data/ (+ .json ground truth)

Some documents are "printed and re-scanned": the PDF page is rasterised, rotated slightly, blurred
and noised, and saved as PNG/JPG. Everything is seeded, so the output is reproducible.
"""

import argparse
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


# --- PDF writer ----------------------------------------------------------------------------
# A tiny PDF writer that uses the 14 standard PDF fonts (no embedding, WinAnsi encoding), so the
# generator runs anywhere Python runs: no Pango, no browser, no network. Text is real text, so
# PDFs have a text layer like most invoices sent by accounting software.

FONTS = {
    "H": "Helvetica",
    "HB": "Helvetica-Bold",
    "T": "Times-Roman",
    "TB": "Times-Bold",
    "C": "Courier",
    "CB": "Courier-Bold",
}
A4 = (595.28, 841.89)
INK = (0.12, 0.16, 0.22)
MUTED = (0.42, 0.45, 0.50)
WHITE = (1.0, 1.0, 1.0)
_NARROW = set(" ,.:;'!|()[]/-ilIjtf")
_WIDE = set("MWmw@%")


def text_width(text: str, font: str, size: float) -> float:
    """Advance width in points. Exact for Courier; close approximation for Helvetica/Times
    (digits and currency symbols are exact, which is what right-aligned columns contain)."""
    if font.startswith("C"):
        return 0.6 * size * len(text)
    digit = 0.556 if font.startswith("H") else 0.5
    total = 0.0
    for ch in text:
        if ch.isdigit() or ch in "$£€¥":
            total += digit
        elif ch in _NARROW:
            total += digit / 2
        elif ch in _WIDE:
            total += 0.85
        elif ch.isupper():
            total += 0.68
        else:
            total += 0.5 if font.startswith("H") else 0.45
    return total * size


def _pdf_string(text: str) -> bytes:
    raw = text.encode("cp1252", errors="replace")
    return b"(" + raw.replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)") + b")"


class Page:
    """One page. Coordinates are measured from the top-left corner, in points."""

    def __init__(self, size: tuple[float, float] = A4) -> None:
        self.width, self.height = size
        self.ops: list[bytes] = []

    def text(
        self,
        x: float,
        y: float,
        value: str,
        font: str = "H",
        size: float = 10,
        align: str = "left",
        color: tuple[float, float, float] = INK,
    ) -> None:
        if align == "right":
            x -= text_width(value, font, size)
        elif align == "center":
            x -= text_width(value, font, size) / 2
        r, g, b = color
        self.ops.append(
            f"BT /{font} {size:g} Tf {r:.3f} {g:.3f} {b:.3f} rg {x:.2f} {self.height - y:.2f} Td ".encode()
            + _pdf_string(value)
            + b" Tj ET"
        )

    def rect(
        self, x: float, y: float, w: float, h: float, fill: tuple[float, float, float]
    ) -> None:
        r, g, b = fill
        self.ops.append(
            f"{r:.3f} {g:.3f} {b:.3f} rg {x:.2f} {self.height - y - h:.2f} {w:.2f} {h:.2f} re f".encode()
        )

    def line(self, x1: float, y: float, x2: float, width: float = 0.6, gray: float = 0.2) -> None:
        self.ops.append(
            f"{gray:.2f} G {width:.2f} w {x1:.2f} {self.height - y:.2f} m "
            f"{x2:.2f} {self.height - y:.2f} l S".encode()
        )

    def to_pdf(self) -> bytes:
        content = b"\n".join(self.ops)
        font_ids = {key: 5 + i for i, key in enumerate(FONTS)}
        fonts = " ".join(f"/{key} {obj} 0 R" for key, obj in font_ids.items())
        objects = [
            b"<< /Type /Catalog /Pages 2 0 R >>",
            b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {self.width:.2f} {self.height:.2f}] "
            f"/Resources << /Font << {fonts} >> >> /Contents 4 0 R >>".encode(),
            f"<< /Length {len(content)} >>\nstream\n".encode() + content + b"\nendstream",
            *(
                f"<< /Type /Font /Subtype /Type1 /BaseFont /{name} "
                "/Encoding /WinAnsiEncoding >>".encode()
                for name in FONTS.values()
            ),
        ]
        out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets = []
        for number, body in enumerate(objects, start=1):
            offsets.append(len(out))
            out += f"{number} 0 obj\n".encode() + body + b"\nendobj\n"
        xref = len(out)
        out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
        out += b"".join(f"{offset:010d} 00000 n \n".encode() for offset in offsets)
        out += (
            f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n"
        ).encode()
        return bytes(out)


# --- Templates -----------------------------------------------------------------------------

LEFT, RIGHT = 51.0, 544.0
COLS = {"qty": 330.0, "price": 430.0, "amount": RIGHT}


def _meta_lines(inv: Invoice) -> list[str]:
    lines = [f"Invoice date: {inv.fmt_date(inv.issued)}"]
    if inv.due:
        lines.append(f"Due date: {inv.fmt_date(inv.due)}")
    if inv.po:
        lines.append(f"PO number: {inv.po}")
    return lines


def _items(
    page: Page, inv: Invoice, y: float, labels: tuple[str, str, str, str], font: str, bold: str
) -> float:
    page.text(LEFT + 4, y, labels[0], bold, 9.5)
    for label, key in zip(labels[1:], ("qty", "price", "amount"), strict=True):
        page.text(COLS[key] - 4, y, label, bold, 9.5, "right")
    page.line(LEFT, y + 6, RIGHT, 0.8)
    y += 22
    for description, qty, price in inv.items:
        page.text(LEFT + 4, y, description, font, 10)
        page.text(COLS["qty"] - 4, y, str(qty.normalize()), font, 10, "right")
        page.text(COLS["price"] - 4, y, inv.fmt_money(price), font, 10, "right")
        page.text(COLS["amount"] - 4, y, inv.fmt_money(q(qty * price)), font, 10, "right")
        page.line(LEFT, y + 7, RIGHT, 0.3, 0.8)
        y += 20
    return y


def _totals_block(
    page: Page, inv: Invoice, y: float, font: str, bold: str, tax_label: str
) -> float:
    x_label, x_value = 340.0, RIGHT - 4
    y += 14
    page.text(x_label, y, "Subtotal", font, 10)
    page.text(x_value, y, inv.fmt_money(inv.subtotal), font, 10, "right")
    if inv.tax_rate:
        y += 18
        page.text(x_label, y, f"{tax_label} ({inv.tax_rate * 100:.0f}%)", font, 10)
        page.text(x_value, y, inv.fmt_money(inv.tax), font, 10, "right")
    y += 10
    page.line(x_label - 4, y, RIGHT, 1.6, 0.05)
    y += 16
    page.text(x_label, y, "Total", bold, 11)
    page.text(x_value, y, inv.fmt_money(inv.total), bold, 11, "right")
    if inv.kind == "invoice":
        y += 18
        page.text(x_label, y, "Amount due", font, 10)
        page.text(x_value, y, inv.fmt_money(inv.total), font, 10, "right")
    return y


def tpl_modern(inv: Invoice) -> Page:
    page, v = Page(), inv.vendor
    page.rect(LEFT, 51, RIGHT - LEFT, 86, (0.114, 0.306, 0.847))
    page.text(LEFT + 16, 82, v[0], "HB", 18, color=WHITE)
    page.text(LEFT + 16, 102, v[1], "H", 10, color=WHITE)
    page.text(LEFT + 16, 118, f"Tax ID: {v[2]}", "H", 10, color=WHITE)
    page.text(LEFT, 172, "BILL TO", "H", 8.5, color=MUTED)
    page.text(LEFT, 187, inv.customer or "", "HB", 10.5)
    page.text(RIGHT, 172, "INVOICE", "HB", 16, "right")
    page.text(RIGHT, 192, f"Invoice # {inv.number}", "H", 10, "right")
    for i, line in enumerate(_meta_lines(inv)):
        page.text(RIGHT, 208 + 15 * i, line, "H", 10, "right")
    page.rect(LEFT, 262, RIGHT - LEFT, 20, (0.937, 0.965, 1.0))
    y = _items(page, inv, 276, ("Description", "Qty", "Unit price", "Amount"), "H", "HB")
    y = _totals_block(page, inv, y, "H", "HB", "Tax")
    page.text(LEFT, y + 50, f"Payment terms: {inv.terms or ''}", "H", 9.5, color=MUTED)
    return page


def tpl_classic(inv: Invoice) -> Page:
    page, v = Page(), inv.vendor
    page.text(A4[0] / 2, 84, "I N V O I C E", "TB", 22, "center")
    page.text(LEFT, 130, v[0], "TB", 12)
    page.text(LEFT, 146, v[1], "T", 10.5)
    page.text(LEFT, 162, f"VAT/Tax No. {v[2]}", "T", 10.5)
    page.text(RIGHT, 130, f"No. {inv.number}", "T", 10.5, "right")
    for i, line in enumerate(_meta_lines(inv)):
        page.text(RIGHT, 146 + 16 * i, line, "T", 10.5, "right")
    page.text(LEFT, 212, f"Customer: {inv.customer or ''}", "T", 11)
    y = _items(page, inv, 250, ("Item", "Quantity", "Rate", "Line total"), "T", "TB")
    y = _totals_block(page, inv, y, "T", "TB", "VAT")
    page.text(LEFT, y + 44, f"Terms: {inv.terms or ''}. Thank you for your business.", "T", 10.5)
    return page


def tpl_minimal(inv: Invoice) -> Page:
    page, v = Page(), inv.vendor
    page.text(LEFT, 84, v[0], "H", 22)
    page.text(LEFT, 104, f"{v[1]} · {v[2]}", "H", 9.5, color=MUTED)
    page.line(LEFT, 120, RIGHT, 0.5, 0.6)
    page.text(LEFT, 142, f"Invoice {inv.number}", "H", 10)
    page.text(LEFT, 158, f"For: {inv.customer or ''}", "H", 10)
    for i, line in enumerate(_meta_lines(inv)):
        page.text(RIGHT, 142 + 15 * i, line, "H", 10, "right")
    page.line(LEFT, 196, RIGHT, 0.5, 0.6)
    y = _items(page, inv, 222, ("Description", "Qty", "Price", "Amount"), "H", "H")
    y = _totals_block(page, inv, y, "H", "HB", "Tax")
    page.text(LEFT, y + 40, inv.terms or "", "H", 9.5, color=MUTED)
    return page


def _wrap(text: str, width: int) -> list[str]:
    lines, current = [], ""
    for word in text.split(" "):
        if current and len(current) + 1 + len(word) > width:
            lines.append(current)
            current = word
        else:
            current = f"{current} {word}".strip()
    return [*lines, current]


def tpl_receipt(inv: Invoice) -> Page:
    page, v = Page((226.77, 566.93)), inv.vendor
    left, right, mid, size = 14.0, 212.77, 113.4, 7.5
    y = 30.0

    def row(label: str, value: str = "", font: str = "C") -> None:
        nonlocal y
        page.text(left, y, label, font, size)
        if value:
            page.text(right, y, value, font, size, "right")
        y += 11

    def rule() -> None:
        nonlocal y
        page.text(mid, y, "-" * 44, "C", size, "center")
        y += 11

    page.text(mid, y, v[0], "CB", 9, "center")
    y += 13
    for line in [*_wrap(v[1], 44), f"Tax ID {v[2]}"]:
        page.text(mid, y, line, "C", size, "center")
        y += 11
    rule()
    row(f"Receipt: {inv.number}")
    row(f"Date: {inv.fmt_date(inv.issued)}")
    rule()
    for description, qty, price in inv.items:
        lines = _wrap(f"{qty.normalize()} × {description}", 30)
        row(lines[0], inv.fmt_money(q(qty * price)))
        for extra in lines[1:]:
            row("  " + extra)
    rule()
    row("Subtotal", inv.fmt_money(inv.subtotal))
    if inv.tax_rate:
        row("Tax", inv.fmt_money(inv.tax))
    row(f"TOTAL {inv.currency}", inv.fmt_money(inv.total), "CB")
    rule()
    page.text(mid, y + 4, "Thank you!", "C", size, "center")
    return page


TEMPLATES = {
    "modern": tpl_modern,
    "classic": tpl_classic,
    "minimal": tpl_minimal,
    "receipt": tpl_receipt,
}


# --- Rendering -----------------------------------------------------------------------------


def render_pdf(inv: Invoice) -> bytes:
    return TEMPLATES[inv.template](inv).to_pdf()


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
