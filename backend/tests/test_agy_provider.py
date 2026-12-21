from __future__ import annotations

import io
import json
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app import bridge_server
from app.config import settings
from app.db import Base, get_db
from app.routers import system as system_router
from app.schemas import ModelsIn
from app.services import ai as ai_service
from app.services import appsettings
from app.services.ai import (
    BUILTIN_AGY_MODELS,
    AgyCliProvider,
    DigestDelta,
    ResponseContext,
    _parse_digest_delta,
    parse_agy_models_output,
)


def _make_ctx(photo: Path | None = None) -> ResponseContext:
    return ResponseContext(
        project_name="2026 五一・日本",
        project_background="京都之行",
        digest_lines=["[fact] 5月1日抵达京都"],
        current_photo=photo,
        current_material_desc="站台照片",
        neighbor_texts=["(05-01 14:00) 在车站买了雨伞"],
        recent_dialogue=[("user", "当时在下雨"), ("assistant", "雨声和绿色站台")],
        latest_input="我好像买错了方向",
    )


def test_builtin_catalog_has_all_23_models_and_parses_new_slugs() -> None:
    assert len(BUILTIN_AGY_MODELS) == 23
    ids = [m["id"] for m in BUILTIN_AGY_MODELS]
    assert len(set(ids)) == 23
    assert "gemini-4-neon-high" in ids
    assert "gemini-4-hydrogen-low" in ids
    assert "gemini-pro-orchestrator-neon" in ids
    assert "claude-opus-5-5-high" in ids
    assert "claude-sonnet-5-5-low" in ids

    sample_out = (
        "Fetching available models...\n"
        "claude-sonnet-5-5-low\tClaude Sonnet 5.5 (Low)\n"
        "gemini-4-neon-high\tGemini Neon (High)\n"
        "gemini-5-nova-high\tGemini Nova (High)\n"
    )
    parsed = parse_agy_models_output(sample_out)
    assert [m["id"] for m in parsed] == [
        "gemini-4-neon-high",
        "claude-sonnet-5-5-low",
        "gemini-5-nova-high",
    ]
    assert parsed[0]["group"] == "Gemini Neon"
    assert parsed[1]["group"] == "Claude (AGY)"
    assert parsed[2]["group"] == "Gemini 其他"


def test_parse_digest_delta_handles_clean_fenced_and_invalid_json() -> None:
    clean = '{"new_entries":[{"category":"fact","content":"下雨","source_event_ids":[1]}],"retract_ids":[2]}'
    assert _parse_digest_delta(clean) == DigestDelta(
        new_entries=[{"category": "fact", "content": "下雨", "source_event_ids": [1]}],
        retract_ids=[2],
    )

    fenced = "```json\n" + clean + "\n```\n补充说明"
    assert len(_parse_digest_delta(fenced).new_entries) == 1
    assert _parse_digest_delta("not json at all") == DigestDelta()


class _FakePipe:
    def __init__(self, lines: list[str] | None = None) -> None:
        self._lines = list(lines or [])
        self.written: list[str] = []
        self.closed = False

    def write(self, data: str) -> None:
        self.written.append(data)

    def flush(self) -> None:
        pass

    def close(self) -> None:
        self.closed = True

    def __iter__(self):
        return iter(self._lines)


class _FakePopen:
    def __init__(self, stdout_lines: list[str], stderr_lines: list[str] | None = None, rc: int = 0) -> None:
        self.stdin = _FakePipe()
        self.stdout = _FakePipe(stdout_lines)
        self.stderr = _FakePipe(stderr_lines)
        self._rc = rc
        self.killed = False

    def poll(self):
        return self._rc

    def wait(self, timeout=None):
        return self._rc

    def kill(self):
        self.killed = True


def test_agy_provider_streams_deltas_with_photo_and_cleans_workspace(tmp_path: Path, monkeypatch) -> None:
    photo = tmp_path / "source.jpg"
    Image.new("RGB", (64, 48), (120, 160, 200)).save(photo, "JPEG")

    captured: dict = {}

    def fake_popen(args, **kwargs):
        cwd = Path(kwargs["cwd"])
        captured["args"] = args
        captured["cwd"] = cwd
        captured["env"] = kwargs["env"]
        captured["agent_md"] = (cwd / ".agents" / "agents" / "tideline-respond" / "agent.md").read_text(
            encoding="utf-8"
        )
        captured["photo_exists_during_run"] = (cwd / "current_photo.jpg").is_file()
        captured["git_dir_exists"] = (cwd / ".git").is_dir()
        proc = _FakePopen(
            stdout_lines=[
                json.dumps({"event": "init", "conversation_id": "c1"}) + "\n",
                json.dumps(
                    {
                        "event": "step_update",
                        "step_update": {"step_type": "agent_response", "text_delta": "听起来"},
                    }
                )
                + "\n",
                json.dumps(
                    {
                        "event": "step_update",
                        "step_update": {"step_type": "agent_response", "text_delta": "那场雨很大。"},
                    }
                )
                + "\n",
                json.dumps(
                    {
                        "event": "result",
                        "result": {"status": "SUCCESS", "response": "听起来那场雨很大。"},
                    }
                )
                + "\n",
            ]
        )
        captured["proc"] = proc
        return proc

    monkeypatch.setenv("ANTIGRAVITY_CONVERSATION_ID", "should-be-stripped")
    monkeypatch.setenv("AGY_TEST_VAR", "should-be-stripped")
    monkeypatch.setattr(ai_service, "resolve_agy_executable", lambda _cfg="": r"C:\fake\agy.exe")
    monkeypatch.setattr(ai_service.subprocess, "Popen", fake_popen)

    provider = AgyCliProvider(use_app_settings=False)
    chunks = list(provider.stream_response(_make_ctx(photo=photo), model="gemini-4-carbon-high"))

    assert chunks == ["听起来", "那场雨很大。"]
    assert captured["photo_exists_during_run"] is True
    assert captured["git_dir_exists"] is True
    assert "excludeDefaultComponents: true" in captured["agent_md"]
    assert "  - read_file" in captured["agent_md"]
    assert "--model" in captured["args"]
    assert "gemini-4-carbon-high" in captured["args"]
    assert "ANTIGRAVITY_CONVERSATION_ID" not in captured["env"]
    assert "AGY_TEST_VAR" not in captured["env"]
    assert captured["env"]["AGY_CLI_DISABLE_AUTO_UPDATE"] == "true"

    sent_payload = json.loads(captured["proc"].stdin.written[0])
    assert str(captured["cwd"] / "current_photo.jpg") in sent_payload["message"]["content"]
    assert not captured["cwd"].exists()


def test_agy_provider_raises_on_error_result_and_cleans_workspace(monkeypatch) -> None:
    captured: dict = {}

    def fake_popen(args, **kwargs):
        captured["cwd"] = Path(kwargs["cwd"])
        captured["agent_md"] = (
            captured["cwd"] / ".agents" / "agents" / "tideline-digest" / "agent.md"
        ).read_text(encoding="utf-8")
        return _FakePopen(
            stdout_lines=[
                json.dumps(
                    {
                        "event": "result",
                        "result": {"status": "ERROR", "error": "invalid model"},
                    }
                )
                + "\n"
            ]
        )

    monkeypatch.setattr(ai_service, "resolve_agy_executable", lambda _cfg="": r"C:\fake\agy.exe")
    monkeypatch.setattr(ai_service.subprocess, "Popen", fake_popen)

    provider = AgyCliProvider(use_app_settings=False)
    with pytest.raises(RuntimeError, match="invalid model"):
        provider.extract_digest("项目", [{"id": 1, "content": "x"}], [], model="bad-model")

    assert "tools: []" in captured["agent_md"]
    assert not captured["cwd"].exists()


def test_system_status_and_models_validation(monkeypatch) -> None:
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)

    def _session_local():
        return Session(engine)

    monkeypatch.setattr(appsettings, "SessionLocal", _session_local)
    monkeypatch.setattr(settings, "ai_provider", "agy")
    monkeypatch.setattr(
        system_router,
        "probe_agy",
        lambda force=False: {
            "available": True,
            "version": "1.5.32",
            "account": "u@example.com",
            "detail": "agy 1.5.32，已登录 u@example.com",
            "default_response_model": "gemini-4-neon-high",
            "default_digest_model": "gemini-4-hydrogen-low",
            "models": list(BUILTIN_AGY_MODELS),
        },
    )

    with Session(engine) as db:
        st = system_router.system_status(refresh=False, db=db)
        assert st["agy"]["available"] is True
        assert len(st["agy"]["models"]) == 23
        assert st["models"] == {"response_model": "", "digest_model": ""}

        res = system_router.set_models(
            ModelsIn(
                response_model="claude-opus-5-5-high",
                digest_model="gemini-4-hydrogen-medium",
            )
        )
        assert res["ok"] is True
        assert res["models"] == {
            "response_model": "claude-opus-5-5-high",
            "digest_model": "gemini-4-hydrogen-medium",
        }

        st2 = system_router.system_status(refresh=False, db=db)
        assert st2["models"] == {
            "response_model": "claude-opus-5-5-high",
            "digest_model": "gemini-4-hydrogen-medium",
        }

    with pytest.raises(HTTPException) as exc_info:
        system_router.set_models(ModelsIn(response_model="nonexistent-model"))
    assert exc_info.value.status_code == 422


def test_bridge_server_v3_protocol_and_legacy_engine_compat(monkeypatch) -> None:
    calls: dict = {}

    class _FakeAgyProvider:
        def stream_response(self, ctx, *, model=""):
            calls["respond_model"] = model
            calls["latest_input"] = ctx.latest_input
            yield "你好，"
            yield "世界"

        def extract_digest(self, project_name, new_events, existing_entries, *, model=""):
            calls["digest_model"] = model
            return DigestDelta(new_entries=[{"category": "fact", "content": "ok", "source_event_ids": [1]}])

    fake_agy = {
        "available": True,
        "version": "1.5.32",
        "account": "u@example.com",
        "detail": "agy 1.5.32，已登录 u@example.com",
        "default_response_model": "gemini-4-neon-high",
        "default_digest_model": "gemini-4-hydrogen-low",
        "models": list(BUILTIN_AGY_MODELS),
    }
    monkeypatch.setattr(settings, "bridge_token", "test-secret")
    monkeypatch.setattr(bridge_server, "_provider", _FakeAgyProvider())
    monkeypatch.setattr(bridge_server, "probe_agy", lambda force=False: fake_agy)

    client = TestClient(bridge_server.app)

    r_pub = client.get("/health")
    assert r_pub.status_code == 200
    assert r_pub.json() == {"ok": True, "protocol": 3}

    r_auth = client.get("/health", headers={"X-Bridge-Token": "test-secret"})
    assert r_auth.status_code == 200
    body = r_auth.json()
    assert body["protocol"] == 3
    assert len(body["agy"]["models"]) == 23
    assert body["default_engine"] == "agy"
    assert "agy" in body["engines"]

    r_resp = client.post(
        "/respond",
        headers={"X-Bridge-Token": "test-secret"},
        json={
            "project_name": "测试",
            "latest_input": "雨天站台",
            "engine": "codex",  # 旧版 v2 NAS 字段，应被忽略而非 400
            "response_model": "gemini-helium-high",
        },
    )
    assert r_resp.status_code == 200
    assert calls["respond_model"] == "gemini-helium-high"
    assert '"delta": "你好，"' in r_resp.text
    assert '"done": true' in r_resp.text

    r_dig = client.post(
        "/digest",
        headers={"X-Bridge-Token": "test-secret"},
        json={
            "project_name": "测试",
            "new_events": [{"id": 1, "content": "雨"}],
            "existing_entries": [],
            "engine": "claude",  # 旧版 v2 NAS 字段，应被忽略
            "digest_model": "gemini-4-hydrogen-low",
        },
    )
    assert r_dig.status_code == 200
    assert calls["digest_model"] == "gemini-4-hydrogen-low"
    assert len(r_dig.json()["new_entries"]) == 1
