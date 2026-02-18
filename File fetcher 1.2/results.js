// State
let allLinks = [];
let filteredLinks = [];
let selectedUrls = new Set();

// Load data and listen for changes
async function init() {
    const { pdfLinks, theme } = await chrome.storage.local.get(['pdfLinks', 'theme']);
    allLinks = pdfLinks || [];
    applyTheme(theme || 'light');
    filterAndRender();
    setupSelectionListeners();
}

chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === 'local') {
        if (changes.pdfLinks) {
            allLinks = changes.pdfLinks.newValue || [];
            filterAndRender();
        }
        if (changes.theme) {
            applyTheme(changes.theme.newValue);
        }
    }
});

function applyTheme(theme) {
    if (theme === 'dark') {
        document.body.classList.add('dark');
        const btn = document.getElementById('themeToggle');
        if (btn) btn.textContent = '☀';
    } else {
        document.body.classList.remove('dark');
        const btn = document.getElementById('themeToggle');
        if (btn) btn.textContent = '🌙';
    }
}

// Filter
document.getElementById('filterInput').addEventListener('input', () => {
    filterAndRender();
});

function filterAndRender() {
    const query = document.getElementById('filterInput').value.toLowerCase();

    if (!query) {
        filteredLinks = [...allLinks];
    } else {
        filteredLinks = allLinks.filter(link =>
            (link.text && link.text.toLowerCase().includes(query)) ||
            (link.url && link.url.toLowerCase().includes(query))
        );
    }

    renderTable();
    updateCounts();
    updateSelectAllCheckbox();
}

function getFileExtension(url) {
    try {
        const pathname = new URL(url).pathname.toLowerCase();
        const dotIndex = pathname.lastIndexOf('.');
        return dotIndex !== -1 ? pathname.substring(dotIndex) : '—';
    } catch {
        return '—';
    }
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

function renderTable() {
    const tbody = document.getElementById('resultsBody');
    const emptyState = document.getElementById('emptyState');

    tbody.innerHTML = '';

    if (filteredLinks.length === 0) {
        emptyState.style.display = 'block';
        return;
    }

    emptyState.style.display = 'none';

    filteredLinks.forEach((link, i) => {
        const tr = document.createElement('tr');
        const displayName = link.text || link.url.substring(link.url.lastIndexOf('/') + 1) || 'Untitled';
        const ext = getFileExtension(link.url);

        const isImage = /\.(jpg|jpeg|png|gif|webp|svg|bmp|ico)$/i.test(link.url.split('?')[0]) || link.url.startsWith('data:image');
        const previewHtml = isImage
            ? `<img src="${escapeHtml(link.url)}" style="width: 40px; height: 40px; object-fit: cover; border-radius: 4px; border: 1px solid #ccc;">`
            : `<div style="width: 40px; height: 40px; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.05); border-radius: 4px; color: #999; font-size: 16px;">📄</div>`;

        const isSelected = selectedUrls.has(link.url);

        tr.innerHTML = `
            <td class="cell-check"><input type="checkbox" class="row-select" data-url="${escapeHtml(link.url)}" ${isSelected ? 'checked' : ''}></td>
            <td class="cell-index">${i + 1}</td>
            <td class="cell-preview" style="padding: 6px;">${previewHtml}</td>
            <td class="cell-name" title="${escapeHtml(link.text || '')}">${escapeHtml(displayName)}</td>
            <td class="cell-url"><a href="${escapeHtml(link.url)}" target="_blank" title="${escapeHtml(link.url)}">${escapeHtml(link.url)}</a></td>
            <td class="cell-type"><span class="type-badge">${escapeHtml(ext)}</span></td>
            <td class="cell-actions">
                <button class="action-btn preview" title="Preview in pop-out window">👁</button>
                <button class="action-btn open" title="Open in new tab">↗</button>
                <button class="action-btn remove" title="Remove this link">✕</button>
            </td>
        `;

        // Checkbox listener
        tr.querySelector('.row-select').addEventListener('change', (e) => {
            if (e.target.checked) selectedUrls.add(link.url);
            else selectedUrls.delete(link.url);
            updateCounts();
            updateSelectAllCheckbox();
        });

        // Preview
        tr.querySelector('.preview').addEventListener('click', () => {
            const w = 900, h = 700;
            const left = Math.round((screen.width - w) / 2);
            const top = Math.round((screen.height - h) / 2);
            chrome.windows.create({
                url: link.url, type: 'popup',
                width: w, height: h, left, top
            });
        });

        // Open in new tab
        tr.querySelector('.open').addEventListener('click', () => {
            chrome.tabs.create({ url: link.url });
        });

        // Remove
        tr.querySelector('.remove').addEventListener('click', async () => {
            allLinks = allLinks.filter(l => l.url !== link.url);
            selectedUrls.delete(link.url);
            await chrome.storage.local.set({ pdfLinks: allLinks });
        });

        tbody.appendChild(tr);
    });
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
    const allVisibleSelected = filteredLinks.length > 0 && filteredLinks.every(link => selectedUrls.has(link.url));
    selectAllCb.checked = allVisibleSelected;
    selectAllCb.indeterminate = !allVisibleSelected && filteredLinks.some(link => selectedUrls.has(link.url));
}

function updateCounts() {
    document.getElementById('headerCount').textContent = `${filteredLinks.length} of ${allLinks.length} files`;
    document.getElementById('statusCount').textContent = `Total: ${allLinks.length}`;

    // Update toolbar buttons
    const count = selectedUrls.size;
    const downloadBtn = document.getElementById('downloadBtn');
    const copyBtn = document.getElementById('copyBtn');
    const csvBtn = document.getElementById('csvBtn');

    const label = count > 0 ? `Selected (${count})` : 'All Visible';
    downloadBtn.textContent = `⬇ Download ${label}`;
    copyBtn.textContent = `📋 Copy ${label}`;
    csvBtn.textContent = `📊 Export CSV ${label}`;
}

// Toolbar Actions
document.getElementById('themeToggle').addEventListener('click', async () => {
    const isDark = document.body.classList.contains('dark');
    const newTheme = isDark ? 'light' : 'dark';
    applyTheme(newTheme);
    await chrome.storage.local.set({ theme: newTheme });
});

function getTargetLinks() {
    if (selectedUrls.size > 0) {
        return allLinks.filter(link => selectedUrls.has(link.url));
    }
    return filteredLinks;
}

document.getElementById('copyBtn').addEventListener('click', async () => {
    const targets = getTargetLinks();
    const text = targets.map(l => l.url).join('\n');
    try {
        await navigator.clipboard.writeText(text);
        showStatus(`Copied ${targets.length} links!`);
    } catch (e) {
        showStatus('Failed to copy: ' + e.message);
    }
});

document.getElementById('downloadBtn').addEventListener('click', async () => {
    const targets = getTargetLinks();
    if (!confirm(`Download ${targets.length} files?`)) return;
    let started = 0;
    for (const link of targets) {
        try {
            chrome.downloads.download({ url: link.url });
            started++;
            await new Promise(r => setTimeout(r, 200));
        } catch (e) {
            console.error('Download failed', link.url, e);
        }
    }
    showStatus(`Started ${started} downloads.`);
});

document.getElementById('csvBtn').addEventListener('click', () => {
    const targets = getTargetLinks();
    try {
        const csvContent = "Link Text,URL,Type\n"
            + targets.map(e => {
                const text = e.text ? e.text.replace(/"/g, '""').replace(/\n/g, ' ') : "No Text";
                const ext = getFileExtension(e.url);
                return `"${text}","${e.url}","${ext}"`;
            }).join("\n");

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "file_links_collection.csv";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        showStatus('CSV exported!');
    } catch (e) {
        showStatus('CSV error: ' + e.message);
    }
});

document.getElementById('clearBtn').addEventListener('click', async () => {
    if (confirm('Clear all saved links?')) {
        await chrome.storage.local.set({ pdfLinks: [] });
        selectedUrls.clear();
        showStatus('All links cleared.');
    }
});

function showStatus(msg) {
    const el = document.getElementById('statusText');
    el.textContent = msg;
    setTimeout(() => el.textContent = 'Ready', 3000);
}

// Init
init();
