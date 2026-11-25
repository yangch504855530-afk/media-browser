#!/usr/bin/env python3
"""
Media Browser 前端编译与内联工具 (Frontend Builder)
将 frontend/ 目录下的 index.html, styles/main.css, src/main.js
组装并内联回根目录的 media_browser.py 中的 HTML_PAGE 常量。
"""

import sys
import subprocess
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
FRONTEND_DIR = REPO_ROOT / "frontend"
INDEX_HTML = FRONTEND_DIR / "index.html"
MAIN_CSS = FRONTEND_DIR / "styles" / "main.css"
MAIN_JS = FRONTEND_DIR / "src" / "main.js"
MEDIA_BROWSER_PY = REPO_ROOT / "media_browser.py"

def build(check_only: bool = False, update_py: bool = True) -> str:
    if not INDEX_HTML.exists():
        raise FileNotFoundError(f"Missing {INDEX_HTML}")
    if not MAIN_CSS.exists():
        raise FileNotFoundError(f"Missing {MAIN_CSS}")
    if not MAIN_JS.exists():
        raise FileNotFoundError(f"Missing {MAIN_JS}")

    html_tpl = INDEX_HTML.read_text(encoding="utf-8")
    css = MAIN_CSS.read_text(encoding="utf-8").strip()
    js = MAIN_JS.read_text(encoding="utf-8").strip()

    # Syntax check on JS using node if available
    try:
        proc = subprocess.run(
            ["node", "--check"],
            input=js,
            text=True,
            capture_output=True,
            check=True
        )
    except FileNotFoundError:
        print("Warning: node not found, skipping JS syntax check", file=sys.stderr)
    except subprocess.CalledProcessError as e:
        print(f"Error: JS syntax check failed:\n{e.stderr or e.stdout}", file=sys.stderr)
        sys.exit(1)

    # Inlining
    assembled_html = html_tpl.replace("/* __INLINE_CSS__ */", css)
    assembled_html = assembled_html.replace("/* __INLINE_JS__ */", js)

    if check_only:
        print("Frontend syntax and build check passed successfully.")
        return assembled_html

    if update_py:
        py_content = MEDIA_BROWSER_PY.read_text(encoding="utf-8")
        start_token = "HTML_PAGE = r'''"
        end_token = "'''"
        start_idx = py_content.find(start_token)
        if start_idx == -1:
            raise ValueError(f"Could not find '{start_token}' in {MEDIA_BROWSER_PY}")
        start_idx += len(start_token)
        end_idx = py_content.find(end_token, start_idx)
        if end_idx == -1:
            raise ValueError(f"Could not find closing '{end_token}' in {MEDIA_BROWSER_PY}")

        new_py_content = py_content[:start_idx] + assembled_html.strip() + py_content[end_idx:]
        MEDIA_BROWSER_PY.write_text(new_py_content, encoding="utf-8")
        print(f"Successfully compiled frontend and updated {MEDIA_BROWSER_PY} ({len(assembled_html)} chars)")

    return assembled_html

if __name__ == "__main__":
    check_mode = "--check" in sys.argv
    build(check_only=check_mode, update_py=not check_mode)
