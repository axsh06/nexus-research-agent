FROM node:24-alpine AS ui
WORKDIR /web
ENV NEXT_TELEMETRY_DISABLED=1
COPY frontend/package*.json ./
RUN npm ci
COPY frontend .
RUN npm run build
FROM python:3.13-slim
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app app
COPY --from=ui /web/out docs
USER 10001
CMD ["uvicorn","app.main:api","--host","0.0.0.0"]
