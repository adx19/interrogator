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

# Extra root certificates, for a network that re-signs HTTPS (an antivirus or a proxy):
# put the .crt files in certs/ before building. They are never committed. They go in first
# because pip downloads over HTTPS too. pip, httpx and requests ship their own certificate
# list, so each is pointed at the system one, which now includes them.
COPY certs/ /usr/local/share/ca-certificates/extra/
RUN update-ca-certificates
ENV PIP_CERT=/etc/ssl/certs/ca-certificates.crt     SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt     REQUESTS_CA_BUNDLE=/etc/ssl/certs/ca-certificates.crt

# Same layout as the repo, so the model cache is /app/.cache (core/core/embed.py).
COPY constraints.txt ./
COPY core ./core
COPY worker ./worker
RUN pip install --no-cache-dir -c constraints.txt -e ./core -e ./worker \
    && mkdir -p /app/.cache \
    && chown worker:worker /app/.cache

USER worker
CMD ["python", "-m", "worker"]
