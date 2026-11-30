"""Upload checks by real file type (magic bytes) and size, safe page counting and page previews."""

import io

import pypdfium2 as pdfium
from PIL import Image

MAX_FILE_BYTES = 10 * 1024 * 1024
MAX_FILES_PER_BATCH = 20
MAX_PREVIEW_PAGES = 20
Image.MAX_IMAGE_PIXELS = 60_000_000  # refuse decompression bombs

MAGIC = (
    (b"%PDF-", "application/pdf", "pdf"),
    (b"\x89PNG\r\n\x1a\n", "image/png", "png"),
    (b"\xff\xd8\xff", "image/jpeg", "jpg"),
)


class UploadRejected(ValueError):
    pass


def sniff(data: bytes) -> tuple[str, str]:
    """Return (content_type, extension) from the file's leading bytes, ignoring its name."""
    for signature, content_type, extension in MAGIC:
        if data.startswith(signature):
            return content_type, extension
    raise UploadRejected("This type of file isn't supported. Please use a PDF, JPG or PNG.")


def inspect(data: bytes) -> tuple[str, str, int]:
    """Validate an upload. Returns (content_type, extension, page_count)."""
    if not data:
        raise UploadRejected("This file is empty.")
    if len(data) > MAX_FILE_BYTES:
        raise UploadRejected("This file is too large. Files can be up to 10 MB.")
    content_type, extension = sniff(data)
    try:
        if content_type == "application/pdf":
            pdf = pdfium.PdfDocument(data)
            try:
                pages = len(pdf)
            finally:
                pdf.close()
            if pages == 0:
                raise UploadRejected("This PDF has no pages.")
            return content_type, extension, pages
        with Image.open(io.BytesIO(data)) as image:
            image.verify()
        return content_type, extension, 1
    except UploadRejected:
        raise
    except Exception as exc:
        raise UploadRejected("This file looks damaged, so we couldn't open it.") from exc


def render_page(data: bytes, content_type: str, page: int, scale: float = 1.6) -> bytes:
    """PNG of one page (1-based) for the review screen."""
    if content_type == "application/pdf":
        pdf = pdfium.PdfDocument(data)
        try:
            if not 1 <= page <= min(len(pdf), MAX_PREVIEW_PAGES):
                raise IndexError(page)
            image = pdf[page - 1].render(scale=scale).to_pil()
        finally:
            pdf.close()
    else:
        if page != 1:
            raise IndexError(page)
        image = Image.open(io.BytesIO(data))
        image.load()
    # Greyscale scans stay greyscale (RGB triples the data), and a fast zlib level replaces
    # `optimize=True`, which took ~50 s for one scanned page on the demo host's small CPU
    # share; level 3 is ~40x faster and still smaller than the old output.
    if image.mode not in ("L", "RGB"):
        image = image.convert("RGB")
    buffer = io.BytesIO()
    image.save(buffer, format="PNG", compress_level=3)
    return buffer.getvalue()
