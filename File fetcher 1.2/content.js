// Avoid duplicate listeners
if (!window.hasDescriberListener) {
    window.hasDescriberListener = true;

    let observer = null;
    let autoScrollInterval = null;
    let isScanning = false;

    // Helper to get extension from Data URI
    function getExtensionFromDataURI(uri) {
        const mimeMatch = uri.match(/^data:([^;]+);/);
        if (!mimeMatch) return null;
        const mime = mimeMatch[1];
        const map = {
            'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif',
            'image/webp': '.webp', 'image/svg+xml': '.svg', 'application/pdf': '.pdf',
            'text/csv': '.csv', 'application/json': '.json', 'text/plain': '.txt',
            'application/zip': '.zip', 'audio/mpeg': '.mp3', 'video/mp4': '.mp4',
            'video/webm': '.webm', 'audio/ogg': '.ogg'
        };
        return map[mime] || null;
    }

    // Helper to extract filename
    function getFilename(url) {
        try {
            const pathname = new URL(url).pathname;
            const name = pathname.substring(pathname.lastIndexOf('/') + 1);
            return name.length < 50 ? name : name.substring(0, 47) + "...";
        } catch {
            return "File";
        }
    }

    function scanPage(allowedExtensions) {
        if (!isScanning) return [];

        const found = new Map();

        const add = (url, text, type) => {
            if (!url) return;
            try {
                if (url.startsWith('blob:') || url.startsWith('javascript:') || url.startsWith('mailto:')) return;

                // Handle Data URIs
                if (url.startsWith('data:')) {
                    const ext = getExtensionFromDataURI(url);
                    if (ext && allowedExtensions.includes(ext)) {
                        found.set(url, { url, text: text || "Data File", type: ext });
                    }
                    return;
                }

                // Handle Magnet Links
                if (url.startsWith('magnet:')) {
                    if (allowedExtensions.includes('magnet:')) {
                        found.set(url, { url, text: text || "Magnet Link", type: 'magnet' });
                    }
                    return;
                }

                const urlObj = new URL(url, document.baseURI);
                // Remove tracking params for better deduping? 
                // Let's keep query params for now as sometimes they are essential for download tokens.
                const fullUrl = urlObj.href;
                const pathname = urlObj.pathname.toLowerCase();

                // Check extension
                const matchedExt = allowedExtensions.find(ext => ext !== 'magnet:' && pathname.endsWith(ext));
                if (matchedExt) {
                    found.set(fullUrl, { url: fullUrl, text: text || getFilename(fullUrl), type: matchedExt });
                    return;
                }
            } catch (e) {
                // Invalid URL
            }
        };

        // 1. Select standard elements
        const elements = document.querySelectorAll('a, img, video, audio, source, object, embed');
        elements.forEach(el => {
            if (el.href) add(el.href, el.innerText || el.title || "", "link");
            if (el.src) add(el.src, el.alt || el.title || "", "media");
            if (el.currentSrc) add(el.currentSrc, el.alt || "", "media");
            if (el.srcset) {
                const sources = el.srcset.split(',').map(s => s.trim().split(' ')[0]);
                sources.forEach(s => add(s, "Responsive Image", "image"));
            }
            // Video/Audio sources
            if (el.tagName === 'VIDEO' || el.tagName === 'AUDIO') {
                const sources = el.querySelectorAll('source');
                sources.forEach(s => add(s.src, "Media Source", "media"));
            }
        });

        // 2. CSS Backgrounds (Iterate visible elements)
        // Using '*' can be heavy, let's target divs and spans which usually have bg images
        const bgElements = document.querySelectorAll('div, span, section, header, footer');
        bgElements.forEach(el => {
            const style = window.getComputedStyle(el);
            const bg = style.backgroundImage;
            if (bg && bg !== 'none' && bg.startsWith('url(')) {
                const match = bg.match(/url\(['"]?(.*?)['"]?\)/);
                if (match && match[1]) {
                    add(match[1], "Background Image", ".jpg"); // Default to image/jpg extension logic? 
                    // Actually we need to check if the URL ends with an allowed extension.
                    // If the URL has no extension, we might miss it unless we fetch HEAD.
                    // For now, only add if it matches extension.
                }
            }
        });

        return Array.from(found.values());
    }

    function stopScanning() {
        isScanning = false;
        if (observer) {
            observer.disconnect();
            observer = null;
        }
        if (autoScrollInterval) {
            clearInterval(autoScrollInterval);
            autoScrollInterval = null;
        }
    }

    function startAutoScroll(allowedExtensions) {
        let lastHeight = document.body.scrollHeight;
        let scrollCount = 0;
        const maxScrolls = 100; // Increased limit

        autoScrollInterval = setInterval(() => {
            window.scrollTo(0, document.body.scrollHeight);
            scrollCount++;

            // Re-scan and send updates
            const newLinks = scanPage(allowedExtensions);
            if (newLinks.length > 0) {
                chrome.runtime.sendMessage({
                    action: "links_found",
                    links: newLinks
                });
            }

            if (document.body.scrollHeight === lastHeight) {
                // If stuck, maybe wait or stop?
                // Let's rely on scrollCount or user stopping.
            } else {
                lastHeight = document.body.scrollHeight;
            }

            if (scrollCount >= maxScrolls) {
                stopScanning();
                chrome.runtime.sendMessage({ action: "scan_complete", reason: "max_scrolls" });
            }
        }, 800);
    }

    function startMutationObserver(allowedExtensions) {
        observer = new MutationObserver((mutations) => {
            // Check if significant nodes were added
            let shouldScan = false;
            for (const mutation of mutations) {
                if (mutation.addedNodes.length > 0) {
                    shouldScan = true;
                    break;
                }
            }

            if (shouldScan) {
                const newLinks = scanPage(allowedExtensions);
                if (newLinks.length > 0) {
                    chrome.runtime.sendMessage({
                        action: "links_found",
                        links: newLinks
                    });
                }
            }
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true
        });
    }

    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.action === "fetch_pdfs") {
            stopScanning();
            isScanning = true;
            const allowedExtensions = request.extensions || ['.pdf'];
            const initialLinks = scanPage(allowedExtensions);

            if (request.autoScroll) {
                startAutoScroll(allowedExtensions);
                startMutationObserver(allowedExtensions);
                sendResponse({ started: true });
            } else {
                // For manual fetch, some frames might not have links found YET if they rely on observer?
                // No, manual fetch calls scanPage immediately.
                if (initialLinks.length > 0) {
                    chrome.runtime.sendMessage({
                        action: "links_found",
                        links: initialLinks
                    });
                }
                stopScanning();
                sendResponse({ started: false });
            }
        }

        if (request.action === "stop_scanning") {
            stopScanning();
            sendResponse({ status: "stopped" });
        }

        return true;
    });
}
