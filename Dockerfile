FROM node:24-alpine AS ui
WORKDIR /build
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --create-home pulseops && mkdir /data && chown pulseops /data
COPY pulseops ./pulseops
COPY --from=ui /build/dist ./frontend/dist
ENV PYTHONDONTWRITEBYTECODE=1 PULSE_DATA=/data PULSE_NETWORK=compose
USER pulseops
CMD ["python","-m","uvicorn","pulseops.main:app","--host","0.0.0.0","--port","8013","--no-access-log"]
