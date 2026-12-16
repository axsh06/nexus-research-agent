FROM python:3.13-slim
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app app
COPY docs docs
USER 10001
CMD ["uvicorn","app.main:api","--host","0.0.0.0"]
