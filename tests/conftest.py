import atexit
import os
import shutil
import tempfile

# ===================== 测试防污染（P0） =====================
# 必须在 import media_browser 之前生效：模块导入时会读取配置目录里的
# settings.json 并解析默认 CACHE_DIR（本机 %APPDATA%\Media Browser\settings.json
# 曾把 cache_dir 指向真实大目录 F:\cache，导致 /health 统计超时）。
# 同时固定绕过代理：测试全部走 127.0.0.1 回环，严禁被系统代理劫持。
os.environ["NO_PROXY"] = "127.0.0.1,localhost"
os.environ["no_proxy"] = "127.0.0.1,localhost"
_MB_TEST_CONFIG_DIR = tempfile.mkdtemp(prefix="mb-test-config-")
_MB_TEST_CACHE_DIR = tempfile.mkdtemp(prefix="mb-test-cache-")
os.environ["MB_CONFIG_DIR"] = _MB_TEST_CONFIG_DIR
os.environ["MB_CACHE_DIR"] = _MB_TEST_CACHE_DIR
atexit.register(shutil.rmtree, _MB_TEST_CONFIG_DIR, True)
atexit.register(shutil.rmtree, _MB_TEST_CACHE_DIR, True)

import pytest

pytest_plugins = ["conftest_gallery_e2e"]

import media_browser as mb


@pytest.fixture(autouse=True)
def _reset_scan_preset_state(monkeypatch):
    """各用例互不污染 MB_SCAN_PRESETS / 扫描根 / 硬件转码全局状态。"""
    monkeypatch.delenv("MB_SCAN_PRESETS", raising=False)
    monkeypatch.delenv("MB_AUTO_SCAN", raising=False)
    monkeypatch.setenv("MB_FFMPEG_HW", "off")
    mb._invalidate_ffmpeg_hw_cache()
    mb.bootstrap_scan_configuration()
    yield
    mb._invalidate_ffmpeg_hw_cache()


def pytest_configure(config):
    config.addinivalue_line("markers", "ffmpeg: needs ffmpeg/ffprobe in PATH")
    config.addinivalue_line("markers", "e2e: Playwright browser tests (needs playwright + chromium)")


@pytest.fixture
def ffmpeg_available() -> bool:
    return bool(shutil.which("ffmpeg") and shutil.which("ffprobe"))
