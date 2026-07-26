from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """全部配置走环境变量或 backend/.env，前缀 TIDELINE_。"""

    model_config = SettingsConfigDict(env_prefix="TIDELINE_", env_file=".env", extra="ignore")

    # 数据目录：SQLite 库文件与上传的原始材料都落在这里（NAS 部署时挂载为卷）
    data_dir: Path = Path("./data")

    # 单用户密码。为空时视为本地开发模式，跳过鉴权。
    password: str = ""
    # 会话 cookie 签名密钥，部署时必须改
    secret_key: str = "dev-secret-change-me"
    session_max_age: int = 60 * 60 * 24 * 30  # 30 天

    # AI provider：auto | api | claude_cli | bridge | echo
    # auto = 有 API key 用 API；否则本机有 claude CLI 就用 CLI（走订阅）；再否则占位
    # bridge = 转发到远端桥接服务（跑在能用 Claude Code CLI 的机器上），用于本机无法直连 Anthropic 的部署
    ai_provider: str = "auto"
    bridge_url: str = ""
    bridge_token: str = ""
    anthropic_api_key: str = ""
    response_model: str = "claude-sonnet-5"
    digest_model: str = "claude-haiku-4-5-20251001"
    # claude CLI 模式下用别名（CLI 解析到最新版本）；回应质量是产品命门，默认 opus，
    # 想用最强可设 TIDELINE_CLI_RESPONSE_MODEL=fable（注意高级模型额度消耗更快）
    cli_response_model: str = "opus"
    cli_digest_model: str = "haiku"
    # 桥接主机的默认 CLI 引擎（claude | codex），NAS 端未随请求指定时生效
    bridge_cli: str = "claude"
    # codex CLI（ChatGPT 订阅）模式的模型与推理力度（模型名以 codex 登录账号实际可用为准）
    codex_response_model: str = "gpt-5.6-sol"
    codex_digest_model: str = "gpt-5.4-mini"
    codex_response_effort: str = "medium"
    codex_digest_effort: str = "low"
    # 发给视觉模型前图片长边降采样上限（决策 11）
    vision_max_px: int = 1024
    # 回应时注入的邻近材料数量（前后各 N 条）
    neighbor_window: int = 3
    # 回应时注入的最近对话轮数
    recent_events: int = 12
    # SSE 心跳间隔（秒）：流式回应等待上游时定期发注释行，前端据此判断链路存活
    sse_heartbeat_seconds: int = 15
    # 上游（bridge/CLI/API）停滞超时（秒）：超过则终止本次回应并保存已生成部分
    ai_stall_timeout_seconds: int = 180

    @property
    def db_path(self) -> Path:
        return self.data_dir / "tideline.db"

    @property
    def media_dir(self) -> Path:
        return self.data_dir / "media"

    @property
    def thumb_dir(self) -> Path:
        return self.data_dir / "thumbs"

    @property
    def auth_enabled(self) -> bool:
        return bool(self.password)


settings = Settings()
