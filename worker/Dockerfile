# The ingestion worker. Build from the repo root:
#   docker compose --profile worker build worker
# It reads its settings from .env.supabase (DATABASE_URL, SUPABASE_URL,
# SUPABASE_SERVICE_ROLE_KEY) and keeps the embedding model in the "models" volume.
FROM python:3.12.16-slim-trixie

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app
RUN useradd --create-home --uid 10001 worker

# Same layout as the repo, so the model cache is /app/.cache (core/core/embed.py).
COPY constraints.txt ./
COPY core ./core
COPY worker ./worker
RUN pip install --no-cache-dir -c constraints.txt -e ./core -e ./worker \
    && mkdir -p /app/.cache \
    && chown worker:worker /app/.cache

# Extra root certificates, for a network that re-signs HTTPS (an antivirus or a proxy):
# put the .crt files in certs/ before building. They are never committed.
COPY certs/ /usr/local/share/ca-certificates/extra/
RUN update-ca-certificates

USER worker
CMD ["python", "-m", "worker"]
