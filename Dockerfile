FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV PIP_NO_CACHE_DIR=1

WORKDIR /app

RUN addgroup --system app && adduser --system --ingroup app app

COPY apps/api_py /app/apps/api_py
# Checkout permissions belong to the host user. The runtime user must be able
# to read/traverse the public source copied into this image, even from 0600/0700.
RUN chmod -R a+rX /app/apps/api_py \
    && pip install --upgrade pip && pip install /app/apps/api_py

WORKDIR /app/apps/api_py
USER app

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:4000/health/ready', timeout=3).read()"

# Run Alembic migration on every container start before serving traffic.
# `alembic upgrade head` is idempotent: when the DB is already at head it is
# a no-op (a few hundred ms). When new revisions exist they apply atomically
# behind Alembic's advisory lock, so multi-instance rollouts don't race.
# If migration fails the container exits non-zero — Render will restart it
# and surface the error in logs, which is the correct behavior: we'd rather
# fail loud than serve traffic against a schema the code can't read.
CMD ["sh", "-c", "python scripts/migrate.py && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-4000} --proxy-headers --forwarded-allow-ips \"${FORWARDED_ALLOW_IPS:-127.0.0.1}\""]

# Revision metadata is last so a new release preserves dependency build caches.
ARG GIT_COMMIT=development
LABEL org.opencontainers.image.revision=${GIT_COMMIT}
