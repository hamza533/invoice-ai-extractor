"""The 14 invoice header fields (SPEC section 6) and how each one is typed."""

from dataclasses import dataclass
from typing import Literal

FieldKind = Literal["text", "date", "amount", "currency"]


@dataclass(frozen=True)
class FieldDef:
    name: str
    label: str
    kind: FieldKind
    azure_key: str | None  # name in Azure's prebuilt-invoice output
    required: bool


FIELDS: tuple[FieldDef, ...] = (
    FieldDef("vendor_name", "Vendor name", "text", "VendorName", True),
    FieldDef("vendor_address", "Vendor address", "text", "VendorAddress", False),
    FieldDef("vendor_tax_id", "Vendor tax ID", "text", "VendorTaxId", False),
    FieldDef("customer_name", "Customer name", "text", "CustomerName", False),
    FieldDef("invoice_number", "Invoice number", "text", "InvoiceId", True),
    FieldDef("invoice_date", "Invoice date", "date", "InvoiceDate", True),
    FieldDef("due_date", "Due date", "date", "DueDate", False),
    FieldDef("purchase_order", "PO number", "text", "PurchaseOrder", False),
    # Azure has no currency field: it comes from the currencyCode of the totals.
    FieldDef("currency", "Currency", "currency", None, True),
    FieldDef("subtotal", "Subtotal", "amount", "SubTotal", True),
    FieldDef("tax_amount", "Tax amount", "amount", "TotalTax", False),
    FieldDef("total_amount", "Total amount", "amount", "InvoiceTotal", True),
    FieldDef("amount_due", "Amount due", "amount", "AmountDue", False),
    FieldDef("payment_terms", "Payment terms", "text", "PaymentTerm", False),
)

FIELD_NAMES: tuple[str, ...] = tuple(f.name for f in FIELDS)
FIELDS_BY_NAME: dict[str, FieldDef] = {f.name: f for f in FIELDS}
REQUIRED_FIELDS: frozenset[str] = frozenset(f.name for f in FIELDS if f.required)
LINE_ITEM_COLUMNS: tuple[str, ...] = ("description", "quantity", "unit_price", "amount")
