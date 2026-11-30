"""Business rules (SPEC section 3.4). Pure functions: no database, no I/O.

Duplicate detection needs a query, so the caller passes the matching document (if any) in.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Literal

from app.fields import FIELDS_BY_NAME, REQUIRED_FIELDS
from app.normalize import money, parse_amount, parse_date

TOLERANCE = Decimal("0.01")

# ISO 4217 active codes.
ISO_4217 = frozenset(
    """AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BOV BRL BSD
    BTN BWP BYN BZD CAD CDF CHE CHF CHW CLF CLP CNY COP COU CRC CUC CUP CVE CZK DJF DKK DOP DZD
    EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR
    ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD
    MMK MNT MOP MRU MUR MVR MWK MXN MXV MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR
    PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SLL SOS SRD SSP STN SVC SYP SZL
    THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD USN UYI UYU UYW UZS VED VES VND VUV WST XAF
    XAG XAU XBA XBB XBC XBD XCD XDR XOF XPD XPF XPT XSU XTS XUA XXX YER ZAR ZMW ZWG ZWL""".split()
)

Severity = Literal["error", "warning"]


@dataclass(frozen=True)
class Issue:
    rule: str
    field: str | None
    message: str
    severity: Severity


@dataclass(frozen=True)
class Rules:
    line_items_sum: bool = True
    totals: bool = True
    dates: bool = True
    duplicate: bool = True
    currency: bool = True


@dataclass(frozen=True)
class DuplicateMatch:
    invoice_number: str
    filename: str
    created_at: str


def validate(
    values: Mapping[str, str | None],
    line_amounts: Sequence[str | None],
    rules: Rules,
    duplicate_of: DuplicateMatch | None = None,
) -> list[Issue]:
    issues: list[Issue] = []

    for name in sorted(REQUIRED_FIELDS):
        if not values.get(name):
            label = FIELDS_BY_NAME[name].label
            issues.append(
                Issue(
                    "required_missing",
                    name,
                    f"We couldn't find the {label.lower()}. Please type it in from the invoice.",
                    "error",
                )
            )

    subtotal = parse_amount(values.get("subtotal"))
    tax = parse_amount(values.get("tax_amount"))
    total = parse_amount(values.get("total_amount"))

    if rules.line_items_sum and line_amounts and subtotal is not None:
        amounts = [parse_amount(a) for a in line_amounts]
        if all(a is not None for a in amounts):
            items_total = sum((a for a in amounts if a is not None), Decimal("0"))
            diff = items_total - subtotal
            if abs(diff) > TOLERANCE:
                issues.append(
                    Issue(
                        "line_items_sum",
                        "subtotal",
                        f"The line items add up to {money(items_total)}, but the subtotal says "
                        f"{money(subtotal)} ({money(abs(diff))} apart). Check the line amounts "
                        "and the subtotal.",
                        "error",
                    )
                )
        else:
            issues.append(
                Issue(
                    "line_items_sum",
                    None,
                    "One of the line amounts isn't a number. Please correct it.",
                    "error",
                )
            )

    if rules.totals and subtotal is not None and total is not None:
        expected = subtotal + (tax or Decimal("0"))
        if abs(expected - total) > TOLERANCE:
            tax_text = money(tax) if tax is not None else "0.00"
            issues.append(
                Issue(
                    "totals",
                    "total_amount",
                    f"The subtotal {money(subtotal)} plus tax {tax_text} makes "
                    f"{money(expected)}, but the total says {money(total)}. Check these amounts.",
                    "error",
                )
            )

    for name in ("subtotal", "tax_amount", "total_amount", "amount_due"):
        raw = values.get(name)
        if raw and parse_amount(raw) is None:
            label = FIELDS_BY_NAME[name].label
            message = f"The {label.lower()} “{raw}” isn't a number. Enter it like 1250.00."
            issues.append(Issue("totals", name, message, "error"))

    if rules.dates:
        invoice_date = _check_date(values, "invoice_date", issues)
        due_date = _check_date(values, "due_date", issues)
        if invoice_date and due_date and due_date < invoice_date:
            issues.append(
                Issue(
                    "due_date",
                    "due_date",
                    f"The due date ({_human(due_date)}) is before the invoice date "
                    f"({_human(invoice_date)}). Check both dates.",
                    "error",
                )
            )

    if rules.currency:
        currency = values.get("currency")
        if currency and currency.upper() not in ISO_4217:
            issues.append(
                Issue(
                    "currency",
                    "currency",
                    f"“{currency}” isn't a currency we recognise. Use a three-letter code "
                    "such as USD, EUR or GBP.",
                    "error",
                )
            )

    if rules.duplicate and duplicate_of is not None:
        issues.append(
            Issue(
                "duplicate",
                "invoice_number",
                f"This looks like a copy of invoice {duplicate_of.invoice_number} "
                f"({duplicate_of.filename}, added {duplicate_of.created_at}): same vendor, "
                "invoice number and total. Reject it if it's a duplicate.",
                "error",
            )
        )

    return issues


def _check_date(values: Mapping[str, str | None], name: str, issues: list[Issue]) -> date | None:
    raw = values.get(name)
    if not raw:
        return None
    parsed = parse_date(raw)
    if parsed is None:
        label = FIELDS_BY_NAME[name].label
        message = f"We couldn't read the {label.lower()} “{raw}”. Please pick the date again."
        issues.append(Issue("date_parse", name, message, "error"))
    return parsed


def _human(d: date) -> str:
    """12 Sep 2024: unambiguous in every locale, unlike 09/12/2024."""
    return f"{d.day} {d:%b %Y}"
