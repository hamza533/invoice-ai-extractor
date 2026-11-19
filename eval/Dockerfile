# Only for regenerating the synthetic documents (WeasyPrint needs Pango system libraries).
#   docker build -t invoice-eval eval && docker run --rm -v "$PWD:/src" invoice-eval
FROM python:3.12.8-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends \
      libpango-1.0-0 libpangoft2-1.0-0 libharfbuzz-subset0 fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir --default-timeout=180 "weasyprint==63.1" "pypdfium2>=4.30,<6" \
      "pillow>=11.1,<12"
WORKDIR /src
CMD ["sh", "-c", "python -m eval.generate --samples && python -m eval.generate"]
