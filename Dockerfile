# 潮痕 Tideline —— 单镜像：前端构建产物由 FastAPI 托管
# 目标平台：威联通 NAS Container Station（x86/ARM 均可）

FROM node:22-alpine AS frontend
ARG NPM_REGISTRY=https://registry.npmjs.org
WORKDIR /build
COPY frontend/package*.json ./
RUN npm config set registry $NPM_REGISTRY && npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.11-slim
ARG PYPI_INDEX=https://pypi.org/simple
ENV UV_DEFAULT_INDEX=$PYPI_INDEX
WORKDIR /srv/backend
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
COPY backend/pyproject.toml backend/uv.lock* ./
RUN uv sync --frozen --no-dev || uv sync --no-dev
COPY backend/app ./app
# 前端静态文件放到 main.py 约定的位置：data_dir 的上一级 /srv/backend/static
COPY --from=frontend /build/dist ./static

ENV TIDELINE_DATA_DIR=/srv/backend/data
VOLUME /srv/backend/data
EXPOSE 8000
CMD ["uv", "run", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
