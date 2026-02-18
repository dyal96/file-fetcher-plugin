// Context Menu
chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.create({
        id: "fetch-files-here",
        title: "Fetch files from this page",
        contexts: ["page", "link", "image"]
    });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === "fetch-files-here") {
        triggerFetch(tab.id);
    }
});

// Download Tracking
chrome.downloads.onChanged.addListener((delta) => {
    // Broadcast status to all open components (results page)
    chrome.runtime.sendMessage({
        action: "download_status_update",
        downloadId: delta.id,
        status: delta.state ? delta.state.current : null,
        error: delta.error ? delta.error.current : null
    }).catch(() => { }); // Ignore errors if no one is listening
});

async function triggerFetch(tabId) {
    try {
        const { enabledTypes, customExtensions, autoScroll } = await chrome.storage.local.get(['enabledTypes', 'customExtensions', 'autoScroll']);

        let extensions = getExtensionsList(enabledTypes, customExtensions);
        if (extensions.length === 0) return;

        await chrome.scripting.executeScript({
            target: { tabId: tabId, allFrames: true },
            files: ['content.js']
        });

        await chrome.tabs.sendMessage(tabId, {
            action: "fetch_pdfs",
            extensions: extensions,
            autoScroll: !!autoScroll
        });
    } catch (err) {
        console.error("Fetch trigger failed:", err);
    }
}

function getExtensionsList(enabledTypes, customExtensions) {
    const typeMap = {
        'type-pdf': ['.pdf'],
        'type-doc': ['.doc', '.docx', '.txt'],
        'type-xls': ['.xls', '.xlsx', '.csv'],
        'type-ppt': ['.ppt', '.pptx'],
        'type-img': ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg'],
        'type-zip': ['.zip', '.rar', '.7z', '.tar', '.gz'],
        'type-torrent': ['.torrent'],
        'type-magnet': ['magnet:']
    };

    let extensions = [];
    if (enabledTypes && enabledTypes.length > 0) {
        for (const typeId of enabledTypes) {
            if (typeMap[typeId]) extensions.push(...typeMap[typeId]);
        }
    } else {
        extensions = ['.pdf']; // Default
    }

    if (customExtensions) {
        const customExts = customExtensions.split(',').map(e => e.trim()).filter(e => e);
        for (let ext of customExts) {
            if (ext !== 'magnet:' && !ext.startsWith('.')) ext = '.' + ext;
            extensions.push(ext.toLowerCase());
        }
    }
    return [...new Set(extensions)];
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.url && !tab.url.startsWith('chrome://')) {
        const { autoFetch } = await chrome.storage.local.get(['autoFetch']);
        if (autoFetch) {
            triggerFetch(tabId);
        }
    }
});

function displayCount(n) {
    if (n > 99) return "99+";
    return n.toString();
}

async function addLinksToStorage(newLinks) {
    const { pdfLinks } = await chrome.storage.local.get(['pdfLinks']);
    const currentLinks = pdfLinks || [];
    const existingUrls = new Set(currentLinks.map(l => l.url));
    let addedCount = 0;

    for (const link of newLinks) {
        if (!existingUrls.has(link.url)) {
            currentLinks.push(link);
            existingUrls.add(link.url);
            addedCount++;
        }
    }

    if (addedCount > 0) {
        await chrome.storage.local.set({ pdfLinks: [...currentLinks] });
    }
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "links_found" && request.links) {
        addLinksToStorage(request.links).then(() => {
            chrome.storage.local.get(['pdfLinks']).then(({ pdfLinks }) => {
                if (pdfLinks && sender.tab) {
                    chrome.action.setBadgeText({ text: displayCount(pdfLinks.length), tabId: sender.tab.id });
                    chrome.action.setBadgeBackgroundColor({ color: '#28a745', tabId: sender.tab.id });
                }
                sendResponse({ ok: true });
            });
        });
        return true; // Keep message channel open for async sendResponse
    }
});

// Clear badge when links are reset
chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === 'local' && changes.pdfLinks) {
        const newLinks = changes.pdfLinks.newValue || [];
        if (newLinks.length === 0) {
            // Clear badge on all tabs
            chrome.tabs.query({}, (tabs) => {
                tabs.forEach(tab => {
                    chrome.action.setBadgeText({ text: '', tabId: tab.id }).catch(() => { });
                });
            });
        }
    }
});
