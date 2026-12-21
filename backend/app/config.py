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

    # AI provider：auto | agy | bridge | echo
    # auto = 本机检测到 agy CLI 就走 Antigravity CLI（走订阅）；否则占位回应（echo）
    # bridge = 转发到远端桥接服务（跑在装有 agy CLI 的机器上），用于部署机无法直连 Antigravity 的场景
    ai_provider: str = "auto"
    bridge_url: str = ""
    bridge_token: str = ""
    # Antigravity CLI（agy）可执行文件路径（留空则自动探测 PATH 与常见安装位置）
    agy_bin: str = ""
    # AGY 默认模型（可在应用内「服务状态」页按全量 AGY 模型列表热切换）
    agy_response_model: str = "gemini-4-neon-high"
    agy_digest_model: str = "gemini-4-hydrogen-low"
    # 可选：显式覆盖 reasoning effort（留空则跟随模型 slug 自带的思考等级）
    agy_response_effort: str = ""
    agy_digest_effort: str = ""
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
