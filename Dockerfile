FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOST=0.0.0.0 \
    PORT=8080 \
    DATABASE_PATH=/data/gruscionary.sqlite3

WORKDIR /app

COPY index.html style.css main.js god.jpg server.py ./

RUN mkdir -p /data \
    && useradd --system --uid 10001 --no-create-home app \
    && chown -R app:app /app /data

USER app

EXPOSE 8080
VOLUME ["/data"]

CMD ["python", "server.py"]
