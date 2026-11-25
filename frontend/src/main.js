const THUMB_COUNT = __THUMB_COUNT__;
const MB_SCAN_READONLY = (__MB_SCAN_READONLY__ === true || String(__MB_SCAN_READONLY__) === 'true');
const MB_SCAN_PRESET_MODE = (__MB_SCAN_PRESET_MODE__ === true || String(__MB_SCAN_PRESET_MODE__) === 'true');
const MB_SCAN_PRESETS = __MB_SCAN_PRESETS_JSON__;
function mbDetectMobile() {
    return window.matchMedia('(max-width: 767px)').matches
        || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '');
}
let mbMobile = mbDetectMobile();
function mbSyncMobileClass() {
    mbMobile = mbDetectMobile();
    document.body.classList.toggle('mb-mobile', mbMobile);
    const bar = document.getElementById('mbMobileBar');
    if (bar) bar.setAttribute('aria-hidden', mbMobile ? 'false' : 'true');
}
mbSyncMobileClass();
window.addEventListener('resize', mbSyncMobileClass);
function mbBatchStepSize() { return mbMobile ? 6 : 12; }
function mbSyncFilterButtons() {
    document.querySelectorAll('.filters button').forEach(function (b) {
        b.classList.toggle('active', b.dataset.filter === filterType);
    });
}
function mbSyncSortSelects() {
    const d = document.getElementById('sortSelectDrawer');
    if (d && d.value !== sortSelect.value) d.value = sortSelect.value;
}
function mbSyncMobileStatusText() {
    const ms = document.getElementById('mbMobileStatus');
    if (ms && mbMobile) ms.textContent = statusEl ? (statusEl.textContent || '') : '';
}
const container = document.getElementById('container');
const statusEl = document.getElementById('status');
const progressFill = document.getElementById('progressFill');
const searchInput = document.getElementById('search');
const sortSelect = document.getElementById('sortSelect');
const backToTopBtn = document.getElementById('backToTop');
const batchBar = document.getElementById('batchBar');
const batchCountEl = document.getElementById('batchCount');
const reviewShell = document.getElementById('reviewShell');
const worksColumn = document.getElementById('worksColumn');
const mobileTabbar = document.getElementById('mobileTabbar');
const cardCtxMenu = document.getElementById('cardCtxMenu');

const MB_LAZY_PLACEHOLDER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
const MB_V_THRESHOLD = 500;
const MB_V_ROW = mbMobile ? 240 : 280;
let mbVirtual = { active: false, list: [], anchor: 0 };
let mbLastGalleryWorkId = null;
let mbThumbIO = null;
let mbVirtScrollRaf = 0;
let mbCtxWork = null;
let mbReviewState = null;
let mbReviewCheckpointTimer = null;
let mbReviewImportDone = false;

function mbRic(cb) {
    if (window.requestIdleCallback) requestIdleCallback(cb, { timeout: 900 });
    else setTimeout(cb, 40);
}
mbRic(function () {
    var el = document.getElementById('mbDeferredCss');
    if (!el || !el.textContent) return;
    var s = document.createElement('style');
    s.textContent = el.textContent;
    document.head.appendChild(s);
});

let allWorks = [];
let filterType = 'all';
let sortKey = 'name';
let since = 0;
let selectedIds = new Set();
let displayedIds = new Set();
let renderOffset = 0;

let galleryState = { workId: null, itemIdx: 0 };
let sidebarOffset = 0;
let sidebarLimit = 40;
let lastEnumError = null;
let scanPollDone = false;
let scanIdle = false;
let pollGen = 0;
let activeTab = 'review';
let insightTaskId = null;
let insightPollTimer = null;

document.body.classList.add('mb-review-tab');

function fmtSize(bytes) {
    if (!bytes) return '0 B';
    const units = ['B','KB','MB','GB'];
    let i = 0;
    while (bytes >= 1024 && i < units.length-1) { bytes /= 1024; i++; }
    return bytes.toFixed(i>0?1:0) + ' ' + units[i];
}
function fmtDuration(sec) {
    if (!sec || sec <= 0) return '';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    return h > 0 ? `${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}` : `${m}:${String(s).padStart(2,'0')}`;
}
function escapeHtml(t) {
    return t.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

const mbTrashBtn = document.getElementById('mbTrashBtn');
const mbTrashCount = document.getElementById('mbTrashCount');
const mbTrashOverlay = document.getElementById('mbTrashOverlay');
const mbTrashListWrap = document.getElementById('mbTrashListWrap');
let mbTrashPollTs = 0;
let mbTrashItemsCache = [];

async function mbRefreshTrashBadge(force) {
    const now = Date.now();
    if (!force && (now - mbTrashPollTs) < 5000) return;
    mbTrashPollTs = now;
    try {
        const res = await fetch('/api/delete-trash', { cache: 'no-store' });
        const d = await res.json();
        const n = (d && typeof d.count === 'number') ? d.count : 0;
        if (mbTrashCount) mbTrashCount.textContent = String(n);
        if (mbTrashBtn) mbTrashBtn.setAttribute('data-empty', n ? '0' : '1');
    } catch (err) {}
}

function mbCloseTrashPanel() {
    if (!mbTrashOverlay) return;
    mbTrashOverlay.classList.remove('active');
    mbTrashOverlay.setAttribute('aria-hidden', 'true');
}

function mbRescanWorksAfterTrashDelete() {
    pollGen++;
    since = 0;
    scanPollDone = false;
    allWorks = [];
    lastEnumError = null;
    progressFill.style.width = '0%';
    progressFill.style.background = '';
    sortAndRenderAll();
    poll();
}

function mbTrashUpdateSelectionUi() {
    const wrap = mbTrashListWrap;
    const sa = document.getElementById('mbTrashSelectAll');
    const delBtn = document.getElementById('mbTrashDeleteSelected');
    const label = document.getElementById('mbTrashSelectedLabel');
    if (!wrap || !delBtn) return;
    const chks = wrap.querySelectorAll('.mb-trash-row-chk');
    let n = 0;
    chks.forEach(function (c) { if (c.checked) n++; });
    delBtn.disabled = n === 0;
    if (label) label.textContent = n ? ('已选 ' + n + ' 项') : '';
    if (sa) {
        if (!chks.length) {
            sa.checked = false;
            sa.indeterminate = false;
        } else {
            let c = 0;
            chks.forEach(function (x) { if (x.checked) c++; });
            sa.checked = c === chks.length;
            sa.indeterminate = c > 0 && c < chks.length;
        }
    }
}

async function mbTrashDeleteSelectedAction() {
    if (!mbTrashListWrap) return;
    const paths = [];
    mbTrashListWrap.querySelectorAll('.mb-trash-row-chk:checked').forEach(function (c) {
        const ix = parseInt(c.getAttribute('data-trash-sel-ix'), 10);
        const row = mbTrashItemsCache[ix];
        if (row && row.path) paths.push(row.path);
    });
    if (!paths.length) return;
    if (!confirm('将永久删除已选的 ' + paths.length + ' 个文件，不可恢复。确定？')) return;
    try {
        const res = await fetch('/api/delete-trash/delete-selected', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: JSON.stringify({ paths }),
        });
        const d = await res.json();
        if (!d.ok) { alert(d.error || '操作失败'); return; }
        let msg = '已删除 ' + (d.deleted || 0) + ' 个。';
        if (d.skipped && d.skipped.length) msg += ' 跳过 ' + d.skipped.length + ' 项。';
        if (d.errors && d.errors.length) msg += ' 仍有失败 ' + d.errors.length + ' 项。';
        alert(msg);
        await mbOpenTrashPanel();
        mbRefreshTrashBadge(true);
        if ((d.deleted || 0) > 0) mbRescanWorksAfterTrashDelete();
    } catch (e) {
        alert(e.message || String(e));
    }
}

function mbRenderTrashList(items) {
    if (!mbTrashListWrap) return;
    mbTrashItemsCache = items || [];
    if (!items || !items.length) {
        mbTrashListWrap.innerHTML = '<div class="mb-trash-empty">暂无记录。删除失败时会加入此队列，便于对<strong>指定文件</strong>再次执行删除。</div>';
        mbTrashUpdateSelectionUi();
        return;
    }
    let html = '';
    for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const p = it.path || '';
        const err = it.last_error || '';
        html += '<div class="mb-trash-row">';
        html += '<label class="mb-trash-chk-lbl"><input type="checkbox" class="mb-trash-row-chk" data-trash-sel-ix="' + i + '" aria-label="选中以加入批量删除"></label>';
        html += '<div><div class="mb-trash-path">' + escapeHtml(p) + '</div>';
        if (err) html += '<div class="mb-trash-err">' + escapeHtml(err) + '</div>';
        html += '</div><div class="mb-trash-row-actions">';
        html += '<button type="button" class="mb-trash-del-one" data-trash-del-idx="' + i + '">删除此文件</button>';
        html += '<button type="button" class="mb-trash-dropq" data-trash-rm-idx="' + i + '">移出队列</button>';
        html += '</div></div>';
    }
    mbTrashListWrap.innerHTML = html;
    mbTrashListWrap.querySelectorAll('.mb-trash-row-chk').forEach(function (c) {
        c.addEventListener('change', mbTrashUpdateSelectionUi);
    });
    mbTrashListWrap.querySelectorAll('[data-trash-del-idx]').forEach(function (btn) {
        btn.onclick = async function () {
            const ix = parseInt(btn.getAttribute('data-trash-del-idx'), 10);
            const row = mbTrashItemsCache[ix];
            if (!row || !row.path) return;
            if (!confirm('确定永久删除该文件？\\n' + row.path)) return;
            try {
                const res = await fetch('/delete', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json; charset=utf-8' },
                    body: JSON.stringify({ path: row.path }),
                });
                const d = await res.json();
                if (!d.ok) {
                    let msg = '删除失败: ' + (d.error || '未知错误');
                    if (d.queued) msg += '\\n已更新废纸篓记录。';
                    alert(msg);
                    mbRefreshTrashBadge(true);
                    await mbOpenTrashPanel();
                    return;
                }
                await mbOpenTrashPanel();
                mbRefreshTrashBadge(true);
                mbRescanWorksAfterTrashDelete();
            } catch (e) {
                alert(e.message || String(e));
            }
        };
    });
    mbTrashListWrap.querySelectorAll('[data-trash-rm-idx]').forEach(function (btn) {
        btn.onclick = async function () {
            const ix = parseInt(btn.getAttribute('data-trash-rm-idx'), 10);
            const row = mbTrashItemsCache[ix];
            if (!row || !row.path) return;
            if (!confirm('从队列中移除此路径？\\n不会删除磁盘上的文件；仅在你确定不再通过本工具删除该项时使用。')) return;
            try {
                const res = await fetch('/api/delete-trash/remove', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json; charset=utf-8' },
                    body: JSON.stringify({ paths: [row.path] }),
                });
                const d = await res.json();
                if (!d.ok) { alert(d.error || '移除失败'); return; }
                await mbOpenTrashPanel();
                mbRefreshTrashBadge(true);
            } catch (e) { alert(e.message || String(e)); }
        };
    });
    mbTrashUpdateSelectionUi();
}

async function mbOpenTrashPanel() {
    if (!mbTrashOverlay) return;
    mbTrashOverlay.classList.add('active');
    mbTrashOverlay.setAttribute('aria-hidden', 'false');
    try {
        const res = await fetch('/api/delete-trash', { cache: 'no-store' });
        const d = await res.json();
        mbRenderTrashList((d && d.items) ? d.items : []);
        mbRefreshTrashBadge(true);
    } catch (e) {
        if (mbTrashListWrap) mbTrashListWrap.innerHTML = '<div class="mb-trash-empty">加载失败</div>';
        mbTrashUpdateSelectionUi();
    }
}

async function mbTrashRetryAllAction() {
    if (!confirm('将依次再次尝试永久删除队列中的全部文件，不可恢复。确定？')) return;
    try {
        const res = await fetch('/api/delete-trash/retry-all', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: '{}',
        });
        const d = await res.json();
        if (!d.ok) { alert(d.error || '操作失败'); return; }
        let msg = '已删除 ' + (d.deleted || 0) + ' 个；剩余 ' + (d.remaining || 0) + ' 个。';
        if (d.errors && d.errors.length) msg += '\\n仍有失败项，请查看清单。';
        alert(msg);
        await mbOpenTrashPanel();
        mbRefreshTrashBadge(true);
        if ((d.deleted || 0) > 0) mbRescanWorksAfterTrashDelete();
    } catch (e) {
        alert(e.message || String(e));
    }
}

const TRANSCODE_VIDEO_EXTS = new Set(['.avi','.ts','.mts','.m2ts','.wmv','.vob','.flv']);
/** 手机可原生播放的封装 → /file Range 直出（iOS 对 /play pipe fMP4 极不稳定） */
const MOBILE_NATIVE_VIDEO_EXTS = new Set(['.mp4','.m4v','.mov','.3gp']);
function buildVideoPlayUrl(filePath) {
    const i = filePath.lastIndexOf('.');
    const ext = i >= 0 ? filePath.slice(i).toLowerCase() : '';
    if (videoNeedsTranscodePlay(filePath)) {
        return '/play?path=' + encodeURIComponent(filePath);
    }
    return '/file?path=' + encodeURIComponent(filePath);
}
function videoNeedsTranscodePlay(filePath) {
    const i = filePath.lastIndexOf('.');
    const ext = i >= 0 ? filePath.slice(i).toLowerCase() : '';
    if (TRANSCODE_VIDEO_EXTS.has(ext)) return true;
    if (mbMobile && !MOBILE_NATIVE_VIDEO_EXTS.has(ext)) return true;
    return false;
}
async function prepareGalleryVideo(filePath, videoEl, overlayEl) {
    if (!videoEl || !overlayEl) return;
    overlayEl.style.display = 'flex';
    const t0 = Date.now();
    for (;;) {
        try {
            const res = await fetch('/api/play-ready?path=' + encodeURIComponent(filePath), { cache: 'no-store' });
            const data = await res.json();
            if (data.ready && data.url) {
                videoEl.src = data.url;
                return;
            }
            if (!data.ok || data.status === 'error') {
                overlayEl.textContent = data.error || '转码失败';
                overlayEl.style.display = 'flex';
                return;
            }
            const sec = (data.elapsed != null) ? data.elapsed : Math.floor((Date.now() - t0) / 1000);
            overlayEl.textContent = (mbMobile ? '手机端转码中' : '正在转码') + '… ' + sec + 's';
        } catch (e) {
            showGalleryVideoError(overlayEl);
            return;
        }
        await new Promise(function (r) { setTimeout(r, 1500); });
    }
}
function showGalleryVideoError(ov) {
    if (!ov) return;
    fetch('/health').then(r => r.json()).then((h) => {
        if (h && h.ffmpeg && h.ffmpeg.available === false) {
            ov.textContent = '播放失败：服务端 ffmpeg 不可用（' + (h.ffmpeg.error || '请检查 Docker 镜像') + '）';
        } else {
            ov.textContent = '播放失败：请检查网络、文件格式或 NAS 磁盘是否可读';
        }
        ov.style.display = 'flex';
    }).catch(() => {
        ov.textContent = '播放失败（可在 /health 查看 ffmpeg 状态）';
        ov.style.display = 'flex';
    });
}
window.insightRowThumbError = function(ev) {
    const img = ev && ev.target;
    if (!img || img.tagName !== 'IMG') return;
    img.onerror = null;
    img.src = 'data:image/svg+xml,' + encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect fill="#2a2a2a" width="100%" height="100%"/>' +
        '<text x="50%" y="50%" fill="#888" font-size="10" text-anchor="middle" dy=".35em">无缩略图</text></svg>'
    );
};
function getWorkReviewTag(workId) {
    if (mbReviewState && mbReviewState.works && mbReviewState.works[workId]) {
        const t = mbReviewState.works[workId].tag;
        if (t === 'kept' || t === 'pending') return t;
    }
    return 'pending';
}
function mbGetWorkReviewEntry(workId) {
    if (!mbReviewState || !mbReviewState.works) return null;
    return mbReviewState.works[workId] || null;
}
function mbApplyReviewWorkLocal(workId, patch) {
    if (!mbReviewState) mbReviewState = { global: {}, works: {} };
    if (!mbReviewState.global) mbReviewState.global = {};
    if (!mbReviewState.works) mbReviewState.works = {};
    mbReviewState.works[workId] = Object.assign({}, mbReviewState.works[workId] || {}, patch);
}
function mbResolveItemIndex(work, itemPath, fallbackIdx) {
    if (!work || !work.items || !work.items.length) return 0;
    if (itemPath) {
        const idx = work.items.findIndex(function (it) { return it.path === itemPath; });
        if (idx >= 0) return idx;
    }
    if (fallbackIdx != null && fallbackIdx >= 0 && fallbackIdx < work.items.length) return fallbackIdx;
    return 0;
}
async function mbPatchReviewWork(workId, patch, debounceMs) {
    mbApplyReviewWorkLocal(workId, patch);
    if (patch && patch.update_global !== false) {
        mbReviewState.global = mbReviewState.global || {};
        mbReviewState.global.last_work_id = workId;
        if (patch.last_item_path !== undefined) mbReviewState.global.last_item_path = patch.last_item_path;
    }
    mbUpdateContinueReviewUi();
    const payload = Object.assign({}, patch || {});
    const send = async function () {
        try {
            await fetch('/api/review-state/work/' + encodeURIComponent(workId), {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
        } catch (e) {}
    };
    if (debounceMs) {
        clearTimeout(mbReviewCheckpointTimer);
        mbReviewCheckpointTimer = setTimeout(send, debounceMs);
    } else {
        await send();
    }
}
function mbSaveReviewCheckpoint(workId, itemPath, itemIdx) {
    mbPatchReviewWork(workId, {
        last_item_path: itemPath,
        last_item_idx: itemIdx,
        update_global: true,
    }, 350);
}
function mbUpdateContinueReviewUi() {
    const btn = document.getElementById('mbContinueReview');
    if (!btn) return;
    const g = mbReviewState && mbReviewState.global;
    if (!g || !g.last_work_id) {
        btn.classList.add('mb-hidden');
        return;
    }
    const work = allWorks.find(function (w) { return w.id === g.last_work_id; });
    if (!work || !work.items || !work.items.length) {
        btn.classList.add('mb-hidden');
        return;
    }
    const ent = mbGetWorkReviewEntry(g.last_work_id) || {};
    const lip = g.last_item_path || ent.last_item_path;
    const idx = mbResolveItemIndex(work, lip, ent.last_item_idx);
    const item = work.items[idx];
    btn.textContent = '继续审阅：' + work.name + (item ? ' · ' + item.name : '');
    btn.classList.remove('mb-hidden');
}
function mbContinueReview() {
    if (!mbReviewState || !mbReviewState.global) return false;
    const gw = mbReviewState.global.last_work_id;
    if (!gw) return false;
    const work = allWorks.find(function (w) { return w.id === gw; });
    if (!work || !work.items.length) return false;
    const ent = mbGetWorkReviewEntry(gw) || {};
    const lip = mbReviewState.global.last_item_path || ent.last_item_path;
    const idx = mbResolveItemIndex(work, lip, ent.last_item_idx);
    openGallery(gw, idx, -1, { forceItemIdx: true });
    return true;
}
async function mbLoadReviewState() {
    try {
        const res = await fetch('/api/review-state', { cache: 'no-store' });
        const data = await res.json();
        if (data.ok && data.state) mbReviewState = data.state;
    } catch (e) {
        return;
    }
    if (!mbReviewImportDone) {
        mbReviewImportDone = true;
        try {
            if (!localStorage.getItem('mb_review_imported_v140')) {
                const o = JSON.parse(localStorage.getItem('mb_review_tags') || '{}');
                if (Object.keys(o).length) {
                    const ir = await fetch('/api/review-state/import', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ tags: o }),
                    });
                    const imported = await ir.json();
                    if (imported.ok && imported.state) mbReviewState = imported.state;
                }
                localStorage.setItem('mb_review_imported_v140', '1');
            }
        } catch (e) {}
    }
    mbUpdateContinueReviewUi();
    if (allWorks.length) sortAndRenderAll();
}
function buildReviewStripHtml(workId) {
    const kept = getWorkReviewTag(workId) === 'kept';
    const btn = kept ? '<button type="button" class="review-to-pending" data-work-id="' + escapeHtml(workId) + '">标为待审</button>' : '';
    const cls = kept ? 'kept' : 'pending';
    const txt = kept ? '保留' : '待审';
    return '<div class="review-strip"><span class="review-tag ' + cls + '">' + txt + '</span>' + btn + '</div>';
}
function setWorkReviewTag(workId, tag) {
    mbPatchReviewWork(workId, { tag: tag, update_global: false }, false);
    const card = document.querySelector('.work-card[data-id="' + CSS.escape(workId) + '"]');
    if (card) {
        const strip = card.querySelector('.review-strip');
        if (strip) strip.outerHTML = buildReviewStripHtml(workId);
    }
    // 如果画廊正打开该作品，同步更新画廊按钮
    if (galleryState.workId === workId) {
        updateGalleryReviewBtn(workId);
    }
}
function setWorkReviewPending(workId) {
    setWorkReviewTag(workId, 'pending');
}
function markWorkOpenedKept(workId) {
    setWorkReviewTag(workId, 'kept');
}
function toggleWorkReview(workId) {
    const current = getWorkReviewTag(workId);
    setWorkReviewTag(workId, current === 'kept' ? 'pending' : 'kept');
}
function updateGalleryReviewBtn(workId) {
    const btn = document.getElementById('galleryReviewBtn');
    if (!btn) return;
    const kept = getWorkReviewTag(workId) === 'kept';
    btn.textContent = kept ? '保留' : '待审';
    btn.className = 'gallery-review-btn ' + (kept ? 'kept' : 'pending');
    btn.title = kept ? '点击标为待审' : '点击标为保留';
    const galBtn = document.getElementById('mbGalReview');
    if (galBtn) {
        galBtn.textContent = kept ? '标待审' : '保留';
        galBtn.className = 'mb-primary' + (kept ? ' kept' : '');
    }
}
async function resetAllReviewTags() {
    if (!confirm('将所有作品的标记与审阅进度清空？（不删除媒体文件）')) return;
    try {
        const res = await fetch('/api/review-state/clear', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
        });
        const data = await res.json();
        if (data.ok && data.state) mbReviewState = data.state;
        else mbReviewState = { global: {}, works: {} };
    } catch (e) {
        mbReviewState = { global: {}, works: {} };
    }
    localStorage.removeItem('mb_review_tags');
    mbUpdateContinueReviewUi();
    sortAndRenderAll();
}
function buildThumbUrl(cachePath) {
    if (!cachePath) return '';
    const parts = String(cachePath).split(/[\\/]+/).filter(Boolean);
    if (parts.length < 2) return '';
    const hash = parts[parts.length-2];
    const name = parts[parts.length-1];
    return `/thumb/${hash}/${name}`;
}
function buildFileUrl(path) {
    return '/file?path=' + encodeURIComponent(path);
}

function switchTab(tab) {
    activeTab = tab === 'analysis' ? 'analysis' : 'review';
    const reviewVisible = activeTab === 'review';
    const reviewDisplay = reviewVisible ? '' : 'none';
    container.style.display = reviewDisplay;
    document.getElementById('emptyHint').style.display = reviewVisible ? '' : 'none';
    statusEl.style.display = reviewVisible ? '' : 'none';
    backToTopBtn.style.display = reviewVisible ? '' : 'none';
    batchBar.style.display = reviewVisible ? '' : 'none';
    if (reviewShell) reviewShell.style.display = reviewDisplay;
    document.body.classList.toggle('mb-review-tab', reviewVisible);
    document.getElementById('analysisPanel').classList.toggle('active', !reviewVisible);
    document.getElementById('tabReview').classList.toggle('active', reviewVisible);
    document.getElementById('tabAnalysis').classList.toggle('active', !reviewVisible);
    if (!reviewVisible) loadTaskList();
}

async function loadTaskList() {
    const rows = document.getElementById('analysisTaskRows');
    const evalSel = document.getElementById('evalTaskSelect');
    try {
        const r = await fetch('/api/tasks', { cache: 'no-store' });
        const data = await r.json();
        if (!data.ok) throw new Error(data.error || '加载任务失败');
        if (evalSel) {
            const oldVal = evalSel.value || '';
            evalSel.innerHTML = '<option value="">选择任务后再保存评分</option>' + (data.tasks || []).map(t =>
                `<option value="${t.id}">${escapeHtml(t.name)} (${t.id})</option>`
            ).join('');
            if (oldVal && (data.tasks || []).some(t => t.id === oldVal)) {
                evalSel.value = oldVal;
            } else if ((data.tasks || []).length > 0) {
                // 用户确认：默认选中最新任务
                evalSel.value = data.tasks[0].id;
            }
        }
        if (!data.tasks || data.tasks.length === 0) {
            rows.innerHTML = '<tr><td colspan="5" style="color:#777;">暂无任务</td></tr>';
            return;
        }
        rows.innerHTML = data.tasks.map(t => {
            const map = t.mapping_file ? `<a href="#" onclick="event.preventDefault(); copyText(${JSON.stringify(t.mapping_file)});">复制路径</a>` : '-';
            const e = t.eval || {};
            const evalText = `人工通过率 ${Math.round(Number(e.human_pass_rate || 0))}% / Top-K ${Math.round(Number(e.topk_hit_rate || 0))}%`;
            const an = t.analyze || {};
            const anNote = (an.state === 'running')
                ? `<div style="color:#8cf;font-size:10px;">AI ${Number(an.done || 0)}/${Number(an.total || 0)}</div>`
                : (t.needs_confirm ? `<div style="color:#fa8;font-size:10px;">待确认标签</div>` : '');
            return `<tr>
                <td>${escapeHtml(t.name)}<div style="color:#666;font-size:11px;">${t.id}</div></td>
                <td>${escapeHtml(t.status)}${anNote}</td>
                <td>${t.file_count}</td>
                <td>${map}</td>
                <td>
                    <button type="button" onclick="startAiAnalyze('${t.id}')">AI分析</button>
                    <button type="button" onclick="openInsightPanel('${t.id}')">标签</button>
                    <button type="button" onclick="previewAnalysisTask('${t.id}')">预览</button>
                    <button type="button" onclick="executeAnalysisTask('${t.id}')">执行</button>
                    <button type="button" onclick="rollbackAnalysisTask('${t.id}')">回滚</button>
                    <button type="button" onclick="useTaskForEval('${t.id}')">评测</button>
                    <div class="analysis-note" style="margin-top:4px;">${evalText}</div>
                </td>
            </tr>`;
        }).join('');
    } catch (e) {
        rows.innerHTML = `<tr><td colspan="5" style="color:#ff8a8a;">${escapeHtml(e.message || String(e))}</td></tr>`;
    }
}

function copyText(s) {
    if (!s) return;
    navigator.clipboard?.writeText(s);
}

async function createAnalysisTask() {
    const workIds = Array.from(selectedIds);
    const name = (document.getElementById('taskNameInput').value || '').trim();
    try {
        const res = await fetch('/api/tasks', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: JSON.stringify({ name, work_ids: workIds }),
        });
        const data = await res.json();
        if (!data.ok) throw new Error(data.error || '创建失败');
        alert(`任务已创建：${data.task.name}（视频 ${data.task.file_count} 个）`);
        await loadTaskList();
    } catch (e) {
        alert('创建任务失败：' + (e.message || String(e)));
    }
}

async function previewAnalysisTask(id) {
    try {
        const res = await fetch('/api/tasks/' + encodeURIComponent(id) + '/preview', { method: 'POST' });
        const data = await res.json();
        if (!data.ok) throw new Error(data.error || '预览失败');
        const top = (data.preview || []).slice(0, 25);
        const text = top.map((x, i) => `${String(i + 1).padStart(3, '0')}. ${x.src} -> ${x.dst_name}`).join('\n');
        document.getElementById('analysisPreview').textContent =
            `任务 ${id} 预览 ${data.preview.length} 条（展示前 25 条）\n` + text;
        await loadTaskList();
    } catch (e) {
        alert('预览失败：' + (e.message || String(e)));
    }
}

async function executeAnalysisTask(id) {
    if (!confirm('确认执行批量重命名？\n规则：仅同目录改名，禁止跨目录移动。')) return;
    try {
        const res = await fetch('/api/tasks/' + encodeURIComponent(id) + '/execute', { method: 'POST' });
        const data = await res.json();
        if (!data.ok) throw new Error(data.error || '执行失败');
        alert(`执行完成：成功 ${data.renamed}，失败 ${data.errors.length}\n映射文件：${data.mapping_file}`);
        await loadTaskList();
    } catch (e) {
        alert('执行失败：' + (e.message || String(e)));
    }
}

async function rollbackAnalysisTask(id) {
    if (!confirm('确认回滚该任务已执行的重命名？')) return;
    try {
        const res = await fetch('/api/tasks/' + encodeURIComponent(id) + '/rollback', { method: 'POST' });
        const data = await res.json();
        if (!data.ok) throw new Error(data.error || '回滚失败');
        alert(`回滚完成：恢复 ${data.reverted}，失败 ${data.errors.length}`);
        await loadTaskList();
    } catch (e) {
        alert('回滚失败：' + (e.message || String(e)));
    }
}

async function saveTaskEvaluation() {
    const taskId = (document.getElementById('evalTaskSelect').value || '').trim();
    if (!taskId) { alert('请先选择任务'); return; }
    const approved = Number(document.getElementById('evalApprovedInput').value || 0);
    const reviewed = Number(document.getElementById('evalReviewedInput').value || 0);
    const topkHit = Number(document.getElementById('evalTopkHitInput').value || 0);
    const topkTotal = Number(document.getElementById('evalTopkTotalInput').value || 0);
    try {
        const res = await fetch('/api/tasks/' + encodeURIComponent(taskId) + '/evaluation', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: JSON.stringify({
                approved: approved,
                reviewed: reviewed,
                topk_hit: topkHit,
                topk_total: topkTotal,
            }),
        });
        const data = await res.json();
        if (!data.ok) throw new Error(data.error || '保存评测失败');
        const e = data.eval || {};
        const text = `任务 ${taskId} 评测已保存\n` +
            `人工通过率: ${e.human_pass_rate || 0}% (${e.approved || 0}/${e.reviewed || 0})\n` +
            `Top-K 命中率: ${e.topk_hit_rate || 0}% (${e.topk_hit || 0}/${e.topk_total || 0})`;
        document.getElementById('evalResult').textContent = text;
        await loadTaskList();
    } catch (err) {
        alert('保存评测失败：' + (err.message || String(err)));
    }
}

function useTaskForEval(taskId) {
    const sel = document.getElementById('evalTaskSelect');
    if (!sel) return;
    sel.value = taskId;
    sel.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function parseTagsInput(s) {
    if (!s || !String(s).trim()) return [];
    return String(s).split(/[,，、;；|]+/).map(x => x.trim()).filter(Boolean);
}

function composeTagsToSentence(tags) {
    if (!tags || !tags.length) return '';
    const parts = tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 12);
    if (parts.length === 0) return '';
    if (parts.length === 1) return parts[0] + '。';
    return parts.join('、') + '。';
}

function stopInsightPoll() {
    if (insightPollTimer) {
        clearInterval(insightPollTimer);
        insightPollTimer = null;
    }
}

async function openInsightPanel(id) {
    switchTab('analysis');
    stopInsightPoll();
    insightTaskId = id;
    const el = document.getElementById('insightTaskLabel');
    if (el) el.textContent = '当前任务：' + id;
    await loadTaskDetail(false);
}

async function startAiAnalyze(id) {
    switchTab('analysis');
    try {
        const res = await fetch('/api/tasks/' + encodeURIComponent(id) + '/analyze', {
            method: 'POST',
            cache: 'no-store',
        });
        const data = await res.json();
        if (!data.ok) throw new Error(data.error || '启动失败');
        await openInsightPanel(id);
        await loadTaskList();
    } catch (e) {
        alert('AI 分析：' + (e.message || String(e)));
    }
}

async function loadTaskDetail(silentPoll) {
    const progressEl = document.getElementById('analyzeProgress');
    if (!insightTaskId) {
        if (progressEl) progressEl.style.display = 'none';
        return null;
    }
    try {
        const r = await fetch('/api/tasks/' + encodeURIComponent(insightTaskId), { cache: 'no-store' });
        const data = await r.json();
        if (!data.ok) throw new Error(data.error || '加载失败');
        const t = data.task;
        const aj = t.analyze_job || {};
        if (progressEl) {
            if (aj.state === 'running') {
                progressEl.style.display = '';
                const cur = aj.current_path ? escapeHtml(aj.current_path) : '';
                const phase = escapeHtml(aj.phase_detail || aj.phase || '');
                const om = aj.model ? escapeHtml(String(aj.model)) : '';
                const oh = aj.ollama_host ? escapeHtml(String(aj.ollama_host)) : '';
                progressEl.innerHTML =
                    `<div><b>进度 ${Number(aj.done || 0)}/${Number(aj.total || 0)}</b> · ${phase}</div>` +
                    (oh || om ? `<div style="font-size:11px;color:#9cf;margin-top:4px;">Ollama ${oh}${om ? ' · 模型 ' + om : ''}</div>` : '') +
                    (cur ? `<div style="font-size:11px;word-break:break-all;margin-top:4px;color:#ccc;">当前：${cur}</div>` : '');
            } else {
                progressEl.style.display = (aj.total > 0 || aj.phase_detail) ? '' : 'none';
                if (aj.state === 'done' && aj.total) {
                    progressEl.textContent = `分析阶段结束（共 ${aj.total} 个视频）`;
                } else if (aj.error) {
                    progressEl.innerHTML = `<span style="color:#f88;">${escapeHtml(String(aj.error))}</span>`;
                } else {
                    progressEl.textContent = '';
                }
            }
        }
        renderInsightRows(t);
        if (!silentPoll && aj.state === 'running') {
            stopInsightPoll();
            insightPollTimer = setInterval(() => { loadTaskDetail(true); }, 1000);
        }
        if (silentPoll && aj.state !== 'running') {
            stopInsightPoll();
            loadTaskList();
        }
        return aj.state;
    } catch (e) {
        if (progressEl && !silentPoll) {
            progressEl.style.display = '';
            progressEl.innerHTML = `<span style="color:#f88;">加载任务详情失败：${escapeHtml(e.message || String(e))}</span>`;
        }
        if (!silentPoll) alert(e.message || String(e));
        return null;
    }
}

function renderInsightRows(t) {
    const wrap = document.getElementById('insightTableWrap');
    if (!wrap) return;
    const aj = t.analyze_job || {};
    const jobRunning = aj.state === 'running';
    const rows = (t.insight_rows && t.insight_rows.length)
        ? t.insight_rows.slice()
        : (t.source_files || []).map((p) => Object.assign({ path: p }, (t.insights || {})[p] || {}));
    if (rows.length === 0) {
        wrap.innerHTML = '<div class="analysis-note">该任务没有视频文件。</div>';
        return;
    }
    let html = '<table class="analysis-table"><thead><tr><th>画面预览</th><th>文件</th><th>时间（可改）</th><th>地点</th><th>事件</th><th>标签（可改，供核对）</th><th>短语（可改）</th><th>状态</th><th>准确</th></tr></thead><tbody>';
    rows.forEach((ins) => {
        const p = ins.path || '';
        const st = ins.llm_status || 'idle';
        let statusText = '未分析';
        if (st === 'done') statusText = '已分析';
        else if (st === 'running') {
            if (aj.phase === 'ollama') statusText = '分析中（Ollama）…';
            else if (aj.phase === 'extract_frames') statusText = '分析中（抽帧）…';
            else statusText = '分析中…';
        } else if (st === 'error') statusText = '失败';
        else if (jobRunning && st === 'idle') statusText = '排队中';
        const errLine = (st === 'error' && ins.error) ? `<div style="color:#f88;font-size:10px;">${escapeHtml(String(ins.error).slice(0, 220))}</div>` : '';
        const tagsDisp = (ins.confirmed_tags && ins.confirmed_tags.length) ? ins.confirmed_tags : (ins.tags || []);
        const tagsStr = tagsDisp.join('、');
        const phraseVal = (ins.confirmed_phrase || ins.phrase || '');
        const autoFromTags = composeTagsToSentence(tagsDisp);
        const dis = (st !== 'done') ? 'disabled' : '';
        const checked = ins.user_confirmed ? 'checked' : '';
        const shortName = String(p).split(/[\\/]+/).pop() || p;
        const playUrl = buildVideoPlayUrl(p);
        const thumbSrc = '/api/preview-thumb?path=' + encodeURIComponent(p);
        html += `<tr data-path="${encodeURIComponent(p)}">
            <td style="width:168px;vertical-align:top;padding:6px;">
                <a href="${playUrl}" target="_blank" rel="noopener noreferrer" title="新标签页播放原片" style="display:inline-block;line-height:0;border-radius:6px;overflow:hidden;border:1px solid #333;">
                    <img src="${thumbSrc}" alt="" width="160" height="90" loading="lazy" style="object-fit:cover;display:block;background:#1a1a1a;" onerror="window.insightRowThumbError(event)">
                </a>
                <div style="margin-top:4px;font-size:10px;"><a href="${playUrl}" target="_blank" rel="noopener noreferrer">▶ 播放核对</a></div>
            </td>
            <td style="max-width:140px;font-size:11px;word-break:break-all;" title="${escapeHtml(p)}">${escapeHtml(shortName)}</td>
            <td><input type="text" class="insight-time-inp" value="${escapeHtml(ins.confirmed_time || ins.time_guess || '')}" style="width:130px;font-size:11px;" ${st === 'done' || st === 'error' ? '' : 'disabled'} placeholder="YYYY-MM-DD HH:MM:SS"></td>
            <td style="font-size:11px;">${escapeHtml(ins.place_guess || '')}</td>
            <td style="font-size:11px;">${escapeHtml(ins.event_guess || '')}</td>
            <td><input type="text" class="insight-tags-inp" value="${escapeHtml(tagsStr)}" style="width:120px;font-size:11px;" ${dis}></td>
            <td><textarea class="insight-phrase-ta" rows="2" style="width:160px;font-size:11px;" ${dis}>${escapeHtml(phraseVal)}</textarea>
                <div class="insight-auto-from-tags" style="font-size:10px;color:#8ab4f8;margin-top:4px;line-height:1.35;">由标签连成句：<span class="insight-auto-phrase-text">${escapeHtml(autoFromTags)}</span></div></td>
            <td style="font-size:11px;">${statusText}${errLine}</td>
            <td style="text-align:center;"><input type="checkbox" class="insight-confirm-cb" ${checked} ${dis} title="确认标签与短语无误"></td>
        </tr>`;
    });
    html += '</tbody></table>';
    wrap.innerHTML = html;
    bindInsightTableLiveAutoPhrase();
}

function bindInsightTableLiveAutoPhrase() {
    const wrap = document.getElementById('insightTableWrap');
    if (!wrap || wrap._insightAutoPhraseBound) return;
    wrap._insightAutoPhraseBound = true;
    wrap.addEventListener('input', (e) => {
        const inp = e.target && e.target.closest && e.target.closest('.insight-tags-inp');
        if (!inp || !wrap.contains(inp)) return;
        const tr = inp.closest('tr');
        const span = tr && tr.querySelector('.insight-auto-phrase-text');
        if (span) span.textContent = composeTagsToSentence(parseTagsInput(inp.value));
    });
}

async function saveInsightConfirms() {
    if (!insightTaskId) { alert('请先点某一行的「标签」打开任务'); return; }
    const wrap = document.getElementById('insightTableWrap');
    if (!wrap) return;
    const trs = wrap.querySelectorAll('tbody tr[data-path]');
    const confirms = [];
    trs.forEach(tr => {
        const path = decodeURIComponent(tr.getAttribute('data-path') || '');
        const ta = tr.querySelector('.insight-phrase-ta');
        const ph = ta ? ta.value : '';
        const tin = tr.querySelector('.insight-tags-inp');
        const tags = tin ? parseTagsInput(tin.value) : [];
        const timeInp = tr.querySelector('.insight-time-inp');
        const tstr = timeInp ? timeInp.value : '';
        const cb = tr.querySelector('.insight-confirm-cb');
        const confirmed = cb && cb.checked;
        confirms.push({ path: path, phrase: ph, tags: tags, time: tstr, confirmed: confirmed });
    });
    try {
        const res = await fetch('/api/tasks/' + encodeURIComponent(insightTaskId) + '/confirm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: JSON.stringify({ confirms: confirms }),
        });
        const data = await res.json();
        if (!data.ok) throw new Error(data.error || '保存失败');
        await loadTaskDetail(false);
        await loadTaskList();
        alert('已保存确认状态（请对「已分析」的条目勾选「准确」才会解锁预览重命名）。');
    } catch (e) {
        alert('保存失败：' + (e.message || String(e)));
    }
}

// 搜索防抖
let searchTimer = null;
function debouncedUpdate() {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
        localStorage.setItem('mb_search', searchInput.value);
        sortAndRenderAll();
    }, 200);
}
searchInput.addEventListener('input', debouncedUpdate);

// 排序
function sortWorks(list) {
    const copy = [...list];
    switch (sortKey) {
        case 'name': copy.sort((a,b) => a.name.localeCompare(b.name)); break;
        case 'files': copy.sort((a,b) => (b.video_count+b.image_count) - (a.video_count+a.image_count)); break;
        case 'size': copy.sort((a,b) => b.total_size - a.total_size); break;
        case 'duration': copy.sort((a,b) => b.total_duration - a.total_duration); break;
        case 'mtime': copy.sort((a,b) => b.mtime - a.mtime); break;
    }
    return copy;
}
sortSelect.addEventListener('change', () => {
    sortKey = sortSelect.value;
    localStorage.setItem('mb_sort', sortKey);
    mbSyncSortSelects();
    sortAndRenderAll();
});
const sortSelectDrawer = document.getElementById('sortSelectDrawer');
if (sortSelectDrawer) {
    sortSelectDrawer.addEventListener('change', () => {
        sortSelect.value = sortSelectDrawer.value;
        sortKey = sortSelectDrawer.value;
        localStorage.setItem('mb_sort', sortKey);
        sortAndRenderAll();
        mbCloseMobileDrawer();
    });
}

function mbOpenMobileDrawer() {
    const d = document.getElementById('mbMobileDrawer');
    if (!d) return;
    mbSyncSortSelects();
    mbSyncFilterButtons();
    d.classList.add('active');
    d.setAttribute('aria-hidden', 'false');
}
function mbCloseMobileDrawer() {
    const d = document.getElementById('mbMobileDrawer');
    if (!d) return;
    d.classList.remove('active');
    d.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('mb-mobile-search-open');
}

document.querySelectorAll('.filters button').forEach(btn => {
    btn.addEventListener('click', () => {
        filterType = btn.dataset.filter;
        localStorage.setItem('mb_filter', filterType);
        mbSyncFilterButtons();
        sortAndRenderAll();
        mbCloseMobileDrawer();
    });
});

// 批量选择
function updateBatchBar() {
    batchCountEl.textContent = selectedIds.size;
    const show = selectedIds.size > 0;
    batchBar.classList.toggle('show', show);
    document.body.classList.toggle('batch-open', show);
    const headerBatchPill = document.getElementById('headerBatchPill');
    const headerBatchCount = document.getElementById('headerBatchCount');
    if (headerBatchPill && headerBatchCount) {
        headerBatchCount.textContent = selectedIds.size;
        headerBatchPill.style.display = show ? 'inline-flex' : 'none';
    }
}
function toggleSelect(workId, el) {
    if (selectedIds.has(workId)) { selectedIds.delete(workId); el.checked = false; }
    else { selectedIds.add(workId); el.checked = true; }
    updateBatchBar();
}
function selectAllVisible() {
    const q = searchInput.value.trim().toLowerCase();
    const sorted = sortWorks(allWorks);
    for (const w of sorted) {
        if (workMatchesFilter(w, filterType) && workMatchesSearch(w, q)) {
            selectedIds.add(w.id);
        }
    }
    document.querySelectorAll('.work-card .chk').forEach(c => c.checked = true);
    updateBatchBar();
}
function clearSelection() {
    selectedIds.clear();
    document.querySelectorAll('.work-card .chk').forEach(c => c.checked = false);
    updateBatchBar();
}
async function batchMarkReview(state) {
    const list = Array.from(selectedIds);
    if (list.length === 0) return;
    for (const id of list) {
        await mbPatchReviewWork(id, { tag: state, update_global: false }, false);
    }
    clearSelection();
    sortAndRenderAll();
}
async function batchOpenFinder() {
    const list = Array.from(selectedIds);
    for (const id of list) {
        const w = allWorks.find(x => x.id === id);
        if (w) {
            fetch('/open?path=' + encodeURIComponent(w.path));
            await new Promise(r => setTimeout(r, 300));
        }
    }
}

function workMatchesFilter(w, ft) {
    if (ft === 'all') return true;
    if (ft === 'video') return w.video_count > 0;
    if (ft === 'image') return w.image_count > 0;
    if (ft === 'pending') return getWorkReviewTag(w.id) !== 'kept';
    if (ft === 'kept') return getWorkReviewTag(w.id) === 'kept';
    return true;
}
function mbFilterReviewLabel() {
    if (filterType === 'pending') return ' · 待审阅';
    if (filterType === 'kept') return ' · 已审阅';
    return '';
}
function mbBuildWorksStatusText(listLen, narrowed) {
    const suffix = mbFilterReviewLabel();
    if (allWorks.length > 0) {
        if (narrowed) {
            return '显示 ' + listLen + ' / 共 ' + allWorks.length + ' 个作品' + suffix;
        }
        return '共 ' + listLen + ' 个作品' + suffix;
    }
    return '共 0 个作品';
}
function workMatchesSearch(w, q) {
    if (!q) return true;
    const lq = q.toLowerCase();
    if (w.name.toLowerCase().includes(lq)) return true;
    return w.items.some(it => it.name.toLowerCase().includes(lq));
}

function mbEnsureThumbIO() {
    if (mbThumbIO) return;
    mbThumbIO = new IntersectionObserver(function (ents) {
        for (let k = 0; k < ents.length; k++) {
            const en = ents[k];
            if (!en.isIntersecting) continue;
            const im = en.target;
            const ds = im.getAttribute('data-src');
            if (ds) {
                im.src = ds;
                im.removeAttribute('data-src');
            }
            im.classList.remove('mb-lazy');
            mbThumbIO.unobserve(im);
        }
    }, { root: null, rootMargin: '140px 0px 160px 0px', threshold: 0.01 });
}
function mbRefreshLazyThumbs(root) {
    mbEnsureThumbIO();
    if (!mbThumbIO || !root) return;
    root.querySelectorAll('img.mb-lazy').forEach(function (im) {
        mbThumbIO.observe(im);
    });
}

function renderVirtualSlice(start) {
    const list = mbVirtual.list;
    if (!list.length) return;
    const vh = window.innerHeight || 800;
    const slice = Math.min(list.length, Math.ceil(vh / MB_V_ROW) + 16);
    let s = Math.max(0, Math.min(start, Math.max(0, list.length - slice)));
    const end = Math.min(list.length, s + slice);
    mbVirtual.anchor = s;
    container.innerHTML = '';
    displayedIds.clear();
    const top = document.createElement('div');
    top.className = 'mb-v-spacer';
    top.style.height = (s * MB_V_ROW) + 'px';
    top.setAttribute('aria-hidden', 'true');
    container.appendChild(top);
    for (let i = s; i < end; i++) {
        const w = list[i];
        displayedIds.add(w.id);
        container.appendChild(createWorkCard(w, i));
    }
    const bot = document.createElement('div');
    bot.className = 'mb-v-spacer';
    bot.style.height = ((list.length - end) * MB_V_ROW) + 'px';
    bot.setAttribute('aria-hidden', 'true');
    container.appendChild(bot);
    mbRefreshLazyThumbs(container);
}

function mbScheduleVirtualSync() {
    if (!mbVirtual.active) return;
    if (mbVirtScrollRaf) cancelAnimationFrame(mbVirtScrollRaf);
    mbVirtScrollRaf = requestAnimationFrame(function () {
        mbVirtScrollRaf = 0;
        const list = mbVirtual.list;
        if (!list.length) return;
        const y = window.scrollY;
        const approx = Math.floor(Math.max(0, y - 120) / MB_V_ROW);
        const target = Math.max(0, approx - 6);
        if (Math.abs(target - mbVirtual.anchor) > 5) renderVirtualSlice(target);
    });
}

function hideCardCtx() {
    if (!cardCtxMenu) return;
    cardCtxMenu.style.display = 'none';
    cardCtxMenu.setAttribute('aria-hidden', 'true');
    mbCtxWork = null;
}
function showCardCtx(clientX, clientY, work) {
    if (!cardCtxMenu || !work) return;
    mbCtxWork = work;
    cardCtxMenu.style.display = 'block';
    cardCtxMenu.setAttribute('aria-hidden', 'false');
    const pad = 8;
    const w = cardCtxMenu.offsetWidth || 200;
    const h = cardCtxMenu.offsetHeight || 160;
    let x = clientX;
    let y = clientY;
    if (x + w + pad > window.innerWidth) x = window.innerWidth - w - pad;
    if (y + h + pad > window.innerHeight) y = window.innerHeight - h - pad;
    cardCtxMenu.style.left = Math.max(pad, x) + 'px';
    cardCtxMenu.style.top = Math.max(pad, y) + 'px';
}

function attachCardLongPress(div, work) {
    let t = null;
    let sx = 0;
    let sy = 0;
    function cancel() {
        if (t) { clearTimeout(t); t = null; }
    }
    div.addEventListener('pointerdown', function (e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.target.closest('.chk') || e.target.closest('button') || e.target.closest('a')) return;
        sx = e.clientX;
        sy = e.clientY;
        cancel();
        t = setTimeout(function () {
            t = null;
            showCardCtx(sx, sy, work);
        }, 520);
    });
    div.addEventListener('pointermove', function (e) {
        if (!t) return;
        if (Math.abs(e.clientX - sx) > 14 || Math.abs(e.clientY - sy) > 14) cancel();
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
        div.addEventListener(ev, cancel);
    });
}

function mbNormPath(p) {
    return (p || '').replace(/\\/g, '/').replace(/\/+$/, '');
}

function workCanRemoveEmptyFolder(work) {
    const inp = document.getElementById('scanRootInput');
    const root = inp ? inp.value.trim() : '';
    if (!root || !work || !work.path) return false;
    return mbNormPath(work.path) !== mbNormPath(root);
}

function deleteCurrentWork() {
    const work = allWorks.find(function (w) { return w.id === galleryState.workId; });
    if (work) deleteWorkAllFiles(work);
}

async function deleteWorkAllFiles(work) {
    if (!work || !work.items.length) return;
    const folderNote = workCanRemoveEmptyFolder(work) ? '；若文件夹已空将一并移除' : '';
    if (!confirm('将永久删除「' + work.name + '」内全部 ' + work.items.length + ' 个媒体文件' + folderNote + '，不可恢复。确定？')) return;
    const paths = work.items.map(function (it) { return it.path; });
    try {
        const res = await fetch('/api/works/delete-all', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: JSON.stringify({ work_path: work.path, paths: paths }),
        });
        const data = await res.json();
        if (!data.ok) {
            alert('删除失败: ' + (data.error || '未知错误'));
            return;
        }
        const deletedSet = new Set(data.deleted_paths || []);
        for (let i = work.items.length - 1; i >= 0; i--) {
            if (deletedSet.has(work.items[i].path)) {
                const it = work.items[i];
                if (it.type === 'video') work.video_count--;
                else work.image_count--;
                work.items.splice(i, 1);
            }
        }
        hideCardCtx();
        const modal = document.getElementById('modal');
        const inGallery = modal && modal.classList.contains('active') && galleryState.workId === work.id;
        if (work.items.length === 0) {
            const idx = allWorks.findIndex(function (w) { return w.id === work.id; });
            if (idx >= 0) allWorks.splice(idx, 1);
            closeModal();
            sortAndRenderAll();
        } else {
            sortAndRenderAll();
            if (data.errors && data.errors.length) {
                alert('部分文件未能删除（仍剩余 ' + work.items.length + ' 个）。失败项已记入废纸篓，可在页眉「废纸篓」批量重试。');
            }
            if (inGallery) {
                if (galleryState.itemIdx >= work.items.length) {
                    galleryState.itemIdx = Math.max(0, work.items.length - 1);
                }
                renderGallery();
            }
        }
        mbRefreshTrashBadge(true);
    } catch (err) {
        alert('请求失败: ' + (err.message || String(err)));
    }
}

function preloadAdjacentWorks() {
    const nav = galleryWorkNavListAndIndex();
    const list = nav.list;
    const wi = nav.wi;
    if (!list.length || wi < 0) return;
    function preloadOne(w) {
        if (!w || !w.items || !w.items.length) return;
        const it = w.items[0];
        let u = '';
        if (it.type === 'video') {
            const tl = it.thumbs || [];
            u = tl.length ? buildThumbUrl(tl[0]) : (it.thumb ? buildThumbUrl(it.thumb) : '');
        } else {
            u = it.thumb ? buildThumbUrl(it.thumb) : '';
        }
        if (!u) return;
        const im = new Image();
        im.src = u;
    }
    if (wi > 0) preloadOne(list[wi - 1]);
    if (wi < list.length - 1) preloadOne(list[wi + 1]);
}

function setupGalleryVideoPinch() {
    const wrap = document.getElementById('galleryVideoWrap');
    const vid = document.getElementById('galleryVideo');
    if (!wrap || !vid) return;
    let scale = 1;
    let startDist = 0;
    function dist(a, b) {
        const dx = a.clientX - b.clientX;
        const dy = a.clientY - b.clientY;
        return Math.sqrt(dx * dx + dy * dy);
    }
    wrap.addEventListener('touchstart', function (e) {
        if (e.touches.length === 2) startDist = dist(e.touches[0], e.touches[1]);
    }, { passive: true });
    wrap.addEventListener('touchmove', function (e) {
        if (e.touches.length !== 2 || !startDist) return;
        const d = dist(e.touches[0], e.touches[1]);
        const ratio = d / startDist;
        startDist = d;
        scale = Math.min(4, Math.max(1, scale * ratio));
        wrap.style.transform = 'scale(' + scale + ')';
        wrap.style.transformOrigin = 'center center';
        e.preventDefault();
    }, { passive: false });
    wrap.addEventListener('touchend', function (e) {
        if (e.touches.length < 2) startDist = 0;
        if (e.touches.length === 0 && scale <= 1.02) {
            scale = 1;
            wrap.style.transform = '';
        }
    }, { passive: true });
}


// ==================== Calicat 星级评分与组件辅助 ====================
function getWorkRating(workId) {
    try {
        const val = localStorage.getItem('mb_rating_' + workId);
        return val ? parseInt(val, 10) : 0;
    } catch (e) {
        return 0;
    }
}

function setWorkRating(workId, rating) {
    try {
        if (rating <= 0) {
            localStorage.removeItem('mb_rating_' + workId);
        } else {
            localStorage.setItem('mb_rating_' + workId, String(rating));
        }
    } catch (e) {}
    const card = document.querySelector('.work-card[data-id="' + CSS.escape(workId) + '"]');
    if (card) {
        const starsWrap = card.querySelector('.star-rating');
        if (starsWrap) starsWrap.innerHTML = buildStarsHtml(workId, rating);
    }
    const galWrap = document.getElementById('galleryStarsWrap');
    if (galWrap && typeof galleryState !== 'undefined' && galleryState && galleryState.workId === workId) {
        galWrap.innerHTML = buildStarsHtml(workId, rating);
    }
}

function buildStarsHtml(workId, rating) {
    const r = rating !== undefined ? rating : getWorkRating(workId);
    let html = '';
    const encId = encodeURIComponent(workId || '');
    for (let s = 1; s <= 5; s++) {
        const filled = s <= r ? ' filled' : '';
        const nextR = s === r ? 0 : s;
        html += '<span class="star' + filled + '" data-star="' + s + '" title="' + s + '星" onclick="event.stopPropagation(); setWorkRating(decodeURIComponent(\'' + encId + '\'), ' + nextR + ')">★</span>';
    }
    return html;
}

function showBatchBarFromHeader() {
    if (batchBar) batchBar.classList.add('show');
}

function createWorkCard(work, virtualIndex) {
    const div = document.createElement('div');
    const isSelected = selectedIds.has(work.id);
    div.className = 'work-card' + (isSelected ? ' selected' : '');
    div.dataset.id = work.id;
    if (virtualIndex !== undefined && virtualIndex !== null) div.dataset.vi = String(virtualIndex);
    div.addEventListener('mouseenter', () => { window._hoveredWorkId = work.id; });
    div.addEventListener('mouseleave', () => { if (window._hoveredWorkId === work.id) window._hoveredWorkId = null; });

    // Main item info for badges and tags
    let mainItem = (work.items && work.items.find(it => it.type === 'video')) || (work.items && work.items[0]) || {};
    let durationText = '';
    if (mainItem.duration) durationText = fmtDuration(mainItem.duration);
    else if (work.main_duration) durationText = fmtDuration(work.main_duration);

    let resolutionText = '';
    let resLabel = '';
    if (mainItem.width && mainItem.height) {
        resolutionText = mainItem.width + '×' + mainItem.height;
        if (mainItem.width >= 3840 || mainItem.height >= 2160) resLabel = '4K';
        else if (mainItem.width >= 2560 || mainItem.height >= 1440) resLabel = '2K';
        else if (mainItem.width >= 1920 || mainItem.height >= 1080) resLabel = '1080P';
        else if (mainItem.width >= 1280 || mainItem.height >= 720) resLabel = '720P';
    }

    let codecLabel = '';
    if (mainItem.codec) {
        const c = String(mainItem.codec).toUpperCase();
        if (c.indexOf('HEVC') !== -1 || c.indexOf('H265') !== -1) codecLabel = 'H.265';
        else if (c.indexOf('H264') !== -1 || c.indexOf('AVC') !== -1) codecLabel = 'H.264';
        else if (c.indexOf('PRORES') !== -1) codecLabel = 'ProRes';
        else codecLabel = c;
    }

    let fpsLabel = mainItem.fps ? (Math.round(mainItem.fps) + 'fps') : '';
    let bitrateLabel = '';
    if (mainItem.bitrate) {
        const mbps = (mainItem.bitrate / 1000000).toFixed(1);
        bitrateLabel = mbps + 'Mbps';
    } else if (work.total_size) {
        bitrateLabel = fmtSize(work.total_size);
    }

    // 1. Preview strip with 5 frames
    let previewHtml = '<div class="card-preview-strip"><div class="card-thumbs-grid thumb-strip">';
    let thumbsFound = 0;
    if (work.items) {
        for (let i = 0; i < work.items.length && thumbsFound < 5; i++) {
            const it = work.items[i];
            const tlist = it.type === 'video' ? (it.thumbs || []) : [it.thumb];
            for (let j = 0; j < tlist.length && thumbsFound < 5; j++) {
                const url = buildThumbUrl(tlist[j]);
                const isPh = url === '';
                const lazyAttr = url && !isPh
                    ? ' class="mb-lazy" data-src="' + url.replace(/"/g, '&quot;') + '" src="' + MB_LAZY_PLACEHOLDER + '"'
                    : ' src="' + url + '"';
                previewHtml += '<div class="card-thumb thumb" data-item-idx="' + i + '" data-thumb-idx="' + j + '">';
                previewHtml += '<img' + lazyAttr + ' alt="" draggable="false" onload="this.classList.add(\'loaded\')" onerror="this.classList.add(\'loaded\'); this.style.opacity=\'0.3\';">';
                previewHtml += '<div class="loader"></div>';
                if (isPh) previewHtml += '<div class="ph-icon">❓</div>';
                previewHtml += '</div>';
                thumbsFound++;
            }
        }
    }
    while (thumbsFound < 5) {
        previewHtml += '<div class="card-thumb thumb ph"><div class="loader" style="display:none"></div></div>';
        thumbsFound++;
    }
    previewHtml += '</div>';

    // Capsules on preview
    previewHtml += '<div class="preview-capsule-bar">';
    if (durationText) {
        previewHtml += '<span class="preview-capsule dur-capsule">⏱ ' + escapeHtml(durationText) + '</span>';
    }
    if (resolutionText) {
        previewHtml += '<span class="preview-capsule res-capsule">' + escapeHtml(resolutionText) + '</span>';
    }
    previewHtml += '</div></div>';

    // 2. Title row
    const title = escapeHtml(work.name);
    const reviewTop = buildReviewStripHtml(work.id);
    let titleRowHtml = '<div class="card-title-row">';
    titleRowHtml += '<input type="checkbox" class="chk card-chk" ' + (isSelected ? 'checked' : '') + '>';
    titleRowHtml += '<div class="card-title" title="' + title + '">' + title + '</div>';
    titleRowHtml += reviewTop;
    titleRowHtml += '</div>';

    // 3. Tech tags row
    let techRowHtml = '<div class="card-tech-row">';
    if (resLabel) techRowHtml += '<span class="tech-pill">' + escapeHtml(resLabel) + '</span>';
    if (codecLabel) techRowHtml += '<span class="tech-pill">' + escapeHtml(codecLabel) + '</span>';
    if (fpsLabel) techRowHtml += '<span class="tech-pill">' + escapeHtml(fpsLabel) + '</span>';
    if (bitrateLabel) techRowHtml += '<span class="tech-pill">' + escapeHtml(bitrateLabel) + '</span>';
    techRowHtml += '</div>';

    // 4. Card bottom row: stars, count, more
    const starsHtml = buildStarsHtml(work.id);
    const fileCount = (work.items && work.items.length) || (work.video_count + work.image_count);
    let bottomRowHtml = '<div class="card-bottom-row">';
    bottomRowHtml += '<div class="star-rating" title="打分">' + starsHtml + '</div>';
    bottomRowHtml += '<div class="card-file-count" title="文件数">📄 ' + fileCount + ' files</div>';
    bottomRowHtml += '<button type="button" class="card-more-btn" title="更多操作">⋮</button>';
    bottomRowHtml += '</div>';

    div.innerHTML = previewHtml + titleRowHtml + techRowHtml + bottomRowHtml;

    // Event listeners
    const chk = div.querySelector('.chk');
    if (chk) {
        chk.onclick = (e) => {
            e.stopPropagation();
            toggleSelect(work.id, chk);
            div.classList.toggle('selected', chk.checked);
        };
    }

    const titleEl = div.querySelector('.card-title');
    if (titleEl) {
        titleEl.onclick = (e) => {
            e.stopPropagation();
            openGallery(work.id, 0, -1);
        };
    }

    const moreBtn = div.querySelector('.card-more-btn');
    if (moreBtn) {
        moreBtn.onclick = (e) => {
            e.stopPropagation();
            const r = moreBtn.getBoundingClientRect();
            openCardCtx(work, r.left, r.bottom + 4);
        };
    }

    div.querySelectorAll('.thumb-strip .thumb:not(.ph)').forEach((el) => {
        el.addEventListener('click', (e) => {
            e.stopPropagation();
            const ii = parseInt(el.getAttribute('data-item-idx'), 10);
            const jj = parseInt(el.getAttribute('data-thumb-idx'), 10);
            if (Number.isNaN(ii) || Number.isNaN(jj)) return;
            openGallery(work.id, ii, jj);
        });
    });

    div.addEventListener('click', (e) => {
        if (e.target.closest('.chk') || e.target.closest('.card-title') || e.target.closest('.thumb') || e.target.closest('.review-strip') || e.target.closest('.star-rating') || e.target.closest('.card-more-btn')) return;
        openGallery(work.id, 0, -1);
    });

    attachCardLongPress(div, work);
    return div;
}
function getFilteredSortedWorks() {
    const q = searchInput.value.trim().toLowerCase();
    let list = allWorks.filter(w => workMatchesFilter(w, filterType) && workMatchesSearch(w, q));
    return sortWorks(list);
}

function refreshEmptyHint(filteredCount) {
    const el = document.getElementById('emptyHint');
    if (!el) return;
    if (lastEnumError) {
        el.style.display = 'block';
        el.className = 'empty-hint empty-error';
        el.innerHTML = '<h2>无法枚举扫描目录</h2><p>' + escapeHtml(lastEnumError) + '</p>'
            + '<ul><li>检查 <code>MB_ROOT_DIR</code> 路径是否存在、外置盘是否已挂载</li>'
            + '<li>关闭后使用 <code>MB_ROOT_DIR=/正确路径</code> 再启动</li></ul>';
        return;
    }
    if (scanIdle && allWorks.length === 0) {
        el.style.display = 'block';
        el.className = 'empty-hint';
        el.innerHTML = '<h2>尚未开始扫描</h2><p>请在页眉选择<strong>媒体库</strong>，点击「切换并扫描」。</p>'
            + '<p style="margin-top:10px;color:#777;font-size:12px;">Docker 可在 <code>MB_SCAN_PRESETS</code> 中配置可选库。</p>';
        return;
    }
    if (!scanPollDone) {
        el.style.display = 'none';
        el.innerHTML = '';
        return;
    }
    if (allWorks.length === 0) {
        el.style.display = 'block';
        el.className = 'empty-hint';
        el.innerHTML = '<h2>未发现任何作品</h2><p>本工具将<strong>扫描根目录下的一级子文件夹</strong>（每个含视频/图片的文件夹算一个作品）。</p>'
            + '<ul><li>若媒体都在子文件夹里：确认它们直接在 <code>MB_ROOT_DIR</code> 下面（不是更深层才放文件夹）</li>'
            + '<li>若视频/图片<strong>直接平铺在根目录</strong>：会显示为名为「根目录内的媒体…」的一个作品（本次已支持）</li>'
            + '<li>扩展名需在支持列表内（如 mp4、jpg 等）</li></ul>'
            + '<p style="margin-top:10px;color:#777;font-size:12px;">在页眉「扫描根目录」输入路径后点「应用并扫描」；仍可用环境变量 <code>MB_ROOT_DIR</code> 作为启动默认。</p>';
        return;
    }
    if (filteredCount === 0) {
        el.style.display = 'block';
        el.className = 'empty-hint';
        let extra = '';
        if (filterType === 'pending') {
            extra = '<p>当前没有「待审阅」作品；在画廊中标记为「保留」后会归入「已审阅」。</p>';
        } else if (filterType === 'kept') {
            extra = '<p>当前没有「已审阅」（保留）作品；在画廊中点击「保留」即可标记。</p>';
        } else {
            extra = '<p>库中仍有 ' + allWorks.length + ' 个作品，可能被搜索词或其它筛选条件隐藏。</p>';
        }
        el.innerHTML = '<h2>当前筛选/搜索下没有结果</h2>' + extra
            + '<div class="cta-row"><button type="button" onclick="resetFilters()">恢复全部显示</button>'
            + '<button type="button" class="secondary" onclick="localStorage.clear(); location.reload();">清除本地记录并刷新</button></div>';
        return;
    }
    el.style.display = 'none';
    el.innerHTML = '';
}

function resetFilters() {
    searchInput.value = '';
    filterType = 'all';
    sortKey = 'name';
    sortSelect.value = 'name';
    document.querySelectorAll('.filters button').forEach(b => {
        b.classList.toggle('active', b.dataset.filter === 'all');
    });
    localStorage.removeItem('mb_search');
    localStorage.setItem('mb_filter', 'all');
    localStorage.setItem('mb_sort', 'name');
    sortAndRenderAll();
}

function sortAndRenderAll() {
    const list = getFilteredSortedWorks();
    container.innerHTML = '';
    displayedIds.clear();
    renderOffset = 0;
    mbVirtual.active = false;
    if (scanPollDone || allWorks.length > 0) {
        if (allWorks.length > 0) {
            const narrowed = list.length !== allWorks.length || searchInput.value.trim() !== '' || filterType !== 'all';
            statusEl.textContent = mbBuildWorksStatusText(list.length, narrowed);
        } else {
            statusEl.textContent = '共 0 个作品';
        }
    }
    refreshEmptyHint(list.length);
    // 更新 Calicat 风格子标题统计与底部指标
    const subStats = document.getElementById('mbStatsSummary');
    if (subStats) {
        let fCount = 0;
        for (const w of allWorks) fCount += (w.items ? w.items.length : 0);
        subStats.textContent = allWorks.length + ' 个作品文件夹 / ' + fCount.toLocaleString() + ' 个文件';
    }
    const fTotalFiles = document.getElementById('statTotalFiles');
    const fTotalVideos = document.getElementById('statTotalVideos');
    const fTotalImages = document.getElementById('statTotalImages');
    if (fTotalFiles) {
        let vCount = 0, iCount = 0, fCount = 0;
        for (const w of allWorks) {
            vCount += (w.video_count || 0);
            iCount += (w.image_count || 0);
            fCount += (w.items ? w.items.length : 0);
        }
        fTotalFiles.textContent = fCount.toLocaleString();
        if (fTotalVideos) fTotalVideos.textContent = vCount.toLocaleString();
        if (fTotalImages) fTotalImages.textContent = iCount.toLocaleString();
    }
    mbSyncMobileStatusText();
    if (list.length > MB_V_THRESHOLD) {
        mbVirtual.active = true;
        mbVirtual.list = list;
        mbVirtual.anchor = 0;
        renderVirtualSlice(0);
    } else {
        renderMoreWorks(list);
    }
    mbUpdateContinueReviewUi();
}

function renderMoreWorks(list) {
    if (mbVirtual.active) return;
    const slice = list.slice(renderOffset, renderOffset + mbBatchStepSize());
    for (const w of slice) {
        if (displayedIds.has(w.id)) continue;
        displayedIds.add(w.id);
        container.appendChild(createWorkCard(w));
    }
    renderOffset += slice.length;
    mbRefreshLazyThumbs(container);
}

/** 视口内作品卡片索引范围（与 sticky 页眉大致对齐的 topBar） */
function getVisibleWorkCardRange() {
    const cards = Array.from(container.querySelectorAll('.work-card'));
    if (!cards.length) return { cards, first: -1, last: -1, vh: window.innerHeight, topBar: 88 };
    const vh = window.innerHeight;
    const topBar = 88;
    let first = -1;
    let last = -1;
    for (let i = 0; i < cards.length; i++) {
        const r = cards[i].getBoundingClientRect();
        if (r.bottom > topBar && r.top < vh) {
            if (first < 0) first = i;
            last = i;
        }
    }
    return { cards, first, last, vh, topBar };
}

/**
 * 审阅列表：滚到「下一个作品（文件夹）」卡片。
 * 以视口内最后一个可见卡片为锚，滚到下一张；必要时懒加载。
 */
function goToNextWorkFolder() {
    const list = getFilteredSortedWorks();
    if (mbVirtual.active) {
        const cards = Array.from(container.querySelectorAll('.work-card'));
        if (!cards.length) return;
        const vh = window.innerHeight;
        const topBar = 88;
        let bestVi = -1;
        for (let i = 0; i < cards.length; i++) {
            const r = cards[i].getBoundingClientRect();
            if (r.bottom <= topBar || r.top >= vh) continue;
            const vi = parseInt(cards[i].dataset.vi, 10);
            if (!Number.isNaN(vi)) bestVi = Math.max(bestVi, vi);
        }
        if (bestVi < 0) {
            window.scrollBy({ top: Math.max(160, vh * 0.85), behavior: 'smooth' });
            return;
        }
        const nextVi = bestVi + 1;
        if (nextVi < list.length) {
            window.scrollTo({ top: nextVi * MB_V_ROW - 80, behavior: 'smooth' });
            setTimeout(mbScheduleVirtualSync, 350);
        }
        return;
    }
    let { cards, first, last, vh } = getVisibleWorkCardRange();
    if (!cards.length) return;
    let nextIdx = last + 1;
    if (nextIdx >= cards.length && renderOffset < list.length) {
        renderMoreWorks(list);
        const r2 = getVisibleWorkCardRange();
        cards = r2.cards;
        last = r2.last;
        nextIdx = last + 1;
    }
    if (nextIdx >= 0 && nextIdx < cards.length && cards[nextIdx]) {
        cards[nextIdx].scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
    }
    window.scrollBy({ top: Math.max(160, vh * 0.85), behavior: 'smooth' });
}

/** 审阅列表：滚到「上一个作品」卡片（以视口内首张可见卡片为锚）。 */
function goToPrevWorkFolder() {
    const list = getFilteredSortedWorks();
    if (mbVirtual.active) {
        const cards = Array.from(container.querySelectorAll('.work-card'));
        if (!cards.length) return;
        const vh = window.innerHeight;
        const topBar = 88;
        let minVi = 999999999;
        for (let i = 0; i < cards.length; i++) {
            const r = cards[i].getBoundingClientRect();
            if (r.bottom <= topBar || r.top >= vh) continue;
            const vi = parseInt(cards[i].dataset.vi, 10);
            if (!Number.isNaN(vi)) minVi = Math.min(minVi, vi);
        }
        if (minVi === 999999999) {
            window.scrollBy({ top: -Math.max(160, vh * 0.85), behavior: 'smooth' });
            return;
        }
        const prevVi = minVi - 1;
        if (prevVi >= 0) {
            window.scrollTo({ top: prevVi * MB_V_ROW - 80, behavior: 'smooth' });
            setTimeout(mbScheduleVirtualSync, 350);
        }
        return;
    }
    const { cards, first, vh } = getVisibleWorkCardRange();
    if (!cards.length) return;
    const prevIdx = first - 1;
    if (prevIdx >= 0 && cards[prevIdx]) {
        cards[prevIdx].scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
    }
    window.scrollBy({ top: -Math.max(160, vh * 0.85), behavior: 'smooth' });
}

/** 审阅页且未打开画廊：⌘/Ctrl + ← → 切换作品文件夹（与画廊内左右键区分） */
function handleReviewListFolderNavKeys(e) {
    if (!(e.metaKey || e.ctrlKey)) return false;
    if (e.shiftKey || e.altKey) return false;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return false;
    e.preventDefault();
    if (e.key === 'ArrowRight') goToNextWorkFolder();
    else goToPrevWorkFolder();
    return true;
}

let scrollTimer = null;
window.addEventListener('scroll', () => {
    if (window.scrollY > 400) backToTopBtn.classList.add('show');
    else backToTopBtn.classList.remove('show');
    if (mbVirtual.active) mbScheduleVirtualSync();
    if (scrollTimer) clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
        if (mbVirtual.active) return;
        if ((window.innerHeight + window.scrollY) >= document.body.offsetHeight - 800) {
            const list = getFilteredSortedWorks();
            if (renderOffset < list.length) renderMoreWorks(list);
        }
    }, 100);
});

function scrollToTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function appendWorks(works) {
    let added = false;
    for (const w of works) {
        if (allWorks.find(x => x.id === w.id)) continue;
        allWorks.push(w);
        added = true;
    }
    if (added) sortAndRenderAll();
}

async function poll() {
    const myGen = pollGen;
    try {
        const res = await fetch('/api/progress?since=' + since);
        if (myGen !== pollGen) return;
        const data = await res.json();
        if (myGen !== pollGen) return;
        since = data.next_since;
        scanIdle = !!data.idle;
        if (data.enum_error) lastEnumError = data.enum_error;
        if (data.scan_root) {
            mbSyncScanRootUi(data.scan_root);
        }
        if (data.idle) {
            progressFill.style.width = '0%';
            progressFill.style.background = '';
            scanPollDone = true;
            statusEl.textContent = '请选择媒体库并点击「切换并扫描」';
            sortAndRenderAll();
            mbSyncMobileStatusText();
            return;
        }
        const pct = data.total > 0 ? (data.scanned / data.total * 100) : 0;
        progressFill.style.width = pct + '%';
        if (data.works && data.works.length > 0) appendWorks(data.works);
        if (data.done) {
            progressFill.style.width = '100%';
            progressFill.style.background = '#30d158';
            scanPollDone = true;
            if (allWorks.length === 0) {
                sortAndRenderAll();
            } else {
                const list = getFilteredSortedWorks();
                const narrowed = list.length !== allWorks.length || searchInput.value.trim() !== '' || filterType !== 'all';
                statusEl.textContent = narrowed
                    ? ('扫描完成，显示 ' + list.length + ' / 共 ' + allWorks.length + ' 个作品')
                    : ('扫描完成，共 ' + allWorks.length + ' 个作品');
                refreshEmptyHint(list.length);
    // 更新 Calicat 风格子标题统计与底部指标
    const subStats = document.getElementById('mbStatsSummary');
    if (subStats) {
        let fCount = 0;
        for (const w of allWorks) fCount += (w.items ? w.items.length : 0);
        subStats.textContent = allWorks.length + ' 个作品文件夹 / ' + fCount.toLocaleString() + ' 个文件';
    }
    const fTotalFiles = document.getElementById('statTotalFiles');
    const fTotalVideos = document.getElementById('statTotalVideos');
    const fTotalImages = document.getElementById('statTotalImages');
    if (fTotalFiles) {
        let vCount = 0, iCount = 0, fCount = 0;
        for (const w of allWorks) {
            vCount += (w.video_count || 0);
            iCount += (w.image_count || 0);
            fCount += (w.items ? w.items.length : 0);
        }
        fTotalFiles.textContent = fCount.toLocaleString();
        if (fTotalVideos) fTotalVideos.textContent = vCount.toLocaleString();
        if (fTotalImages) fTotalImages.textContent = iCount.toLocaleString();
    }
            }
            mbRefreshTrashBadge(false);
        } else {
            if (allWorks.length === 0) {
                if (data.total > 0) {
                    statusEl.textContent = '扫描中… ' + data.scanned + '/' + data.total
                        + '（解析较慢的作品完成前，列表可能暂时为空）';
                } else {
                    statusEl.textContent = '未发现含媒体的子文件夹；若只有根目录平铺文件，完成后会出现「根目录内的媒体」作品';
                }
            } else {
                statusEl.textContent = '扫描中… ' + data.scanned + '/' + data.total;
            }
        }
    } catch (e) {
        if (myGen === pollGen) statusEl.textContent = '连接中断，重试中...';
    }
    if (!scanPollDone && myGen === pollGen) {
        setTimeout(poll, 1500);
    }
}

function openGallery(workId, itemIdx, thumbIdx, opts) {
    const work = allWorks.find(w => w.id === workId);
    if (!work || !work.items.length) return;
    mbLastGalleryWorkId = workId;
    let resolvedIdx = itemIdx;
    if (!(opts && opts.forceItemIdx) && itemIdx === 0 && (thumbIdx === -1 || thumbIdx === undefined)) {
        const ent = mbGetWorkReviewEntry(workId);
        if (ent && (ent.last_item_path || ent.last_item_idx != null)) {
            resolvedIdx = mbResolveItemIndex(work, ent.last_item_path, ent.last_item_idx);
        }
    }
    markWorkOpenedKept(workId);
    galleryState = {
        workId,
        itemIdx: Math.max(0, Math.min(resolvedIdx, work.items.length - 1)),
        thumbIdx: thumbIdx !== undefined ? thumbIdx : -1
    };
    sidebarOffset = 0;
    sidebarLimit = work.items.length > 80 ? 40 : work.items.length;
    renderGallery();
    document.getElementById('modal').classList.add('active');
    document.body.classList.add('mb-gallery-open');
    document.body.style.overflow = 'hidden';
}

function renderGallery() {
    const work = allWorks.find(w => w.id === galleryState.workId);
    if (!work) return;
    const item = work.items[galleryState.itemIdx];
    if (!item) return;

    const mediaDiv = document.getElementById('modalMedia');
    const infoDiv = document.getElementById('modalFileInfo');
    const sidebarTitle = document.getElementById('sidebarTitle');
    const fileList = document.getElementById('fileList');
    const url = item.type === 'video' ? buildVideoPlayUrl(item.path) : buildFileUrl(item.path);

    if (item.type === 'video') {
        const needsTc = videoNeedsTranscodePlay(item.path);
        const overlayHtml = needsTc
            ? '<div id="transcodeOverlay" class="transcode-overlay">' + (mbMobile ? '手机端转码中，请稍候…' : '正在转码，请稍候…') + '</div>'
            : '<div id="transcodeOverlay" class="transcode-overlay" style="display:none"></div>';
        mediaDiv.innerHTML = `<div class="video-wrap" id="galleryVideoWrap">${overlayHtml}<video id="galleryVideo" controls preload="metadata" playsinline webkit-playsinline></video></div>`;
        const v = document.getElementById('galleryVideo');
        const ov = document.getElementById('transcodeOverlay');
        if (v && ov) {
            const hideOv = () => { ov.style.display = 'none'; };
            v.addEventListener('playing', hideOv, { once: true });
            v.addEventListener('canplay', hideOv, { once: true });
            v.addEventListener('error', () => { showGalleryVideoError(ov); }, { once: true });
            if (needsTc) {
                prepareGalleryVideo(item.path, v, ov);
            } else {
                v.src = buildVideoPlayUrl(item.path);
            }
        }
        if (v) {
            v.onended = () => {
                const work2 = allWorks.find(w => w.id === galleryState.workId);
                if (work2 && galleryState.itemIdx < work2.items.length - 1) navigate(1);
            };
            v.addEventListener('loadedmetadata', () => {
                const ti = galleryState.thumbIdx;
                if (ti !== undefined && ti >= 0 && item.duration) {
                    v.currentTime = item.duration * (ti + 1) / (THUMB_COUNT + 1);
                } else {
                    v.currentTime = 0;
                }
                v.play().catch(() => {});
            }, { once: true });
            v.focus();
        }
        setupGalleryVideoPinch();
    } else {
        mediaDiv.innerHTML = `<div class="img-wrap" id="imgWrap"><img id="galleryImage" src="${url}" loading="lazy" decoding="async" draggable="false" style="cursor:zoom-in;-webkit-user-drag:none;user-select:none;" /></div>`;
        setupImageZoom();
    }

    const dur = item.duration ? `⏱ ${fmtDuration(item.duration)} · ` : '';
    const res = (item.width && item.height) ? `${item.width}×${item.height} · ` : '';
    const codec = item.codec ? `${item.codec.toUpperCase()} · ` : '';
    const bitrate = item.bitrate ? `${(item.bitrate / 1000000).toFixed(1)}Mbps · ` : '';
    const fps = item.fps ? `${item.fps}fps · ` : '';
    const delBtn = `<span onclick="event.stopPropagation(); deleteCurrentItem();" style="cursor:pointer;color:#ff4444;margin-left:12px;font-size:12px;" title="删除当前：Del / ⌘I">🗑 删除</span>`;
    const delWorkBtn = `<span onclick="event.stopPropagation(); deleteCurrentWork();" style="cursor:pointer;color:#ff6666;margin-left:10px;font-size:12px;" title="删除本作品全部媒体：⇧Del / ⌘⇧I">🗑 删本作品</span>`;
    const reviewBtn = `<button type="button" id="galleryReviewBtn" class="gallery-review-btn" data-work-id="${escapeHtml(work.id)}">标记</button>`;
    const starsHtml = `<span id="galleryStarsWrap" class="star-rating" style="margin-left:14px;vertical-align:middle;display:inline-flex;" title="打分快捷键：数字 1-5（0 清除）">${buildStarsHtml(work.id)}</span>`;
    infoDiv.innerHTML = `${res}${codec}${bitrate}${fps}${dur}${escapeHtml(item.name)} · ${fmtSize(item.size)}${starsHtml}${delBtn}${delWorkBtn}${reviewBtn}`;
    updateGalleryReviewBtn(work.id);
    const sh = document.getElementById('shortcutHint');
    if (sh) {
        if (item.type === 'video') {
            sh.textContent = '← → 快退/快进5s · Shift+←→ 翻文件（末档再→ 进下一作品）· ⌘←⌘→ 切作品 · J/L 退/进10s · 空格/K 播放 · 1-5 评分(0清除) · Del/⌘I 删当前 · ⇧Del/⌘⇧I 删作品 · F 全屏 · ESC 关闭';
        } else {
            sh.textContent = '← → 翻图片（末张再→ 进下一作品首张）· ⌘←⌘→ 切作品 · 滚轮缩放 · 双击还原 · 1-5 评分(0清除) · Del/⌘I 删当前 · ⇧Del/⌘⇧I 删作品 · ESC 关闭';
        }
    }
    sidebarTitle.textContent = work.name;

    renderSidebar(fileList, work, item);

    const activeEl = fileList.querySelector('.file-item.active');
    if (activeEl) activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    preloadAdjacentWorks();
    mbSaveReviewCheckpoint(work.id, item.path, galleryState.itemIdx);
}

function renderSidebar(fileList, work, currentItem) {
    const dock = document.getElementById('sidebarThumbDock');
    let thumbsHtml = '';
    if (currentItem && currentItem.type === 'video' && currentItem.thumbs && currentItem.thumbs.length > 0) {
        thumbsHtml += '<div class="video-thumbs-panel"><h4>视频帧</h4><div class="vt-list">';
        for (let i = 0; i < currentItem.thumbs.length; i++) {
            const url = buildThumbUrl(currentItem.thumbs[i]);
            const active = i === galleryState.thumbIdx ? 'active' : '';
            const onclk = `event.stopPropagation(); jumpToThumb(${i})`;
            thumbsHtml += `<div class="vt-item ${active}" onclick="${onclk}">
                <img src="${url}" onload="this.classList.add('loaded')" onerror="this.style.display='none'">
            </div>`;
        }
        thumbsHtml += '</div></div>';
    }
    if (dock) dock.innerHTML = thumbsHtml;

    const total = work.items.length;
    const showLoadMore = total > sidebarLimit && sidebarOffset + sidebarLimit < total;
    const slice = work.items.slice(sidebarOffset, sidebarOffset + sidebarLimit);

    let html = '';
    for (let i = 0; i < slice.length; i++) {
        const globalIdx = sidebarOffset + i;
        const it = slice[i];
        const active = globalIdx === galleryState.itemIdx ? 'active' : '';
        const thumbUrl = it.thumb ? buildThumbUrl(it.thumb) : '';
        const dur2 = it.duration ? fmtDuration(it.duration) : (it.type === 'video' ? '' : '图片');
        const onclk = `jumpToItem(${globalIdx})`;
        html += `<div class="file-item ${active}" onclick="${onclk}">
            <div class="thumb-wrap">
                <img src="${thumbUrl}" onload="this.classList.add('loaded')" onerror="this.classList.add('loaded'); this.style.display='none'; this.nextElementSibling.style.display='flex';">
                <div class="ph">${it.type==='video'?'▶':'🖼'}</div>
            </div>
            <div class="file-meta">
                <div class="file-name">${escapeHtml(it.name)}</div>
                <div class="file-sub">${dur2} · ${fmtSize(it.size)}</div>
            </div>
        </div>`;
    }
    if (showLoadMore) {
        const remain = total - (sidebarOffset + sidebarLimit);
        html += `<div class="file-load-more" onclick="loadMoreSidebar()">加载更多 (${remain})</div>`;
    }
    fileList.innerHTML = html;
}

function loadMoreSidebar() {
    sidebarLimit += 40;
    const work = allWorks.find(w => w.id === galleryState.workId);
    if (work) {
        const fileList = document.getElementById('fileList');
        const item = work.items[galleryState.itemIdx];
        renderSidebar(fileList, work, item);
    }
}

function jumpToThumb(idx) {
    galleryState.thumbIdx = idx;
    renderGallery();
}

function jumpToItem(idx) {
    galleryState.itemIdx = idx;
    galleryState.thumbIdx = -1;
    renderGallery();
}

/**
 * 当前画廊在「全部作品」中的顺序（与审阅列表一致）；若当前作品被筛掉则退回全库排序。
 */
function galleryWorkNavListAndIndex() {
    const filtered = getFilteredSortedWorks();
    let wi = filtered.findIndex((w) => w.id === galleryState.workId);
    if (wi >= 0) return { list: filtered, wi };
    const sortedAll = sortWorks([...allWorks]);
    wi = sortedAll.findIndex((w) => w.id === galleryState.workId);
    return { list: sortedAll, wi };
}

/** 画廊内：切换到上一/下一作品；dir=+1 打开下一作品首个文件，dir=-1 打开上一作品最后一个文件 */
function openAdjacentWorkFromGallery(dir) {
    const { list, wi } = galleryWorkNavListAndIndex();
    if (!list.length || wi < 0) return;
    const target = list[wi + dir];
    if (!target || !target.items.length) return;
    if (dir > 0) {
        openGallery(target.id, 0, -1);
    } else {
        openGallery(target.id, target.items.length - 1, -1);
    }
    ensureWorkCardInDomAndScroll(target.id);
}

/** 懒加载列表卡片直到目标作品出现在 DOM，再滚到可见 */
function ensureWorkCardInDomAndScroll(workId) {
    const list = getFilteredSortedWorks();
    const idx = list.findIndex((w) => w.id === workId);
    if (mbVirtual.active && idx >= 0) {
        renderVirtualSlice(Math.max(0, idx - 8));
        requestAnimationFrame(() => {
            const card = document.querySelector('.work-card[data-id="' + CSS.escape(workId) + '"]');
            if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
        return;
    }
    if (idx < 0) {
        const card0 = document.querySelector('.work-card[data-id="' + CSS.escape(workId) + '"]');
        if (card0) card0.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return;
    }
    for (let n = 0; n < 200; n++) {
        const card = document.querySelector('.work-card[data-id="' + CSS.escape(workId) + '"]');
        if (card) {
            card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            return;
        }
        if (renderOffset >= list.length) return;
        renderMoreWorks(list);
    }
}

function navigate(dir) {
    const work = allWorks.find(w => w.id === galleryState.workId);
    if (!work) return;
    const newIdx = galleryState.itemIdx + dir;
    if (newIdx >= 0 && newIdx < work.items.length) {
        galleryState.itemIdx = newIdx;
        galleryState.thumbIdx = -1;
        renderGallery();
        return;
    }
    if (newIdx >= work.items.length && dir > 0) {
        openAdjacentWorkFromGallery(1);
        return;
    }
    if (newIdx < 0 && dir < 0) {
        openAdjacentWorkFromGallery(-1);
        return;
    }
}

/**
 * 删除成功/失败后，画廊应落在的「下一屏」位置（与成功删除后的观感一致）。
 * @param {object} work 当前作品
 * @param {boolean} itemRemoved 是否已从 work.items 移除该文件
 */
function advanceGalleryAfterDeleteAttempt(work, itemRemoved) {
    if (!work || !work.items.length) return;
    const i = galleryState.itemIdx;
    if (itemRemoved) {
        if (galleryState.itemIdx >= work.items.length) {
            galleryState.itemIdx = work.items.length - 1;
        }
        galleryState.thumbIdx = -1;
        renderGallery();
        return;
    }
    if (work.items.length > 1) {
        if (i < work.items.length - 1) {
            galleryState.itemIdx = i + 1;
        } else {
            galleryState.itemIdx = i - 1;
        }
        galleryState.thumbIdx = -1;
        renderGallery();
        return;
    }
    const nav = galleryWorkNavListAndIndex();
    if (nav.wi >= 0 && nav.wi < nav.list.length - 1) {
        openAdjacentWorkFromGallery(1);
        return;
    }
    galleryState.thumbIdx = -1;
    renderGallery();
}

async function deleteCurrentItem() {
    const work = allWorks.find(w => w.id === galleryState.workId);
    if (!work) return;
    const item = work.items[galleryState.itemIdx];
    if (!item) return;

    let deleteOk = false;
    try {
        const res = await fetch('/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: JSON.stringify({ path: item.path }),
        });
        const data = await res.json();
        if (!data.ok) {
            let msg = '删除失败: ' + (data.error || '未知错误');
            if (data.queued) msg += '\\n已加入废纸篓清单（当前 ' + (data.trash_count || 0) + ' 项），可点页眉「废纸篓」批量重试。';
            alert(msg);
            mbRefreshTrashBadge(true);
            advanceGalleryAfterDeleteAttempt(work, false);
            return;
        }
        deleteOk = true;
    } catch (e) {
        alert('删除失败: ' + e.message);
        advanceGalleryAfterDeleteAttempt(work, false);
        return;
    }

    if (!deleteOk) return;

    work.items.splice(galleryState.itemIdx, 1);
    if (item.type === 'video') work.video_count--;
    else work.image_count--;

    if (work.items.length === 0) {
        const idx = allWorks.findIndex(w => w.id === work.id);
        if (idx >= 0) allWorks.splice(idx, 1);
        closeModal();
        sortAndRenderAll();
        return;
    }

    advanceGalleryAfterDeleteAttempt(work, true);
}

function closeModal() {
    const v = document.getElementById('galleryVideo');
    if (v) {
        try { v.pause(); } catch (e) {}
        v.removeAttribute('src');
        try { v.load(); } catch (e2) {}
    }
    const modal = document.getElementById('modal');
    modal.classList.remove('active');
    setTimeout(() => { document.getElementById('modalMedia').innerHTML = ''; }, 250);
    document.body.style.overflow = '';
    document.body.classList.remove('mb-gallery-open');
    if (mbMobile && mobileTabbar) {
        mobileTabbar.querySelectorAll('[data-mtab]').forEach((btn) => {
            btn.classList.toggle('active', btn.getAttribute('data-mtab') === 'works');
        });
    }
    galleryState = { workId: null, itemIdx: 0 };
    mbSyncMobileStatusText();
}

function setupImageZoom() {
    const wrap = document.getElementById('imgWrap');
    const img = document.getElementById('galleryImage');
    if (!wrap || !img) return;
    let scale = 1;
    let panning = false;
    let pointX = 0;
    let pointY = 0;
    let startX = 0;
    let startY = 0;

    function setTransform() {
        img.style.transform = `translate(${pointX}px, ${pointY}px) scale(${scale})`;
        img.style.cursor = scale > 1 ? 'grab' : 'zoom-in';
    }

    img.addEventListener('wheel', (e) => {
        e.preventDefault();
        const delta = e.deltaY > 0 ? -0.15 : 0.15;
        const newScale = Math.min(5, Math.max(1, scale + delta));
        if (newScale !== scale) {
            scale = newScale;
            if (scale === 1) { pointX = 0; pointY = 0; }
            setTransform();
        }
    }, { passive: false });

    img.addEventListener('mousedown', (e) => {
        if (scale <= 1) return;
        e.preventDefault();
        panning = true;
        startX = e.clientX - pointX;
        startY = e.clientY - pointY;
        img.style.cursor = 'grabbing';
    });

    window.addEventListener('mousemove', (e) => {
        if (!panning) return;
        pointX = e.clientX - startX;
        pointY = e.clientY - startY;
        setTransform();
    });

    window.addEventListener('mouseup', () => {
        if (panning) {
            panning = false;
            img.style.cursor = scale > 1 ? 'grab' : 'zoom-in';
        }
    });

    img.addEventListener('dblclick', () => {
        scale = 1;
        pointX = 0;
        pointY = 0;
        setTransform();
    });

    let pinchStart = 0;
    function td(a, b) {
        const dx = a.clientX - b.clientX;
        const dy = a.clientY - b.clientY;
        return Math.sqrt(dx * dx + dy * dy);
    }
    wrap.addEventListener('touchstart', (e) => {
        if (e.touches.length === 2) pinchStart = td(e.touches[0], e.touches[1]);
    }, { passive: true });
    wrap.addEventListener('touchmove', (e) => {
        if (e.touches.length !== 2 || !pinchStart) return;
        const d = td(e.touches[0], e.touches[1]);
        const ratio = d / pinchStart;
        pinchStart = d;
        const newScale = Math.min(5, Math.max(1, scale * ratio));
        if (newScale !== scale) {
            scale = newScale;
            if (scale === 1) { pointX = 0; pointY = 0; }
            setTransform();
        }
        e.preventDefault();
    }, { passive: false });
    wrap.addEventListener('touchend', (e) => {
        if (e.touches.length < 2) pinchStart = 0;
    }, { passive: true });
}

function toggleGalleryFullscreen() {
    if (document.fullscreenElement) {
        document.exitFullscreen();
    } else {
        document.getElementById('modal').requestFullscreen();
    }
}

// 事件委托：卡片列表中的"标为待审"按钮
document.addEventListener('click', (e) => {
    const pendingBtn = e.target.closest('.review-to-pending');
    if (pendingBtn) {
        e.stopPropagation();
        const workId = pendingBtn.dataset.workId;
        if (workId) setWorkReviewPending(workId);
        return;
    }
    // 画廊中的审阅切换按钮
    const reviewBtn = e.target.closest('#galleryReviewBtn');
    if (reviewBtn) {
        e.stopPropagation();
        const workId = reviewBtn.dataset.workId;
        if (workId) toggleWorkReview(workId);
        return;
    }
});

document.addEventListener('keydown', (e) => {
    if (mbTrashOverlay && mbTrashOverlay.classList.contains('active')) {
        if (e.key === 'Escape') {
            e.preventDefault();
            mbCloseTrashPanel();
            return;
        }
    }
    const modal = document.getElementById('modal');
    if (!modal || !modal.classList.contains('active')) {
        const el = e.target;
        if (el && el.closest && el.closest('input, textarea, select, [contenteditable="true"]')) {
            return;
        }
        // 列表视图：鼠标悬停在卡片上时按 1-5 / 0 快速打分
        if (window._hoveredWorkId && e.key >= '0' && e.key <= '5' && !e.metaKey && !e.ctrlKey && !e.altKey) {
            e.preventDefault();
            setWorkRating(window._hoveredWorkId, parseInt(e.key, 10));
            return;
        }
        if (typeof activeTab !== 'undefined' && activeTab === 'review') {
            handleReviewListFolderNavKeys(e);
        }
        return;
    }
    const v = document.getElementById('galleryVideo');
    const img = document.getElementById('galleryImage');

    // 全局（画廊打开时）
    if (e.key === 'Escape') { closeModal(); return; }

    // 删除快捷键：支持 ⌘I / Ctrl+I 与 Delete / Backspace 单键
    if ((e.key === 'i' || e.key === 'I') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (e.shiftKey) deleteCurrentWork();
        else deleteCurrentItem();
        return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
        const el = e.target;
        if (!el || !el.closest || !el.closest('input, textarea, select, [contenteditable="true"]')) {
            e.preventDefault();
            if (e.shiftKey) deleteCurrentWork();
            else deleteCurrentItem();
            return;
        }
    }

    // 打分快捷键：数字键 1-5 打分，0 清除打分
    if (e.key >= '0' && e.key <= '5' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const el = e.target;
        if (!el || !el.closest || !el.closest('input, textarea, select, [contenteditable="true"]')) {
            e.preventDefault();
            if (typeof galleryState !== 'undefined' && galleryState && galleryState.workId) {
                setWorkRating(galleryState.workId, parseInt(e.key, 10));
            }
            return;
        }
    }
    // ⌘/Ctrl + 左右：切换作品（不进视频快进/图片翻张）
    if ((e.metaKey || e.ctrlKey) && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        if (e.key === 'ArrowRight') openAdjacentWorkFromGallery(1);
        else openAdjacentWorkFromGallery(-1);
        return;
    }

    // 视频播放控制
    if (v) {
        if (e.key === ' ' || e.key === 'k' || e.key === 'K') {
            e.preventDefault();
            v.paused ? v.play() : v.pause();
            return;
        }
        if (e.key === 'f' || e.key === 'F') {
            e.preventDefault();
            if (document.fullscreenElement) {
                document.exitFullscreen();
            } else {
                v.requestFullscreen();
            }
            return;
        }
        if (e.key === 'm' || e.key === 'M') {
            e.preventDefault();
            v.muted = !v.muted;
            return;
        }
        if (e.key === 'ArrowUp') {
            e.preventDefault();
            v.volume = Math.min(1, v.volume + 0.1);
            return;
        }
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            v.volume = Math.max(0, v.volume - 0.1);
            return;
        }
        // Shift + 左右 = 翻页；纯左右 = 快进/快退
        if (e.key === 'ArrowLeft') {
            if (e.shiftKey) { navigate(-1); }
            else { e.preventDefault(); v.currentTime = Math.max(0, v.currentTime - 5); }
            return;
        }
        if (e.key === 'ArrowRight') {
            if (e.shiftKey) { navigate(1); }
            else { e.preventDefault(); v.currentTime = Math.min(v.duration || Infinity, v.currentTime + 5); }
            return;
        }
        if (e.key === 'j' || e.key === 'J') {
            e.preventDefault();
            v.currentTime = Math.max(0, v.currentTime - 10);
            return;
        }
        if (e.key === 'l' || e.key === 'L') {
            e.preventDefault();
            v.currentTime = Math.min(v.duration || Infinity, v.currentTime + 10);
            return;
        }
        // 逐帧（暂停时）
        if (e.key === ',' || e.key === '<') {
            e.preventDefault();
            if (v.paused && v.readyState >= 2) {
                v.currentTime = Math.max(0, v.currentTime - (1 / (v.fps || 30)));
            }
            return;
        }
        if (e.key === '.' || e.key === '>') {
            e.preventDefault();
            if (v.paused && v.readyState >= 2) {
                v.currentTime = Math.min(v.duration || Infinity, v.currentTime + (1 / (v.fps || 30)));
            }
            return;
        }
    }

    // 图片键盘控制（左右翻页）
    if (img) {
        if (e.key === 'ArrowLeft') { navigate(-1); return; }
        if (e.key === 'ArrowRight') { navigate(1); return; }
    }
});

let touchStartX = 0;
let touchStartY = 0;
let touchEndX = 0;
document.getElementById('modalMain').addEventListener('touchstart', (e) => {
    if (!e.touches || e.touches.length !== 1) return;
    touchStartX = e.touches[0].screenX;
    touchStartY = e.touches[0].screenY;
}, { passive: true });
document.getElementById('modalMain').addEventListener('touchend', (e) => {
    if (!e.changedTouches || e.changedTouches.length !== 1) return;
    touchEndX = e.changedTouches[0].screenX;
    const touchEndY = e.changedTouches[0].screenY;
    const dx = touchStartX - touchEndX;
    const dy = touchStartY - touchEndY;
    if (Math.abs(dx) > 120 && Math.abs(dy) < 55) {
        if (dx > 0) openAdjacentWorkFromGallery(1);
        else openAdjacentWorkFromGallery(-1);
    } else if (Math.abs(dx) > 50) {
        if (dx > 0) navigate(1);
        else navigate(-1);
    }
}, { passive: true });

document.getElementById('modalMain').addEventListener('click', (e) => {
    if (e.target.id === 'modalMain') closeModal();
});

function mbGetScanRootSwitchPath() {
    const sel = document.getElementById('scanRootPreset');
    const inp = document.getElementById('scanRootInput');
    if (MB_SCAN_PRESET_MODE && MB_SCAN_PRESETS && MB_SCAN_PRESETS.length && sel && !sel.classList.contains('mb-hidden')) {
        return (sel.value || '').trim();
    }
    return inp ? inp.value.trim() : '';
}

function mbSyncScanRootUi(path) {
    const inp = document.getElementById('scanRootInput');
    const sel = document.getElementById('scanRootPreset');
    const drawerSel = document.getElementById('scanRootPresetDrawer');
    if (inp && document.activeElement !== inp) inp.value = path;
    if (sel && document.activeElement !== sel) sel.value = path;
    if (drawerSel && document.activeElement !== drawerSel) drawerSel.value = path;
}

function mbFillScanPresetSelect(selectEl, currentPath) {
    if (!selectEl || !MB_SCAN_PRESETS || !MB_SCAN_PRESETS.length) return;
    selectEl.innerHTML = '';
    MB_SCAN_PRESETS.forEach((p) => {
        const o = document.createElement('option');
        o.value = p.path;
        o.textContent = p.label + ' (' + p.path + ')';
        selectEl.appendChild(o);
    });
    if (currentPath) selectEl.value = currentPath;
}

function mbInitScanPresetUi() {
    if (!MB_SCAN_PRESET_MODE || !MB_SCAN_PRESETS || !MB_SCAN_PRESETS.length) return;
    const inp = document.getElementById('scanRootInput');
    const sel = document.getElementById('scanRootPreset');
    const lbl = document.getElementById('scanRootLabel');
    const btn = document.getElementById('applyScanRoot');
    const row = document.getElementById('scanRootRow');
    const drawerBlock = document.getElementById('mbDrawerScanRootBlock');
    const drawerSel = document.getElementById('scanRootPresetDrawer');
    const cur = inp ? inp.value.trim() : '';
    if (inp) inp.style.display = 'none';
    if (lbl) lbl.textContent = '媒体库';
    if (sel) {
        sel.classList.remove('mb-hidden');
        sel.removeAttribute('aria-hidden');
        mbFillScanPresetSelect(sel, cur);
    }
    if (row) row.classList.add('mb-preset-mode');
    if (btn) btn.textContent = '切换并扫描';
    if (drawerBlock) drawerBlock.style.display = 'block';
    if (drawerSel) mbFillScanPresetSelect(drawerSel, cur);
}

async function mbApplyScanRootSwitch() {
    const path = mbGetScanRootSwitchPath();
    if (!path) { alert('请选择媒体库'); return; }
    try {
        const res = await fetch('/api/set-scan-root', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path }),
        });
        const data = await res.json();
        if (!data.ok) { alert(data.error || '设置失败'); return; }
        mbSyncScanRootUi(data.path);
        pollGen++;
        since = 0;
        allWorks = [];
        scanPollDone = false;
        scanIdle = false;
        lastEnumError = null;
        selectedIds.clear();
        progressFill.style.width = '0%';
        progressFill.style.background = '';
        sortAndRenderAll();
        poll();
        mbLoadReviewState();
        mbRefreshTrashBadge(true);
        mbCloseMobileDrawer();
    } catch (e) {
        alert(e.message || String(e));
    }
}

(function mbInitShell() {
    mbInitScanPresetUi();
    if (MB_SCAN_READONLY && !MB_SCAN_PRESET_MODE) {
        const row = document.getElementById('scanRootRow');
        const scanRootInput = document.getElementById('scanRootInput');
        const path = scanRootInput ? scanRootInput.value.trim() : '';
        if (row) row.classList.add('mb-scan-hidden');
        const brand = document.querySelector('header .brand');
        if (brand && path && !document.getElementById('mbScanRootHint')) {
            const hint = document.createElement('div');
            hint.id = 'mbScanRootHint';
            hint.className = 'mb-scan-root-hint';
            hint.textContent = '扫描根：' + path + ' · Docker 请在 docker-compose.yml 修改 MB_ROOT_DIR / volumes 后重启';
            brand.appendChild(hint);
        }
        const applyBtn = document.getElementById('applyScanRoot');
        if (applyBtn) applyBtn.style.display = 'none';
        const drawerExit = document.getElementById('mbDrawerExit');
        if (drawerExit) drawerExit.style.display = 'none';
    }
    const drawer = document.getElementById('mbMobileDrawer');
    const drawerClose = document.getElementById('mbMobileDrawerClose');
    if (drawer) {
        drawer.addEventListener('click', (e) => {
            if (e.target === drawer) mbCloseMobileDrawer();
        });
    }
    if (drawerClose) drawerClose.addEventListener('click', mbCloseMobileDrawer);
    const mbMobileFilterBtn = document.getElementById('mbMobileFilterBtn');
    if (mbMobileFilterBtn) mbMobileFilterBtn.addEventListener('click', mbOpenMobileDrawer);
    const mbMobileSearchBtn = document.getElementById('mbMobileSearchBtn');
    if (mbMobileSearchBtn) {
        mbMobileSearchBtn.addEventListener('click', () => {
            document.body.classList.toggle('mb-mobile-search-open');
            if (document.body.classList.contains('mb-mobile-search-open')) {
                searchInput.focus();
            }
        });
    }
    const mbMobileTrashBtn = document.getElementById('mbMobileTrashBtn');
    if (mbMobileTrashBtn) mbMobileTrashBtn.addEventListener('click', () => mbOpenTrashPanel());
    const mbDrawerReset = document.getElementById('mbDrawerResetReview');
    if (mbDrawerReset) mbDrawerReset.addEventListener('click', () => { resetAllReviewTags(); mbCloseMobileDrawer(); });
    const mbContinueBtn = document.getElementById('mbContinueReview');
    if (mbContinueBtn) mbContinueBtn.addEventListener('click', () => { mbContinueReview(); });
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') mbLoadReviewState();
    });
    const mbDrawerExit = document.getElementById('mbDrawerExit');
    if (mbDrawerExit) mbDrawerExit.addEventListener('click', () => document.getElementById('exitApp')?.click());
    const mbGalClose = document.getElementById('mbGalClose');
    const mbGalPrev = document.getElementById('mbGalPrev');
    const mbGalNext = document.getElementById('mbGalNext');
    const mbGalDelete = document.getElementById('mbGalDelete');
    const mbGalDeleteWork = document.getElementById('mbGalDeleteWork');
    const mbGalReview = document.getElementById('mbGalReview');
    if (mbGalClose) mbGalClose.addEventListener('click', () => closeModal());
    if (mbGalPrev) mbGalPrev.addEventListener('click', () => navigate(-1));
    if (mbGalNext) mbGalNext.addEventListener('click', () => navigate(1));
    if (mbGalDelete) mbGalDelete.addEventListener('click', () => deleteCurrentItem());
    if (mbGalDeleteWork) mbGalDeleteWork.addEventListener('click', () => deleteCurrentWork());
    if (mbGalReview) {
        mbGalReview.addEventListener('click', () => {
            const work = allWorks.find(w => w.id === galleryState.workId);
            if (work) toggleWorkReview(work.id);
        });
    }
    const tc = document.getElementById('worksColToggle');
    const wc = document.getElementById('worksColumn');
    if (tc && wc) {
        tc.addEventListener('click', () => {
            wc.classList.toggle('mb-collapsed');
            tc.setAttribute('aria-expanded', wc.classList.contains('mb-collapsed') ? 'false' : 'true');
        });
    }
    if (mobileTabbar) {
        mobileTabbar.querySelectorAll('[data-mtab]').forEach((btn) => {
            btn.addEventListener('click', () => {
                mobileTabbar.querySelectorAll('[data-mtab]').forEach((b) => {
                    b.classList.toggle('active', b === btn);
                });
                const t = btn.getAttribute('data-mtab');
                if (t === 'works') {
                    closeModal();
                    if (reviewShell) reviewShell.scrollIntoView({ block: 'start' });
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                } else if (t === 'gallery') {
                    if (mbContinueReview()) return;
                    const ok = mbLastGalleryWorkId && allWorks.some((x) => x.id === mbLastGalleryWorkId);
                    if (ok) openGallery(mbLastGalleryWorkId, 0, -1);
                    else {
                        const fl = getFilteredSortedWorks();
                        if (fl.length) openGallery(fl[0].id, 0, -1);
                        else alert('暂无作品');
                    }
                } else if (t === 'more') {
                    mbOpenMobileDrawer();
                }
            });
        });
    }
    if (cardCtxMenu) {
        cardCtxMenu.addEventListener('click', (e) => {
            const b = e.target.closest('[data-ctx-act]');
            if (!b || !mbCtxWork) return;
            e.preventDefault();
            e.stopPropagation();
            const act = b.getAttribute('data-ctx-act');
            const w = mbCtxWork;
            if (act === 'open') openGallery(w.id, 0, -1);
            else if (act === 'finder') fetch('/open?path=' + encodeURIComponent(w.path));
            else if (act === 'rename') alert('请在访达 / 资源管理器中重命名该作品文件夹，回到页眉点击「应用并扫描」刷新媒体库。');
            else if (act === 'rescan') {
                selectedIds.clear();
                selectedIds.add(w.id);
                updateBatchBar();
                switchTab('analysis');
                sortAndRenderAll();
                const ti = document.getElementById('taskNameInput');
                if (ti) ti.focus();
                alert('已勾选该作品并切换到「视频分析任务」：填写任务名后点「用当前勾选创建任务」，即可重新跑 AI 标签。');
            } else if (act === 'delete') {
                deleteWorkAllFiles(w);
                return;
            }
            hideCardCtx();
        });
    }
    document.addEventListener('click', (e) => {
        if (cardCtxMenu && cardCtxMenu.style.display === 'block' && !e.target.closest('#cardCtxMenu')) hideCardCtx();
    });
})();

(function restore() {
    const s = localStorage.getItem('mb_search');
    const f = localStorage.getItem('mb_filter');
    const so = localStorage.getItem('mb_sort');
    if (s !== null) searchInput.value = s;
    if (f !== null) {
        filterType = f;
        document.querySelectorAll('.filters button').forEach(b => {
            b.classList.toggle('active', b.dataset.filter === f);
        });
    }
    if (so !== null) { sortKey = so; sortSelect.value = so; }
    const resetReviewBtn = document.getElementById('resetAllReviewTags');
    if (resetReviewBtn) {
        resetReviewBtn.addEventListener('click', (ev) => {
            ev.preventDefault();
            resetAllReviewTags();
        });
    }
    const applyScanRoot = document.getElementById('applyScanRoot');
    const scanRootInput = document.getElementById('scanRootInput');
    const exitAppBtn = document.getElementById('exitApp');
    if (exitAppBtn) {
        exitAppBtn.addEventListener('click', async () => {
            if (!confirm('确定退出 Media Browser？\\n将停止扫描并关闭本地服务（打包版会退出整个应用）。')) return;
            try {
                await fetch('/api/shutdown', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: '{}',
                });
            } catch (e) {}
            alert('已退出。可关闭此标签页；若从终端启动，终端应已返回提示符。');
        });
    }
    if (applyScanRoot && scanRootInput) {
        applyScanRoot.addEventListener('click', () => { mbApplyScanRootSwitch(); });
    }
    const applyScanRootDrawer = document.getElementById('applyScanRootDrawer');
    if (applyScanRootDrawer) {
        applyScanRootDrawer.addEventListener('click', () => { mbApplyScanRootSwitch(); });
    }
    const scanRootPreset = document.getElementById('scanRootPreset');
    const scanRootPresetDrawer = document.getElementById('scanRootPresetDrawer');
    if (scanRootPreset && scanRootPresetDrawer) {
        scanRootPreset.addEventListener('change', () => { scanRootPresetDrawer.value = scanRootPreset.value; });
        scanRootPresetDrawer.addEventListener('change', () => { scanRootPreset.value = scanRootPresetDrawer.value; });
    }
    const tabReview = document.getElementById('tabReview');
    const tabAnalysis = document.getElementById('tabAnalysis');
    const createTaskBtn = document.getElementById('createTaskBtn');
    const refreshTasksBtn = document.getElementById('refreshTasksBtn');
    const saveEvalBtn = document.getElementById('saveEvalBtn');
    if (tabReview) tabReview.addEventListener('click', () => switchTab('review'));
    if (tabAnalysis) tabAnalysis.addEventListener('click', () => switchTab('analysis'));
    if (createTaskBtn) createTaskBtn.addEventListener('click', createAnalysisTask);
    if (refreshTasksBtn) refreshTasksBtn.addEventListener('click', loadTaskList);
    if (saveEvalBtn) saveEvalBtn.addEventListener('click', saveTaskEvaluation);
    // 任务表按钮使用内联 onclick，需要挂到全局
    window.previewAnalysisTask = previewAnalysisTask;
    window.executeAnalysisTask = executeAnalysisTask;
    window.rollbackAnalysisTask = rollbackAnalysisTask;
    window.useTaskForEval = useTaskForEval;
    window.startAiAnalyze = startAiAnalyze;
    window.openInsightPanel = openInsightPanel;
    const loadInsightBtn = document.getElementById('loadInsightBtn');
    const saveConfirmBtn = document.getElementById('saveConfirmBtn');
    if (loadInsightBtn) loadInsightBtn.addEventListener('click', () => loadTaskDetail(false));
    if (saveConfirmBtn) saveConfirmBtn.addEventListener('click', saveInsightConfirms);
    const mbTrashClose = document.getElementById('mbTrashClose');
    if (mbTrashBtn) mbTrashBtn.addEventListener('click', () => { mbOpenTrashPanel(); });
    if (mbTrashClose) mbTrashClose.addEventListener('click', mbCloseTrashPanel);
    if (mbTrashOverlay) mbTrashOverlay.addEventListener('click', (ev) => {
        if (ev.target === mbTrashOverlay) mbCloseTrashPanel();
    });
    const mbTrashRetryAllBtn = document.getElementById('mbTrashRetryAll');
    if (mbTrashRetryAllBtn) mbTrashRetryAllBtn.addEventListener('click', mbTrashRetryAllAction);
    const mbTrashSelectAll = document.getElementById('mbTrashSelectAll');
    if (mbTrashSelectAll && !mbTrashSelectAll.dataset.mbBound) {
        mbTrashSelectAll.dataset.mbBound = '1';
        mbTrashSelectAll.addEventListener('change', function () {
            if (!mbTrashListWrap) return;
            const on = mbTrashSelectAll.checked;
            mbTrashListWrap.querySelectorAll('.mb-trash-row-chk').forEach(function (c) { c.checked = on; });
            mbTrashUpdateSelectionUi();
        });
    }
    const mbTrashDeleteSelectedBtn = document.getElementById('mbTrashDeleteSelected');
    if (mbTrashDeleteSelectedBtn && !mbTrashDeleteSelectedBtn.dataset.mbBound) {
        mbTrashDeleteSelectedBtn.dataset.mbBound = '1';
        mbTrashDeleteSelectedBtn.addEventListener('click', function () { mbTrashDeleteSelectedAction(); });
    }
    setTimeout(function () { mbRefreshTrashBadge(true); }, 600);
    switchTab('review');
})();

mbLoadReviewState();
poll();

// ⌘K 聚焦搜索
window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (searchInput) {
            searchInput.focus();
            searchInput.select();
        }
    }
});
