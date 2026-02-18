// State
let allLinks = [];
let filteredLinks = [];
let selectedUrls = new Set();
let downloadMap = new Map(); // downloadId -> url

document.addEventListener('DOMContentLoaded', init);

async function init() {
    const saved = await chrome.storage.local.get(['pdfLinks', 'theme']);
    allLinks = saved.pdfLinks || [];

    // Apply theme
    if (saved.theme === 'dark') document.body.classList.add('dark');
    updateThemeIcon();

    setupListeners();
    setupSelectionListeners();
    filterAndRender();
    updateCounts();
}

function setupListeners() {
    document.getElementById('searchInput').addEventListener('input', filterAndRender);
    document.getElementById('domainFilter').addEventListener('change', filterAndRender);
    document.getElementById('typeFilter').addEventListener('change', filterAndRender);
    document.getElementById('sizeFilter').addEventListener('change', filterAndRender);
    document.getElementById('sortSelect').addEventListener('change', filterAndRender);

    document.getElementById('downloadBtn').addEventListener('click', downloadAll);
    document.getElementById('zipBtn').addEventListener('click', downloadAsZip);
    document.getElementById('copyBtn').addEventListener('click', copyUrls);
    document.getElementById('csvBtn').addEventListener('click', exportCSV);
    document.getElementById('clearBtn').addEventListener('click', clearAll);
    document.getElementById('fetchSizesBtn').addEventListener('click', fetchAllSizes);
    document.getElementById('themeToggle').addEventListener('click', toggleTheme);

    // Context menu removal listeners
    document.addEventListener('click', (e) => {
        if (e.target.classList.contains('btn-remove')) {
            removeLink(e.target.dataset.url);
        }
    });

    // Listen for download updates from background
    chrome.runtime.onMessage.addListener((request) => {
        if (request.action === "download_status_update") {
            const url = downloadMap.get(request.downloadId);
            if (url) {
                const link = allLinks.find(l => l.url === url);
                if (link) {
                    link.status = request.status;
                    if (request.error) link.error = request.error;
                    updateItemStatus(url, request.status, request.error);
                }
            }
        }
    });

    chrome.storage.onChanged.addListener((changes, namespace) => {
        if (namespace === 'local') {
            if (changes.pdfLinks) {
                allLinks = changes.pdfLinks.newValue || [];
                filterAndRender();
            }
            if (changes.theme) {
                // This is handled by toggleTheme and init, but good to have for external changes
                if (changes.theme.newValue === 'dark') document.body.classList.add('dark');
                else document.body.classList.remove('dark');
                updateThemeIcon();
            }
        }
    });
}

function filterAndRender() {
    const query = document.getElementById('searchInput').value.toLowerCase();
    const domain = document.getElementById('domainFilter').value;
    const type = document.getElementById('typeFilter').value;
    const sizeLimit = document.getElementById('sizeFilter').value;

    filteredLinks = allLinks.filter(link => {
        const matchesQuery = (link.text && link.text.toLowerCase().includes(query)) || (link.url && link.url.toLowerCase().includes(query));
        const matchesDomain = !domain || link.domain === domain;
        const matchesType = !type || link.type === type;

        let matchesSize = true;
        if (sizeLimit === 'large') matchesSize = (link.width >= 1024 || link.height >= 1024);
        else if (sizeLimit === 'medium') matchesSize = (link.width >= 512 || link.height >= 512) && (link.width < 1024 && link.height < 1024);
        else if (sizeLimit === 'small') matchesSize = (link.width > 0 && link.width < 512 && link.height < 512);

        return matchesQuery && matchesDomain && matchesType && matchesSize;
    });

    // Sort
    const sortBy = document.getElementById('sortSelect').value;
    if (sortBy) {
        filteredLinks.sort((a, b) => {
            const nameA = (a.text || getFilename(a.url)).toLowerCase();
            const nameB = (b.text || getFilename(b.url)).toLowerCase();
            switch (sortBy) {
                case 'name-asc': return nameA.localeCompare(nameB);
                case 'name-desc': return nameB.localeCompare(nameA);
                case 'domain': return (a.domain || '').localeCompare(b.domain || '');
                case 'type': return (a.type || '').localeCompare(b.type || '');
                case 'size-desc': return (b.size || 0) - (a.size || 0);
                case 'size-asc': return (a.size || 0) - (b.size || 0);
                case 'newest': return (b.timestamp || 0) - (a.timestamp || 0);
                case 'oldest': return (a.timestamp || 0) - (b.timestamp || 0);
                default: return 0;
            }
        });
    }

    updateDropdowns();
    renderTable();
    updateCounts();
    updateSelectAllCheckbox();
}

function updateDropdowns() {
    const domainSelect = document.getElementById('domainFilter');
    const typeSelect = document.getElementById('typeFilter');

    const currentDomain = domainSelect.value;
    const currentType = typeSelect.value;

    const domains = [...new Set(allLinks.map(l => l.domain))].filter(Boolean).sort();
    const types = [...new Set(allLinks.map(l => l.type))].filter(Boolean).sort();

    domainSelect.innerHTML = '<option value="">All Domains</option>' +
        domains.map(d => `<option value="${d}" ${d === currentDomain ? 'selected' : ''}>${d}</option>`).join('');

    typeSelect.innerHTML = '<option value="">All Types</option>' +
        types.map(t => `<option value="${t}" ${t === currentType ? 'selected' : ''}>${t}</option>`).join('');
}

function renderTable() {
    const tbody = document.getElementById('resultsBody');
    const emptyState = document.getElementById('emptyState');

    if (filteredLinks.length === 0) {
        tbody.innerHTML = '';
        emptyState.style.display = 'block';
        return;
    }

    emptyState.style.display = 'none';
    tbody.innerHTML = filteredLinks.map((link, i) => {
        const isSelected = selectedUrls.has(link.url);
        const sizeDisp = link.size ? formatSize(link.size) : '--';
        const isImage = link.type && ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg'].includes(link.type.toLowerCase());

        return `
            <tr>
                <td class="cell-check">
                    <input type="checkbox" class="row-select" data-url="${escapeHtml(link.url)}" ${isSelected ? 'checked' : ''}>
                </td>
                <td class="cell-index">${i + 1}</td>
                <td class="cell-preview">
                    ${isImage ? `<img src="${escapeHtml(link.url)}" style="max-width: 40px; max-height: 40px; border-radius: 4px;" onerror="this.style.display='none'">` : '📄'}
                </td>
                <td class="cell-name" title="${escapeHtml(link.url)}">
                    ${escapeHtml(getOriginalFilename(link.url))}
                    ${(link.width && link.height) ? `<br><small style="color:var(--text-secondary)">${link.width}x${link.height}</small>` : ''}
                </td>
                <td class="cell-url" title="${escapeHtml(link.url)}">
                    <a href="${escapeHtml(link.url)}" target="_blank" rel="noopener">${escapeHtml(link.url)}</a>
                </td>
                <td class="cell-size">${sizeDisp}</td>
                <td class="cell-type"><span class="type-badge">${escapeHtml(link.type || 'file')}</span></td>
                <td class="cell-status" id="status-${safeId(link.url)}">
                    ${renderStatus(link.status, link.error)}
                </td>
                <td class="cell-actions">
                    <button class="action-btn preview-link" data-url="${escapeHtml(link.url)}" title="Preview">🔍</button>
                    <button class="action-btn open-link" data-url="${escapeHtml(link.url)}" title="Open in new tab">🔗</button>
                    <button class="action-btn download-single" data-url="${escapeHtml(link.url)}" title="Download">⬇</button>
                    <button class="action-btn remove" data-url="${escapeHtml(link.url)}" title="Remove">🗑</button>
                </td>
            </tr>
        `;
    }).join('');

    // Re-attach listeners because of innerHTML
    tbody.querySelectorAll('.row-select').forEach(cb => {
        cb.addEventListener('change', (e) => {
            const url = e.target.dataset.url;
            if (e.target.checked) selectedUrls.add(url);
            else selectedUrls.delete(url);
            updateCounts();
            updateSelectAllCheckbox();
        });
    });

    tbody.querySelectorAll('.preview-link').forEach(btn => {
        btn.addEventListener('click', () => previewFile(btn.dataset.url));
    });

    tbody.querySelectorAll('.open-link').forEach(btn => {
        btn.addEventListener('click', () => window.open(btn.dataset.url, '_blank'));
    });

    tbody.querySelectorAll('.download-single').forEach(btn => {
        btn.addEventListener('click', () => {
            const url = btn.dataset.url;
            chrome.downloads.download({ url }, (id) => {
                if (id) {
                    downloadMap.set(id, url);
                    const link = allLinks.find(l => l.url === url);
                    if (link) {
                        link.status = 'downloading';
                        updateItemStatus(url, 'downloading');
                    }
                    showStatus('Download started.');
                }
            });
        });
    });

    tbody.querySelectorAll('.remove').forEach(btn => {
        btn.addEventListener('click', () => removeLink(btn.dataset.url));
    });
}

function renderStatus(status, error) {
    if (!status) return '--';
    let cls = 'status-badge';
    if (status === 'in_progress' || status === 'downloading') cls += ' status-downloading';
    if (status === 'complete' || status === 'finished') cls += ' status-complete';
    if (status === 'interrupted' || error) cls += ' status-error';

    return `<span class="${cls}">${error || status.replace('_', ' ')}</span>`;
}

function updateItemStatus(url, status, error) {
    const id = `status-${safeId(url)}`;
    const el = document.getElementById(id);
    if (el) el.innerHTML = renderStatus(status, error);
}

function formatSize(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

async function fetchAllSizes() {
    const links = getTargetLinks();
    const btn = document.getElementById('fetchSizesBtn');
    btn.disabled = true;
    btn.textContent = '⏳ Fetching...';

    for (const link of links) {
        if (!link.size) {
            try {
                const response = await fetch(link.url, { method: 'HEAD' });
                const size = response.headers.get('content-length');
                if (size) {
                    link.size = parseInt(size);
                    // Update storage every batch? No, just keep in memory for now and save at end.
                }
            } catch (e) {
                console.warn("HEAD request failed for", link.url);
            }
        }
    }

    await chrome.storage.local.set({ pdfLinks: allLinks });
    renderTable();
    btn.disabled = false;
    btn.textContent = '⚖ Fetch Sizes';
}

async function downloadAsZip() {
    const links = getTargetLinks().filter(l => !l.url.startsWith('magnet:'));
    if (links.length === 0) return alert('No valid files to ZIP.');

    const btn = document.getElementById('zipBtn');
    const originalText = btn.textContent;
    btn.textContent = '🤐 Creating ZIP...';
    btn.disabled = true;

    try {
        const zip = new JSZip();
        let folder = zip.folder("file_fetcher_export");

        const usedNames = new Map(); // Track filenames to avoid duplicates
        const promises = links.map(async (link) => {
            try {
                const response = await fetch(link.url);
                const blob = await response.blob();

                // Use original filename from URL
                let filename = getOriginalFilename(link.url);

                // Handle duplicate filenames by appending counter
                if (usedNames.has(filename)) {
                    const count = usedNames.get(filename) + 1;
                    usedNames.set(filename, count);
                    const dotIdx = filename.lastIndexOf('.');
                    if (dotIdx > 0) {
                        filename = filename.substring(0, dotIdx) + `_${count}` + filename.substring(dotIdx);
                    } else {
                        filename = filename + `_${count}`;
                    }
                } else {
                    usedNames.set(filename, 0);
                }

                folder.file(filename, blob);
            } catch (e) {
                console.error("Failed to add to ZIP:", link.url, e);
            }
        });

        await Promise.all(promises);
        const content = await zip.generateAsync({ type: "blob" });
        const url = URL.createObjectURL(content);

        const a = document.createElement('a');
        a.href = url;
        a.download = `fetcher_export_${Date.now()}.zip`;
        a.click();
        URL.revokeObjectURL(url);
    } catch (e) {
        alert("ZIP Error: " + e.message);
    } finally {
        btn.textContent = originalText;
        btn.disabled = false;
    }
}

function setupSelectionListeners() {
    const selectAllCb = document.getElementById('selectAllCb');
    selectAllCb.addEventListener('change', (e) => {
        const checked = e.target.checked;
        filteredLinks.forEach(link => {
            if (checked) selectedUrls.add(link.url);
            else selectedUrls.delete(link.url);
        });
        renderTable();
        updateCounts();
    });
}

function updateSelectAllCheckbox() {
    const selectAllCb = document.getElementById('selectAllCb');
    if (!selectAllCb) return;
    const allVisibleSelected = filteredLinks.length > 0 && filteredLinks.every(link => selectedUrls.has(link.url));
    selectAllCb.checked = allVisibleSelected;
    selectAllCb.indeterminate = !allVisibleSelected && filteredLinks.some(link => selectedUrls.has(link.url));
}

function updateCounts() {
    const count = selectedUrls.size;
    const total = filteredLinks.length;

    document.getElementById('headerCount').textContent = `${count > 0 ? count + ' selected / ' : ''}${allLinks.length} total`;
    document.getElementById('statusCount').textContent = `${filteredLinks.length} visible`;

    const downloadBtn = document.getElementById('downloadBtn');
    const zipBtn = document.getElementById('zipBtn');
    const copyBtn = document.getElementById('copyBtn');
    const csvBtn = document.getElementById('csvBtn');

    const label = count > 0 ? `Selected (${count})` : 'All Visible';
    downloadBtn.textContent = `⬇ Download ${label}`;
    copyBtn.textContent = `📋 Copy ${label}`;
    csvBtn.textContent = `📊 Export CSV ${label}`;
}

// (Duplicate listeners removed — they are already registered in setupListeners)

function getTargetLinks() {
    if (selectedUrls.size > 0) {
        return allLinks.filter(link => selectedUrls.has(link.url));
    }
    return filteredLinks;
}

async function copyUrls() {
    const targets = getTargetLinks();
    const text = targets.map(l => l.url).join('\n');
    try {
        await navigator.clipboard.writeText(text);
        showStatus(`Copied ${targets.length} links!`);
    } catch (e) {
        showStatus('Failed to copy: ' + e.message);
    }
}

async function downloadAll() {
    const targets = getTargetLinks();
    if (targets.length === 0) return;
    if (!confirm(`Download ${targets.length} files?`)) return;

    let started = 0;
    for (const link of targets) {
        if (link.url.startsWith('magnet:')) {
            window.open(link.url);
            continue;
        }
        try {
            chrome.downloads.download({ url: link.url }, (id) => {
                if (id) {
                    downloadMap.set(id, link.url);
                    link.status = 'downloading';
                    updateItemStatus(link.url, 'downloading');
                }
            });
            started++;
            await new Promise(r => setTimeout(r, 200));
        } catch (e) {
            console.error('Download failed', link.url, e);
        }
    }
    showStatus(`Started ${started} downloads.`);
}

function exportCSV() {
    const links = getTargetLinks();
    try {
        const csvContent = "Name,URL,Domain,Type,Size\n"
            + links.map(e => {
                const text = e.text ? e.text.replace(/"/g, '""').replace(/\n/g, ' ') : "No Text";
                const domain = e.domain || "";
                const type = e.type || "";
                return `"${text}","${e.url}","${domain}","${type}","${e.size || ''}"`;
            }).join("\n");

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `file_links_${Date.now()}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        showStatus('CSV exported!');
    } catch (e) {
        showStatus('CSV error: ' + e.message);
    }
}

async function removeLink(url) {
    allLinks = allLinks.filter(l => l.url !== url);
    selectedUrls.delete(url);
    await chrome.storage.local.set({ pdfLinks: allLinks });
    filterAndRender();
}

async function clearAll() {
    if (confirm('Clear all saved links?')) {
        allLinks = [];
        selectedUrls.clear();
        await chrome.storage.local.set({ pdfLinks: [] });
        filterAndRender();
        showStatus('All links cleared.');
    }
}

function toggleTheme() {
    const isDark = document.body.classList.toggle('dark');
    chrome.storage.local.set({ theme: isDark ? 'dark' : 'light' });
    updateThemeIcon();
}

function updateThemeIcon() {
    const btn = document.getElementById('themeToggle');
    if (btn) btn.textContent = document.body.classList.contains('dark') ? '☀' : '🌙';
}

// Preview Modal
function previewFile(url) {
    const modal = document.getElementById('previewModal');
    const body = document.getElementById('previewBody');
    const title = document.getElementById('previewTitle');
    const openBtn = document.getElementById('previewOpenBtn');
    const closeBtn = document.getElementById('previewCloseBtn');
    const overlay = document.getElementById('previewOverlay');

    const filename = getOriginalFilename(url);
    title.textContent = filename;

    // Determine content type from extension
    const ext = filename.includes('.') ? filename.substring(filename.lastIndexOf('.')).toLowerCase() : '';
    const imageExts = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp', '.ico'];
    const videoExts = ['.mp4', '.webm', '.ogg', '.mov', '.avi'];
    const audioExts = ['.mp3', '.wav', '.ogg', '.flac', '.aac'];
    const iframeExts = ['.pdf', '.html', '.htm', '.txt', '.json', '.xml', '.csv'];

    body.innerHTML = '';

    if (imageExts.includes(ext)) {
        const img = document.createElement('img');
        img.src = url;
        img.alt = filename;
        img.onerror = () => { body.innerHTML = '<p style="color:var(--text-secondary)">Failed to load image.</p>'; };
        body.appendChild(img);
    } else if (videoExts.includes(ext)) {
        const video = document.createElement('video');
        video.src = url;
        video.controls = true;
        video.autoplay = false;
        video.style.maxWidth = '100%';
        video.style.maxHeight = '100%';
        body.appendChild(video);
    } else if (audioExts.includes(ext)) {
        const audio = document.createElement('audio');
        audio.src = url;
        audio.controls = true;
        audio.style.width = '100%';
        body.appendChild(audio);
    } else if (iframeExts.includes(ext) || ext === '') {
        const iframe = document.createElement('iframe');
        iframe.src = url;
        iframe.style.width = '100%';
        iframe.style.height = '100%';
        body.appendChild(iframe);
    } else {
        // Fallback: try iframe
        const iframe = document.createElement('iframe');
        iframe.src = url;
        iframe.style.width = '100%';
        iframe.style.height = '100%';
        body.appendChild(iframe);
    }

    modal.style.display = 'flex';

    // Open in new tab
    openBtn.onclick = () => window.open(url, '_blank');

    // Close handlers
    const closeModal = () => {
        modal.style.display = 'none';
        body.innerHTML = '';
    };
    closeBtn.onclick = closeModal;
    overlay.onclick = closeModal;

    // Escape key
    const escHandler = (e) => {
        if (e.key === 'Escape') {
            closeModal();
            document.removeEventListener('keydown', escHandler);
        }
    };
    document.addEventListener('keydown', escHandler);
}

function getFilename(url) {
    try {
        const path = new URL(url).pathname;
        return path.substring(path.lastIndexOf('/') + 1) || 'file';
    } catch { return 'file'; }
}

// Extract clean original filename from URL (strips query params, decodes URI)
function getOriginalFilename(url) {
    try {
        const urlObj = new URL(url);
        const pathname = urlObj.pathname;
        let name = decodeURIComponent(pathname.substring(pathname.lastIndexOf('/') + 1));
        // Remove problematic filesystem characters
        name = name.replace(/[<>:"\\|?*]/g, '_');
        // Truncate very long names
        if (name.length > 200) {
            const dotIdx = name.lastIndexOf('.');
            const ext = dotIdx > 0 ? name.substring(dotIdx) : '';
            name = name.substring(0, 200 - ext.length) + ext;
        }
        return name || 'file';
    } catch {
        return 'file';
    }
}

function showStatus(msg) {
    const el = document.getElementById('statusText');
    if (el) {
        el.textContent = msg;
        setTimeout(() => el.textContent = 'Ready', 3000);
    }
}

function escapeHtml(text) {
    if (!text) return "";
    return text.toString()
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

// Safe ID generator (replaces btoa which crashes on non-ASCII)
function safeId(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        const char = str.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash |= 0; // Convert to 32bit integer
    }
    return 'u' + Math.abs(hash).toString(36);
}
