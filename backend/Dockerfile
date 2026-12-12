FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

# Run as a user without root rights. /runner-jobs is where the test runner's job volume is
# mounted (docker-compose.yml): a new volume takes this owner and mode, so the runner, in group
# 10001, can write into the job folders.
RUN useradd --create-home --uid 10001 appuser \
    && install -d -o appuser -g appuser -m 0770 /runner-jobs
USER appuser

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
