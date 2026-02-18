// State
let allLinks = [];

document.addEventListener('DOMContentLoaded', async () => {
    const { autoFetch, enabledTypes, customExtensions, autoScroll, theme } = await chrome.storage.local.get(['autoFetch', 'enabledTypes', 'customExtensions', 'autoScroll', 'theme']);

    // Theme
    applyTheme(theme || 'light');

    document.getElementById('autoFetchToggle').checked = !!autoFetch;
    document.getElementById('autoScrollCb').checked = !!autoScroll;

    // Restore checkboxes
    if (enabledTypes) {
        document.querySelectorAll('.checkbox-group input').forEach(cb => {
            cb.checked = enabledTypes.includes(cb.id);
        });
    }

    // Restore custom extensions
    if (customExtensions) {
        document.getElementById('custom-exts').value = customExtensions;
    }

    // Load initial links
    const saved = await chrome.storage.local.get(['pdfLinks']);
    allLinks = saved.pdfLinks || [];
    updateCount();

    // Listeners
    setupListeners();
});

function setupListeners() {
    // Save Options
    document.querySelectorAll('.checkbox-group input').forEach(cb => {
        cb.addEventListener('change', saveOptions);
    });
    document.getElementById('custom-exts').addEventListener('input', saveOptions);
    document.getElementById('autoFetchToggle').addEventListener('change', async (e) => {
        await chrome.storage.local.set({ autoFetch: e.target.checked });
    });
    document.getElementById('autoScrollCb').addEventListener('change', async (e) => {
        await chrome.storage.local.set({ autoScroll: e.target.checked });
    });

    // Theme Toggle
    document.getElementById('themeToggle').addEventListener('click', async () => {
        const isDark = document.body.classList.contains('dark');
        const newTheme = isDark ? 'light' : 'dark';
        applyTheme(newTheme);
        await chrome.storage.local.set({ theme: newTheme });
    });

    // Buttons
    document.getElementById('fetchBtn').addEventListener('click', fetchLinks);
    document.getElementById('showResultsBtn').addEventListener('click', openResultsWindow);
    document.getElementById('downloadBtn').addEventListener('click', downloadFiles);
    document.getElementById('copyBtn').addEventListener('click', copyLinksToClipboard);
    document.getElementById('csvBtn').addEventListener('click', exportCSV);
    document.getElementById('resetBtn').addEventListener('click', resetAll);
}

async function saveOptions() {
    const enabledTypes = Array.from(document.querySelectorAll('.checkbox-group input:checked')).map(cb => cb.id);
    const customExtensions = document.getElementById('custom-exts').value;
    await chrome.storage.local.set({ enabledTypes, customExtensions });
}

chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === 'local' && changes.pdfLinks) {
        allLinks = changes.pdfLinks.newValue || [];
        updateCount();
    }
});

function updateCount() {
    const countEl = document.getElementById('result-count');
    const downloadBtn = document.getElementById('downloadBtn');
    const copyBtn = document.getElementById('copyBtn');
    const csvBtn = document.getElementById('csvBtn');

    countEl.textContent = `Total: ${allLinks.length}`;

    const hasLinks = allLinks.length > 0;
    downloadBtn.disabled = !hasLinks;
    copyBtn.disabled = !hasLinks;
    csvBtn.disabled = !hasLinks;
}

// Open results in a pop-out window
function openResultsWindow() {
    const w = 950;
    const h = 650;
    const left = Math.round((screen.width - w) / 2);
    const top = Math.round((screen.height - h) / 2);
    chrome.windows.create({
        url: chrome.runtime.getURL('results.html'),
        type: 'popup',
        width: w,
        height: h,
        left: left,
        top: top
    });
}

async function fetchLinks() {
    const statusDiv = document.getElementById('status');
    statusDiv.textContent = 'Initializing...';

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) {
        statusDiv.textContent = 'No active tab.';
        return;
    }

    // Checkboxes
    const selectedCheckboxes = Array.from(document.querySelectorAll('.checkbox-group input:checked'));
    let extensions = selectedCheckboxes.map(cb => cb.value).join(',').split(',').filter(x => x);

    // Custom
    const customInput = document.getElementById('custom-exts').value;
    if (customInput) {
        const customExts = customInput.split(',').map(e => e.trim()).filter(e => e);
        extensions = [...extensions, ...customExts];
    }

    // Add dot if missing, but skip magnet:
    extensions = extensions.map(ext => {
        if (ext === 'magnet:') return ext;
        return ext.startsWith('.') ? ext : `.${ext}`;
    });
    // Unique and lowercase
    extensions = [...new Set(extensions.map(ext => ext.toLowerCase()))];

    if (extensions.length === 0) {
        statusDiv.textContent = 'Select at least one file type.';
        return;
    }

    const autoScroll = document.getElementById('autoScrollCb').checked;
    statusDiv.textContent = autoScroll ? 'Scrolling & Scanning...' : 'Scanning...';

    try {
        await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ['content.js']
        });

        const response = await chrome.tabs.sendMessage(tab.id, {
            action: "fetch_pdfs",
            extensions: extensions,
            autoScroll: autoScroll
        });

        if (response && response.links) {
            await addLinksToStorage(response.links);
            statusDiv.textContent = 'Scan complete.';
        } else {
            statusDiv.textContent = 'No links found.';
        }
    } catch (error) {
        statusDiv.textContent = 'Error: ' + error.message;
        console.error(error);
    }
}

async function addLinksToStorage(newLinks) {
    const existingUrls = new Set(allLinks.map(l => l.url));
    let addedCount = 0;

    for (const link of newLinks) {
        if (!existingUrls.has(link.url)) {
            allLinks.push(link);
            existingUrls.add(link.url);
            addedCount++;
        }
    }

    await chrome.storage.local.set({ pdfLinks: allLinks });

    const statusDiv = document.getElementById('status');
    if (addedCount > 0) {
        statusDiv.textContent = `Added ${addedCount} newly found files.`;
    } else {
        statusDiv.textContent = `No new files found.`;
    }
}

async function downloadFiles() {
    const statusDiv = document.getElementById('status');
    if (!confirm(`Download ${allLinks.length} files? This may open multiple save dialogs.`)) return;

    statusDiv.textContent = 'Starting downloads...';
    let started = 0;

    for (const link of allLinks) {
        try {
            chrome.downloads.download({ url: link.url });
            started++;
            await new Promise(r => setTimeout(r, 200));
        } catch (e) {
            console.error('Download failed', link.url, e);
        }
    }
    statusDiv.textContent = `Started ${started} downloads.`;
}

async function copyLinksToClipboard() {
    const textToCopy = allLinks.map(l => l.url).join('\n');
    try {
        await navigator.clipboard.writeText(textToCopy);
        const statusDiv = document.getElementById('status');
        const originalText = statusDiv.textContent;
        statusDiv.textContent = 'Copied to clipboard!';
        setTimeout(() => statusDiv.textContent = originalText, 2000);
    } catch (err) {
        console.error('Failed to copy', err);
    }
}

function exportCSV() {
    downloadCSV(allLinks);
}

async function resetAll() {
    if (confirm('Clear all saved links?')) {
        await chrome.storage.local.set({ pdfLinks: [] });
        document.getElementById('status').textContent = 'Cleared.';
    }
}

// Helpers
function downloadCSV(links) {
    const statusDiv = document.getElementById('status');
    try {
        const csvContent = "Link Text,URL,Type\n"
            + links.map(e => {
                const text = e.text ? e.text.replace(/"/g, '""').replace(/\n/g, ' ') : "No Text";
                const urlLower = e.url.toLowerCase();
                const type = urlLower.substring(urlLower.lastIndexOf('.'));
                return `"${text}","${e.url}","${type}"`;
            }).join("\n");

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);

        const link = document.createElement("a");
        link.setAttribute("href", url);
        link.setAttribute("download", "file_links_collection.csv");
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    } catch (err) {
        statusDiv.textContent = 'Error creating CSV: ' + err.message;
    }
}

function applyTheme(theme) {
    const btn = document.getElementById('themeToggle');
    if (theme === 'dark') {
        document.body.classList.add('dark');
        if (btn) btn.textContent = '☀';
    } else {
        document.body.classList.remove('dark');
        if (btn) btn.textContent = '🌙';
    }
}
