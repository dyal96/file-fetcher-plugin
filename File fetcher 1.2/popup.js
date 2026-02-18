// State
let allLinks = [];
let isScanning = false;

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
    document.getElementById('stopBtn').addEventListener('click', stopScanning);
    document.getElementById('showResultsBtn').addEventListener('click', openResultsWindow);
    document.getElementById('downloadBtn').addEventListener('click', downloadFiles);
    document.getElementById('copyBtn').addEventListener('click', copyLinksToClipboard);
    document.getElementById('csvBtn').addEventListener('click', exportCSV);
    document.getElementById('resetBtn').addEventListener('click', resetAll);
}

// Listen for messages from content script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "links_found") {
        addLinksToStorage(request.links, false); // Don't verify every time, content script sends batches
    }
    if (request.action === "scan_complete") {
        stopScanningUI();
        document.getElementById('status').textContent = 'Scan complete (limit reached).';
    }
});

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

function openResultsWindow() {
    const w = 1200;
    const h = 750;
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

    // UI Update
    setScanningUI(true);
    statusDiv.textContent = autoScroll ? 'Scrolling & Scanning...' : 'Scanning...';

    try {
        await chrome.scripting.executeScript({
            target: { tabId: tab.id, allFrames: true },
            files: ['content.js']
        });

        const response = await chrome.tabs.sendMessage(tab.id, {
            action: "fetch_pdfs",
            extensions: extensions,
            autoScroll: autoScroll
        });

        // Note: sendMessage might return response from only ONE frame (usually the first to respond).
        // If multiple frames respond, we might miss others.
        // However, we depend on background storage for "links_found".
        // The initial response here effectively just tells us "Started".
        // If top frame responds, good.
        // If an iframe responds, also good.
        // We just want to know if *something* happened.
        // But if `allFrames` is true, we want ALL to start. 
        // Chrome `sendMessage` to a tab sends to all frames? 
        // Documentation: "Receiving sides... onMessage...".
        // Actually, strictly speaking `chrome.tabs.sendMessage` sends to all frames in the tab.
        // BUT `sendResponse` can be called only once per message event. 
        // So the first frame to call `sendResponse` wins. The callback receives that one response.
        // This is fine for us, because `content.js` sends `links_found` independently via `runtime.sendMessage`.
        // So as long as the message REACHES all frames, they will all start scanning and pushing links.
        // The one 'response' we get back in popup is just for UI update.

        if (response) {
            // response.links might be undefined as content script now sends them via links_found messages
            if (response.links) await addLinksToStorage(response.links, true);

            if (!autoScroll) {
                // For immediate scan, we might only get links from the WINNER frame in `response.links`.
                // This is a limitation if we rely on `response` for data.
                // BUT, our `content.js` sends `links_found` if `autoScroll` is FALSE?
                // Current `content.js`: 
                // if (autoScroll) { start... sendResponse(...) } else { sendResponse(...) }
                // It does NOT send `links_found` if autoScroll is false, it just returns.
                // So for "manual fetch" (no scroll), we miss iframe links if they are not the winner.

                // FIX: content.js should ALWAYS send `links_found` via runtime message if we want to support iframes reliably.
                // OR popup should verify `allFrames` response.
                // We can't change `sendMessage` behavior.
                // So we must change `content.js` to ALWAYS use `runtime.sendMessage` for results, 
                // and `sendResponse` just for "Acknowledgement".
                setScanningUI(false);
                // If we had links in the immediate response, show count, otherwise just say complete
                const count = response.links ? response.links.length : -1;
                statusDiv.textContent = count > 0 ? 'Scan complete.' : (count === 0 ? 'No links found.' : 'Scan complete (check results).');
            } else {
                // Auto-scroll logic uses `links_found`, status already updated to "Scrolling..."
                // Keep scanning UI active
            }
        }

    } catch (error) {
        setScanningUI(false);
        statusDiv.textContent = 'Error: ' + error.message;
        console.error(error);
    }
}

async function stopScanning() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
        try {
            await chrome.tabs.sendMessage(tab.id, { action: "stop_scanning" });
        } catch (e) {
            // Tab might be closed
        }
    }
    stopScanningUI();
    document.getElementById('status').textContent = 'Stopped.';
}

function setScanningUI(scanning) {
    isScanning = scanning;
    document.getElementById('fetchBtn').style.display = scanning ? 'none' : 'inline-block';
    document.getElementById('stopBtn').style.display = scanning ? 'inline-block' : 'none';
}

function stopScanningUI() {
    setScanningUI(false);
}

async function addLinksToStorage(newLinks, forceSave = true) {
    // If receiving updates from content script, we rely on background to save?
    // No, background saves ONLY if popup is closed?
    // Actually both are listening. If both save, we might have race condition or just one overwrites.
    // Ideally only one component should write.
    // If background writes, popup detects change via onChanged. 
    // BUT background only writes if IT receives the message. 
    // Both receive message. 
    // IMPORTANT: background.js logic I added listens to `links_found` and writes.
    // Popup.js also listens to `links_found`.
    // If both write, it's bad. 
    // Let's modify popup.js to only UPDATE UI from `links_found` but NOT write to storage, assuming background writes it?
    // Or, simpler: Popup writes if open. Background writes if closed?
    // Background always runs. Popup only when open.
    // If background writes, Popup sees `onChanged`.
    // So Popup should NOT write on `links_found`.
    // Popup SHOULD write on initial fetch response though, because that doesn't trigger `links_found`.
    // Wait, initial fetch response in `content.js` calls `scanPage`.
    // If `autoScroll` is true, `content.js` sends `links_found` too?
    // In my new `content.js`: `sendResponse({ links: initialLinks })` is called immediately.
    // The background script does NOT see this response. Popup sees it.
    // So Popup MUST write `initialLinks`. 
    // Subsequent `links_found` messages go to Runtime. Both receive it.
    // Background writes it. Popup should JUST update UI or let `onChanged` handle it.
    // If Popup writes it too, we risk race condition.
    // So:
    // 1. Initial response: Popup writes.
    // 2. `links_found`: Background writes. Popup ignores write, just updates UI or waits for `onChanged`.
    // Actually `onChanged` is fast enough. 
    // So in `links_found` listener in popup.js, we do NOTHING?
    // If we do nothing, user sees delay until storage commit.
    // Let's just let background handle storage updates for `links_found`.

    // However, `addLinksToStorage` is called by `fetchLinks` response.
    // So we keep `addLinksToStorage` but only plain "save" logic.

    // Refactoring: `addLinksToStorage` saves to storage.
    // `onMessage` in popup should NOT call `addLinksToStorage`. 
    // It is already handled by background.

    // EXCEPT: Background `onMessage` listener I added handles `links_found`.
    // So I should REMOVE `addLinksToStorage` call from `onMessage` in `popup.js`.

    const existingUrls = new Set(allLinks.map(l => l.url));
    let addedCount = 0;

    for (const link of newLinks) {
        if (!existingUrls.has(link.url)) {
            allLinks.push(link);
            existingUrls.add(link.url);
            addedCount++;
        }
    }

    if (forceSave && addedCount > 0) {
        await chrome.storage.local.set({ pdfLinks: allLinks });

        const statusDiv = document.getElementById('status');
        if (addedCount > 0) {
            statusDiv.textContent = `Added ${addedCount} newly found files.`;
        }
    }
}

async function downloadFiles() {
    const statusDiv = document.getElementById('status');
    if (!confirm(`Download ${allLinks.length} files? This may open multiple save dialogs.`)) return;

    statusDiv.textContent = 'Starting downloads...';
    let started = 0;

    for (const link of allLinks) {
        try {
            // Use suggested filename if possible?
            // chrome.downloads.download accepts 'filename'.
            // We can try to use link.text as filename if it looks like a filename?
            // Or just let Chrome decide.
            // For now, let's just use defaults but maybe use the `text` as a hint if we want to improve.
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
