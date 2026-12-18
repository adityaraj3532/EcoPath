FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 ECOPATH_MODE=school
COPY backend/requirements.txt backend/requirements.txt
RUN python -m pip install --no-cache-dir -r backend/requirements.txt && useradd --system --no-create-home ecopath
COPY backend/app/ backend/app/
COPY data/ data/
COPY EcoRoute.html .
RUN chmod -R a+rX /app
USER ecopath
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=10s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health',timeout=7)"
CMD ["python","-m","uvicorn","backend.app.preview:app","--host","0.0.0.0","--port","8000"]
