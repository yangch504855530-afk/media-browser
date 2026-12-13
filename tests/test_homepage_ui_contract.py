"""首页嵌入式 HTML/JS 契约回归：扫描根 UI、审阅筛选、关键函数完整性。"""

from __future__ import annotations

import html as html_mod
import json
import re
import subprocess
import tempfile

import pytest

import media_browser as mb


def _build_homepage_text() -> str:
    presets_json = json.dumps(mb.get_scan_presets(), ensure_ascii=False)
    return (
        open(mb.os.path.join(mb.os.path.dirname(mb.__file__), 'templates', 'index.html'), encoding='utf-8').read().replace("__MB_ROOT_DIR__", html_mod.escape(mb.get_scan_root()))
        .replace("__MB_CACHE_DIR__", html_mod.escape(mb.CACHE_DIR))
        .replace("__MB_CACHE_DIR_JSON__", json.dumps(mb.CACHE_DIR, ensure_ascii=False))
        .replace("__THUMB_COUNT__", str(mb.THUMB_COUNT))
        .replace("__MB_CULL_INTRO_SKIP__", str(mb.CULL_INTRO_SKIP_SECONDS))
        .replace("__APP_VERSION__", html_mod.escape(mb.APP_VERSION))
        .replace("__MB_SCAN_READONLY__", "true" if mb.scan_root_readonly() else "false")
        .replace(
            "__MB_SCAN_PRESET_MODE__",
            "true" if mb.scan_presets_enabled() else "false",
        )
        .replace("__MB_SCAN_PRESETS_JSON__", presets_json)
    )


def _extract_main_script(html: str) -> str:
    m = re.search(r"<script>\s*(.*?)\s*</script>\s*</body>", html, re.S)
    assert m, "embedded script block missing"
    return m.group(1)


@pytest.fixture()
def homepage_html() -> str:
    return _build_homepage_text()


def test_scan_root_dom_markers_unchanged(homepage_html: str):
    """页眉扫描根结构：文本框、预设下拉、应用按钮（与 v1.3 契约一致）。"""
    for marker in (
        'id="scanRootRow"',
        'id="scanRootInput"',
        'id="scanRootPreset"',
        'id="applyScanRoot"',
        'id="scanRootLabel"',
        'id="mbDrawerScanRootBlock"',
        'id="scanRootPresetDrawer"',
        'id="applyScanRootDrawer"',
    ):
        assert marker in homepage_html, marker


def test_cache_dir_ui_contract(homepage_html: str):
    js = _extract_main_script(homepage_html)
    for marker in (
        'id="cacheDirRow"',
        'id="cacheDirInput"',
        'id="applyCacheDir"',
        'id="cacheDirStatus"',
        "__MB_CACHE_DIR__",
    ):
        if marker == "__MB_CACHE_DIR__":
            assert marker not in homepage_html
        else:
            assert marker in homepage_html, marker
    assert "let MB_CACHE_DIR =" in js
    assert "function mbApplyCacheDirSwitch()" in js
    assert "fetch('/api/set-cache-dir'" in js
    assert "function mbRestartScanUi(statusText)" in js
    assert "mbRestartScanUi('缓存目录已切换" in js


def test_review_filter_kept_and_pending_labels(homepage_html: str):
    """v1.4.1：筛选区待审阅/已审阅；卡片仍用待审/保留文案。"""
    assert 'data-filter="pending"' in homepage_html
    assert 'data-filter="kept"' in homepage_html
    assert 'data-filter="deleted"' in homepage_html
    assert 'data-filter="invalid"' in homepage_html
    assert ">待审阅</button>" in homepage_html
    assert ">已审阅</button>" in homepage_html
    assert "if (ft === 'kept') return getWorkReviewTag(w.id) === 'kept';" in homepage_html
    assert "if (ft === 'deleted') return getWorkReviewTag(w.id) === 'deleted';" in homepage_html
    js = _extract_main_script(homepage_html)
    assert "tag === 'deleted' ? '待删除' : '待定'" in js
    assert 'id="mbGalReview"' in homepage_html
    assert 'id="mbGalPending"' in homepage_html
    assert 'id="mbGalQueueDelete"' in homepage_html
    assert ">保留</button>" in homepage_html


def test_deep_directory_navigation_ui_contract(homepage_html: str):
    js = _extract_main_script(homepage_html)
    for marker in (
        'id="advDirectory"',
        'id="mobAdvDirectory"',
        "function mbSyncDirectoryOptions()",
        "item.relative_path",
        "advDirectory",
    ):
        assert marker in homepage_html or marker in js, marker
    assert "onchange=\"applyAdvancedFilters()\"" in homepage_html
    assert "rel.startsWith(advDirectory + '/')" in js


def test_recycle_bin_ui_contract_requires_restore(homepage_html: str):
    """The production page exposes restore actions and no permanent-delete entry."""
    js = _extract_main_script(homepage_html)
    assert 'id="mbTrashDeleteSelected"' in homepage_html
    assert ">恢复所选</button>" in homepage_html
    assert ">恢复全部</button>" in homepage_html
    assert "fetch('/api/recycle/restore'" in js
    assert "永久删除待删除视频" not in homepage_html
    assert "/api/delete-trash/delete-selected" not in js
    assert "/api/delete-trash/retry-all" not in js
    assert "/api/recycle/purge" not in js
    # Regression: non-ASCII UI strings must not be persisted as literal question marks.
    assert "'??? '" not in js
    assert "'???'" not in js


def test_v2_personal_asset_ui_contract(homepage_html: str):
    js = _extract_main_script(homepage_html)
    assert 'id="preferenceSummary"' in homepage_html
    assert 'id="refreshPreferenceSummary"' in homepage_html
    assert "function mbPatchReviewVideo(item, patch)" in js
    assert "function getVideoReviewTag(item)" in js
    assert "function loadPreferenceSummary()" in js
    assert "fetch('/api/preferences/summary'" in js
    assert 'data-current-video-rating="' in js
    assert "function setCurrentVideoRating(rating)" in js
    assert "function advanceToNextVideoAfterDecision()" in js
    assert "advanceToNextVideoAfterDecision();" in js
    assert "firstVideoIdx" in js
    assert "/^[0-5]$/.test(e.key)" in js
    assert "setCurrentVideoRating(Number(e.key));" in js
    assert "mb-video-rating-row" in homepage_html
    assert "flex: 0 0 30px" in homepage_html
    assert "0 待删除" in homepage_html
    assert "自动分类" in js
    assert "editWorkProfile" not in js


def test_analysis_uses_exception_review_dashboard(homepage_html: str):
    js = _extract_main_script(homepage_html)
    for marker in (
        'id="analysisReviewSummary"',
        'id="analysisReviewList"',
        'id="analysisBulkAccept"',
        'id="analysisBulkRetry"',
        'id="analysisBulkExclude"',
        'id="analysisAdvancedDetails"',
        "function loadAnalysisReview(silent)",
        "function analysisReviewAction(action, videoIds)",
        "fetch('/api/analysis-review'",
        "fetch('/api/analysis-review/action'",
    ):
        assert marker in homepage_html or marker in js, marker
    assert "高置信度且分类完整的视频会自动接受" in homepage_html
    assert "演员姓名仍是候选，不影响其他分类自动生效" in js


def test_quick_review_is_deferred_and_advances(homepage_html: str):
    js = _extract_main_script(homepage_html)
    assert "function quickReviewCurrentWork(tag)" in js
    assert "quickReviewCurrentWork(e.key === '1' ? 'kept'" not in js
    assert "quickReviewCurrentWork('deleted')" in js
    assert "quickReviewCurrentWork('kept');" in js
    assert "(e.key === 'l' || e.key === 'L')" in js
    assert "e.metaKey || e.ctrlKey" in js
    assert "function deleteAllMarkedWorks()" in js
    assert "markWorkOpenedKept(workId);" not in js


def test_embedded_js_critical_functions_present(homepage_html: str):
    """防止误删函数声明导致整页脚本解析失败（曾误删 renderMoreWorks）。"""
    js = _extract_main_script(homepage_html)
    for name in (
        "function sortAndRenderAll",
        "function renderMoreWorks(list)",
        "function mbInitScanPresetUi",
        "function mbApplyScanRootSwitch",
        "function mbGetScanRootSwitchPath",
        "function workMatchesFilter",
        "function mbLoadReviewState",
    ):
        assert name in js, name


def test_embedded_js_parseable_with_node(homepage_html: str):
    """Node 语法检查：脚本块必须可解析，否则扫描根 preset 等初始化不会执行。"""
    js = _extract_main_script(homepage_html)
    try:
        subprocess.run(
            ["node", "--check"],
            input=js,
            text=True,
            encoding="utf-8",
            capture_output=True,
            timeout=30,
            check=True,
        )
    except FileNotFoundError:
        pytest.skip("node not installed")
    except subprocess.CalledProcessError as e:
        raise AssertionError(
            (e.stderr or e.stdout or "JS syntax check failed").strip()
        ) from e


def test_gallery_switch_releases_and_invalidates_previous_video(homepage_html: str):
    """Switching gallery items must stop old playback and ignore stale async results."""
    js = _extract_main_script(homepage_html)
    assert "const videoRenderToken = releaseGalleryVideoElement();" in js
    assert "galleryVideoRenderToken++;" in js
    assert "renderToken !== galleryVideoRenderToken || !videoEl.isConnected" in js
    assert "videoRenderToken !== galleryVideoRenderToken || !v.isConnected" in js


def test_gallery_video_codec_routing_with_fallback(homepage_html: str):
    """Route incompatible codecs to conversion and retain direct-play fallback."""
    js = _extract_main_script(homepage_html)
    assert "const MP4_NATIVE_VIDEO_CODECS = new Set(['h264','avc1']);" in js
    assert "function videoCodecNeedsTranscodePlay(filePath, codec)" in js
    assert "function videoItemNeedsTranscodePlay(item)" in js
    assert "return videoNeedsTranscodePlay(item.path || '') || videoCodecNeedsTranscodePlay(item.path || '', item.codec);" in js
    assert "function fallbackGalleryVideoToTranscode(filePath, videoEl, overlayEl, renderToken, reason)" in js
    assert "function watchDirectVideoFrames(item, videoEl, overlayEl, renderToken, onFallback)" in js
    assert "force=1" in js
    assert "buildVideoPlayUrl(item.path, item)" in js


def test_gallery_delete_shortcuts_skip_confirmation(homepage_html: str):
    """Keyboard delete shortcuts are intentional actions and execute immediately."""
    js = _extract_main_script(homepage_html)
    assert "deleteCurrentWork(true);" in js
    assert "deleteCurrentItem(true);" in js
    assert "if (!skipConfirm && !confirm(" in js


def test_empty_gallery_work_continues_to_next_work(homepage_html: str):
    """An emptied work keeps the gallery open by moving to the next work."""
    js = _extract_main_script(homepage_html)
    assert "function nextGalleryWorkBeforeRemoval(workId)" in js
    assert "function removeEmptyWorkAndContinue(work, nextWork)" in js
    assert "openGallery(nextWork.id, 0, -1, { forceItemIdx: true });" in js


def test_image_grid_contract(homepage_html: str):
    """Image viewing renders grouped grids and can delete the visible group."""
    js = _extract_main_script(homepage_html)
    assert "let imageGridMode = false;" in js
    assert "mb_image_grid_size" in js
    assert "function renderImageGrid(mediaDiv, work)" in js
    assert "data-image-grid-size=\"6\"" in js
    assert "function deleteCurrentImageGridGroup(skipConfirm)" in js
    assert "function navigateImageGrid(work, dir)" in js
    assert "const nextStart = start + (dir > 0 ? imageGridSize : -imageGridSize);" in js
    assert 'class="image-grid size-' in js


def test_gallery_media_stage_uses_available_space(homepage_html: str):
    """Gallery media should fill the left viewing stage instead of being capped to a small viewport."""
    assert "--mb-gallery-stage-maxw: calc(100vw - var(--mb-gallery-sidebar)" in homepage_html
    assert "--mb-gallery-stage-maxh: calc(100vh - 86px);" in homepage_html
    assert "#modalMedia {" in homepage_html
    assert "flex: 1;" in homepage_html
    assert ".modal-main #galleryVideoWrap video" in homepage_html
    assert "object-fit: contain;" in homepage_html
    assert ".image-grid-wrap" in homepage_html
    assert "height: 100%;" in homepage_html


def test_preset_mode_template_vars_when_presets_configured(
    monkeypatch, tmp_path, homepage_html: str
):
    lib = tmp_path / "lib"
    lib.mkdir()
    monkeypatch.setenv("MB_SCAN_PRESETS", f"{lib}|测试库")
    monkeypatch.setenv("MB_ROOT_DIR", str(lib))
    mb.bootstrap_scan_configuration()
    text = _build_homepage_text()
    assert "__MB_SCAN_PRESET_MODE__" not in text
    assert "true" in text or "false" in text
    assert "function mbInitScanPresetUi" in text
    assert 'id="scanRootPreset"' in text


def test_star_filters_and_delete_shortcuts_contract(homepage_html: str):
    """验证 1~5 星过滤按钮、过滤匹配逻辑、快捷键删除与批量删除按钮存在。"""
    for star in (1, 2, 3, 4, 5):
        assert f'data-filter="star{star}"' in homepage_html
    js = _extract_main_script(homepage_html)
    assert "ft && ft.startsWith('star')" in js
    assert "Number(entry.rating) === star" in js
    assert "filterType === 'star1'" in js
    assert "function batchDeleteSelectedWorks()" in js
    assert "e.key === 'Delete' || e.key === 'Backspace'" in js
    assert "deleteCurrentItem(true);" in js


def test_calicat_tokens_and_dual_layer_header_contract(homepage_html: str):
    """页眉采用克制深色 CSS tokens 与双层 sticky 结构，并保留所有既有控件 ID。"""
    for token in ("--bg-primary:", "--bg-surface:", "--border-subtle:", "--text-primary:", "--accent:"):
        assert token in homepage_html, token
    assert 'class="header-row-primary"' in homepage_html
    assert 'class="header-row-secondary"' in homepage_html
    for marker in (
        'id="headerBar"',
        'id="scanRootRow"',
        'id="cacheDirRow"',
        'onclick="openCacheManager()"',
        'id="tabReview"',
        'id="tabAnalysis"',
        'id="search"',
        'id="sortSelect"',
        'id="resetAllReviewTags"',
        'id="mbDeleteMarkedBtn"',
        'id="mbTrashBtn"',
        'id="mbTrashCount"',
        'id="logoutBtn"',
        'id="exitApp"',
        'id="mbMobileBar"',
        'id="mbMobileDrawer"',
        'id="sortSelectDrawer"',
        'id="mbDrawerResetReview"',
        'id="mbDrawerLogout"',
        'id="mbDrawerExit"',
    ):
        assert marker in homepage_html, marker


def test_work_card_five_preview_cap_and_primary_video_meta_contract(homepage_html: str):
    """卡片最多展示 5 个跨 items 预览图、映射 itemIdx/thumbIdx，并展示首个视频可用元数据。"""
    js = _extract_main_script(homepage_html)
    assert "const MAX_CARD_THUMBS = 5;" in js
    assert "previewSlots.length < MAX_CARD_THUMBS" in js
    assert 'data-item-idx="${slot.itemIdx}" data-thumb-idx="${slot.thumbIdx}"' in js
    assert "mb-lazy" in js
    assert 'class="mb-lazy" data-src=' in js
    m_missing = re.search(r"if \(!slot\.url\)\s*\{(.*?)\}\s*else\s*\{", js, re.S)
    assert m_missing, "missing-thumbnail branch not found"
    missing_branch = m_missing.group(1)
    assert "<img" not in missing_branch
    assert 'src=""' not in missing_branch
    assert "missing-thumb" in missing_branch
    assert '<div class="ph-icon">❓</div>' in missing_branch
    assert ".thumb-strip .thumb img.loaded ~ .ph-icon { display: none; }" in homepage_html
    assert ".thumb-strip .thumb.missing-thumb img.loaded ~ .ph-icon { display: flex; }" in homepage_html
    assert "this.closest('.thumb')?.classList.add('missing-thumb')" in js
    assert "defaultOpenIdx" in js
    assert "buildReviewStripHtml(work.id, work)" in js
    assert "div.dataset.vi = String(virtualIndex);" in js
    assert "attachCardLongPress(div, work);" in js
    assert "forceItemIdx: true" in js
    assert "const primaryVideo = items.find(it => it && it.type === 'video');" in js
    assert "primaryVideo.width && primaryVideo.height" in js
    assert "primaryVideo.resolution" in js
    assert "primaryVideo.codec" in js
    assert "primaryVideo.fps" in js
    assert "primaryVideo.bitrate" in js
    assert "escapeHtml(p)" in js
    assert "mb_work_rating" not in js


def test_cmd_k_search_shortcut_contract(homepage_html: str):
    """⌘K/Ctrl+K 聚焦并选中搜索框，画廊/Trash 活跃或焦点在其他表单控件时不劫持。"""
    js = _extract_main_script(homepage_html)
    assert "String(e.key || '').toLowerCase() === 'k'" in js
    assert '[contenteditable]:not([contenteditable="false"])' in js
    assert "!trashActive && !galleryActive && !inOtherFormControl && searchInput" in js
    assert "searchInput.focus();" in js
    assert "searchInput.select();" in js
    assert "handleReviewListFolderNavKeys(e);" in js
    assert "setCurrentVideoRating(Number(e.key));" in js


def test_culling_mode_keymap_contract(homepage_html: str):
    """审片模式（Culling）键位层：K/D/U/Z 三态分拣、数字瞬跳、Shift 评分、fail-fast、回收站撤销。"""
    js = _extract_main_script(homepage_html)
    # 模式状态与开关
    assert "let mbCullingMode = false;" in js
    assert "let mbCullingUndoStack = [];" in js
    assert "function mbToggleCullingMode(force)" in js
    assert 'id="mbCullingBtn"' in homepage_html
    assert 'id="mbCullingHud"' in homepage_html
    assert "mb-culling-active" in homepage_html
    # 键位分支（挂载在画廊 keydown 委托内、普通评分分支之前）
    assert "if (mbCullingMode) {" in js
    assert "if (lk === 'c')" in js
    assert "if (lk === 'k')" in js
    assert "if (lk === 'd')" in js
    assert "if (lk === 'u')" in js
    assert "if (lk === 'z')" in js
    assert "if (/^[0-9]$/.test(e.key))" in js
    assert "if (e.shiftKey && /^[1-5]$/.test(e.key))" in js
    assert "if (e.key === 'Backspace')" in js
    # 分拣动作与撤销
    assert "function mbCullingVerdict(kind)" in js
    assert "async function mbCullingTrash()" in js
    assert "async function mbCullingUndo()" in js
    assert "function mbCullingPercentSeek(n)" in js
    assert "mbCullingPreheatNext();" in js
    assert "'/api/play-ready?path='" in js
    # fail-fast：账本 PATCH 失败禁止翻片；删除失败禁止翻片
    assert "if (!ok) return; // fail-fast" in js
    assert "return; // fail-fast：不切下一部" in js
    # D 走可恢复回收站（/delete 端点 = PR#3 回收站语义），Z 走 restore
    assert "body: JSON.stringify({ path: item.path, work_path: work.path })" in js
    assert "JSON.stringify({ ids: [entry.id] })" in js
    # 普通模式零变化：原 0-5 评分分支仍在
    assert "/^[0-5]$/.test(e.key)" in js
    assert "setCurrentVideoRating(Number(e.key));" in js


def test_culling_intro_skip_injection_contract(homepage_html: str):
    """MB_CULL_INTRO_SKIP 服务端注入前端；起播在 loadedmetadata 按 Culling 态跳片头。"""
    js = _extract_main_script(homepage_html)
    assert "__MB_CULL_INTRO_SKIP__" not in homepage_html, "template placeholder leaked"
    assert "const MB_CULL_INTRO_SKIP = " in js
    assert "mbCullingMode && MB_CULL_INTRO_SKIP > 0" in js
    # 服务端默认 90 秒、0 可禁用、范围钳制
    assert mb.CULL_INTRO_SKIP_SECONDS == 90
    monkey = pytest.MonkeyPatch()
    try:
        monkey.setenv("MB_CULL_INTRO_SKIP", "0")
        assert mb._int_env("MB_CULL_INTRO_SKIP", 90, 0, 3600) == 0
        monkey.setenv("MB_CULL_INTRO_SKIP", "120")
        assert mb._int_env("MB_CULL_INTRO_SKIP", 90, 0, 3600) == 120
        monkey.setenv("MB_CULL_INTRO_SKIP", "bogus")
        assert mb._int_env("MB_CULL_INTRO_SKIP", 90, 0, 3600) == 90
    finally:
        monkey.undo()
