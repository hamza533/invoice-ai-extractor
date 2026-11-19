"""Turn raw extracted strings into canonical values: ISO dates, 2-dp decimals, ISO currency codes.

The same functions are used for extraction, manual corrections and the evaluation, so a value
compares equal no matter where it came from.
"""

import re
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from app.fields import FIELDS_BY_NAME

_DATE_FORMATS = (
    "%Y-%m-%d",
    "%d/%m/%Y",
    "%m/%d/%Y",
    "%d.%m.%Y",
    "%d-%m-%Y",
    "%Y/%m/%d",
    "%d %b %Y",
    "%d %B %Y",
    "%b %d, %Y",
    "%B %d, %Y",
    "%b %d %Y",
    "%d-%b-%Y",
    "%d/%m/%y",
    "%m/%d/%y",
)

_SYMBOL_TO_CODE = {"$": "USD", "€": "EUR", "£": "GBP", "¥": "JPY", "₹": "INR", "RM": "MYR"}


def parse_date(raw: str | None) -> date | None:
    if raw is None:
        return None
    text = " ".join(raw.replace(",", ", ").split()).replace(" ,", ",")
    for fmt in _DATE_FORMATS:
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def parse_amount(raw: str | int | float | Decimal | None) -> Decimal | None:
    if raw is None:
        return None
    if isinstance(raw, int | float | Decimal):
        return Decimal(str(raw))
    text = raw.strip()
    negative = text.startswith("-") or (text.startswith("(") and text.endswith(")"))
    text = re.sub(r"[^\d.,]", "", text)
    if not text:
        return None
    if "," in text and "." in text:
        # Whichever separator comes last is the decimal separator.
        if text.rfind(",") > text.rfind("."):
            text = text.replace(".", "").replace(",", ".")
        else:
            text = text.replace(",", "")
    elif "," in text:
        head, _, tail = text.rpartition(",")
        text = f"{head.replace(',', '')}.{tail}" if len(tail) in (1, 2) else text.replace(",", "")
    elif text.count(".") > 1:
        head, _, tail = text.rpartition(".")
        text = f"{head.replace('.', '')}.{tail}"
    try:
        value = Decimal(text)
    except InvalidOperation:
        return None
    return -value if negative else value


def money(value: Decimal) -> str:
    return str(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def normalize_currency(raw: str | None) -> str | None:
    if raw is None:
        return None
    text = raw.strip()
    if text in _SYMBOL_TO_CODE:
        return _SYMBOL_TO_CODE[text]
    match = re.search(r"\b([A-Za-z]{3})\b", text)
    if match:
        return match.group(1).upper()
    for symbol, code in _SYMBOL_TO_CODE.items():
        if symbol in text:
            return code
    return text.upper() or None


def normalize_text(raw: str | None) -> str | None:
    if raw is None:
        return None
    text = " ".join(raw.split())
    return text or None


def normalize_quantity(raw: str | int | float | Decimal | None) -> str | None:
    value = parse_amount(raw)
    if value is None:
        return None
    normalized = value.normalize()
    return format(normalized, "f")


def normalize_field(name: str, raw: str | None) -> str | None:
    """Canonical string for a header field. Unparseable dates/amounts are kept as typed so the
    validation rules can flag them instead of silently dropping the value."""
    if raw is None or not str(raw).strip():
        return None
    kind = FIELDS_BY_NAME[name].kind
    if kind == "date":
        parsed = parse_date(raw)
        return parsed.isoformat() if parsed else normalize_text(raw)
    if kind == "amount":
        amount = parse_amount(raw)
        return money(amount) if amount is not None else normalize_text(raw)
    if kind == "currency":
        return normalize_currency(raw)
    return normalize_text(raw)


def comparable(name: str, value: str | None) -> str | None:
    """Value used for exact-match comparison in the evaluation and duplicate detection:
    case-insensitive and whitespace-insensitive for text."""
    normalized = normalize_field(name, value)
    if normalized is None:
        return None
    if FIELDS_BY_NAME[name].kind == "text":
        return normalized.casefold()
    return normalized
