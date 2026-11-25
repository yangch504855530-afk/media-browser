# Media Browser 前端工程化与设计系统

本项目前端已实现 **“开发态解耦模块化 + 交付态单文件内联”** 的双轨架构。

---

## 目录结构

```
media-browser/
├── frontend/                     # 前端工程源码（开发态）
│   ├── index.html                # 页面 HTML 结构骨架（含 __INLINE_CSS__ / __INLINE_JS__ 占位符）
│   ├── styles/
│   │   └── main.css              # 现代化设计系统（基于 CSS 变量、Pro 暗色主题与玻璃拟态）
│   ├── src/
│   │   └── main.js               # 核心交互与状态机（审阅、画廊、播放器、AI 任务抽屉）
│   ├── build.py                  # 一键编译与内联工具（语法检查 + 自动写回 media_browser.py）
│   └── README.md                 # 本说明文档
└── media_browser.py              # 根目录单文件运行入口（保持零依赖、100% 测试契约兼容）
```

---

## 编译与内联工作流

在 `frontend/` 目录下修改 HTML、CSS 或 JS 后，运行构建脚本即可同步更新 `media_browser.py`：

```bash
# 语法检查与一键编译写回
python3 frontend/build.py

# 仅做语法与格式校验，不修改 media_browser.py
python3 frontend/build.py --check
```

构建脚本会自动调用 `node --check` 校验 JS 语法，并保障所有占位符与 DOM 锚点完整。

---

## Calicat MCP 协同规范

本项目已在 Antigravity 与 Cursor 中配置 **Calicat MCP Server**：
- **MCP 服务地址**：`https://www.calicat.cn/mcp`
- **设计事实源**：在 Calicat 编辑器中打开媒体浏览器原型后，AI 可通过 `get_meta_data` 与 `get_design_data` 获取图层尺寸、间距、配色 Token 与自动布局定义。
- **视觉回归验证**：通过 `get_screenshots` 获取设计图层高清截图，与无头浏览器页面截图比对，确保 100% 视觉还原。

---

## 自动化测试保障

每次前端改动后，请执行契约回归测试：

```bash
PYTHONPATH=. pytest tests/test_homepage_ui_contract.py -v
PYTHONPATH=. pytest tests/ -k "not ffmpeg" -v
```
