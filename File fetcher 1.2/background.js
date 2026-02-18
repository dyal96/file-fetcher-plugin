chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.url && !tab.url.startsWith('chrome://')) {
        const { autoFetch, enabledTypes, customExtensions, autoScroll } = await chrome.storage.local.get(['autoFetch', 'enabledTypes', 'customExtensions', 'autoScroll']);

        if (autoFetch) {
            try {
                // Build extensions list from saved options
                let extensions = [];

                // Map checkbox IDs to their values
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

                if (enabledTypes && enabledTypes.length > 0) {
                    for (const typeId of enabledTypes) {
                        if (typeMap[typeId]) {
                            extensions.push(...typeMap[typeId]);
                        }
                    }
                } else {
                    // Default to PDF if no types saved yet
                    extensions = ['.pdf'];
                }

                // Add custom extensions
                if (customExtensions) {
                    const customExts = customExtensions.split(',').map(e => e.trim()).filter(e => e);
                    for (let ext of customExts) {
                        if (ext !== 'magnet:' && !ext.startsWith('.')) ext = '.' + ext;
                        extensions.push(ext.toLowerCase());
                    }
                }

                // Deduplicate
                extensions = [...new Set(extensions)];

                if (extensions.length === 0) return;

                await chrome.scripting.executeScript({
                    target: { tabId: tabId },
                    files: ['content.js']
                });

                const response = await chrome.tabs.sendMessage(tabId, {
                    action: "fetch_pdfs",
                    extensions: extensions,
                    autoScroll: !!autoScroll
                });

                if (response && response.links && response.links.length > 0) {
                    await addLinksToStorage(response.links);

                    chrome.action.setBadgeText({ text: displayCount(response.links.length), tabId: tabId });
                    chrome.action.setBadgeBackgroundColor({ color: '#28a745', tabId: tabId });
                }
            } catch (err) {
                console.log("Auto-fetch failed or not applicable for this tab:", err);
            }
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
        await chrome.storage.local.set({ pdfLinks: [...currentLinks] }); // ensure new array ref
    }
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "links_found" && request.links) {
        addLinksToStorage(request.links).then(() => {
            // Optional: Update badge to show total count
            chrome.storage.local.get(['pdfLinks']).then(({ pdfLinks }) => {
                if (pdfLinks && sender.tab) {
                    chrome.action.setBadgeText({ text: displayCount(pdfLinks.length), tabId: sender.tab.id });
                    chrome.action.setBadgeBackgroundColor({ color: '#28a745', tabId: sender.tab.id });
                }
            });
        });
    }
    // We don't need to return true as we don't send an async response
});
