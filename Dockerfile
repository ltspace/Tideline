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
ARG NPM_REGISTRY=https://registry.npmjs.org
# 装 Claude Code CLI 作为 AI 后端（走订阅 OAuth token，见 .env 的 CLAUDE_CODE_OAUTH_TOKEN）
ARG INSTALL_CLAUDE_CLI=false
ENV UV_DEFAULT_INDEX=$PYPI_INDEX
WORKDIR /srv/backend
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
# node 运行时从官方 node 镜像拷贝（与 slim 同为 glibc，可直接复用）
COPY --from=node:22-bookworm-slim /usr/local/bin/node /usr/local/bin/node
COPY --from=node:22-bookworm-slim /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN if [ "$INSTALL_CLAUDE_CLI" = "true" ]; then \
      ln -sf /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm && \
      npm config set registry $NPM_REGISTRY && \
      npm install -g @anthropic-ai/claude-code && \
      claude --version; \
    fi
COPY backend/pyproject.toml backend/uv.lock* ./
RUN uv sync --frozen --no-dev || uv sync --no-dev
COPY backend/app ./app
# 前端静态文件放到 main.py 约定的位置：data_dir 的上一级 /srv/backend/static
COPY --from=frontend /build/dist ./static

ENV TIDELINE_DATA_DIR=/srv/backend/data
VOLUME /srv/backend/data
EXPOSE 8000
CMD ["uv", "run", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
