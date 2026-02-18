// Avoid duplicate listeners
if (!window.hasDescriberListener) {
    window.hasDescriberListener = true;

    let observer = null;
    let autoScrollInterval = null;
    let isScanning = false;
    let sentUrls = new Set(); // Track URLs already sent to avoid redundant messages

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

        const currentDomain = window.location.hostname;

        const add = (url, text, type, el = null) => {
            if (!url) return;
            try {
                if (url.startsWith('blob:') || url.startsWith('javascript:') || url.startsWith('mailto:')) return;

                let metadata = {
                    url,
                    text: text || "File",
                    type: type,
                    domain: currentDomain,
                    timestamp: Date.now()
                };

                // Handle Data URIs
                if (url.startsWith('data:')) {
                    const ext = getExtensionFromDataURI(url);
                    if (ext && allowedExtensions.includes(ext)) {
                        metadata.text = text || "Data File";
                        metadata.type = ext;
                        found.set(url, metadata);
                    }
                    return;
                }

                // Handle Magnet Links
                if (url.startsWith('magnet:')) {
                    if (allowedExtensions.includes('magnet:')) {
                        metadata.text = text || "Magnet Link";
                        metadata.type = 'magnet';
                        found.set(url, metadata);
                    }
                    return;
                }

                const urlObj = new URL(url, document.baseURI);
                const fullUrl = urlObj.href;
                const pathname = urlObj.pathname.toLowerCase();

                // Keep the domain from URL if it's different (e.g. cross-origin images)
                const linkDomain = urlObj.hostname;
                metadata.url = fullUrl;
                metadata.domain = linkDomain || currentDomain;

                // Check extension
                const matchedExt = allowedExtensions.find(ext => ext !== 'magnet:' && pathname.endsWith(ext));
                if (matchedExt) {
                    metadata.text = text || getFilename(fullUrl);
                    metadata.type = matchedExt;

                    // Image dimensions
                    if (el && el.tagName === 'IMG') {
                        metadata.width = el.naturalWidth;
                        metadata.height = el.naturalHeight;
                    }

                    found.set(fullUrl, metadata);
                    return;
                }
            } catch (e) {
                // Invalid URL
            }
        };

        // 1. Select standard elements
        const elements = document.querySelectorAll('a, img, video, audio, source, object, embed');
        elements.forEach(el => {
            if (el.href) add(el.href, el.innerText || el.title || "", "link", el);
            if (el.src) add(el.src, el.alt || el.title || "", "media", el);
            if (el.currentSrc) add(el.currentSrc, el.alt || "", "media", el);
            if (el.srcset) {
                const sources = el.srcset.split(',').map(s => s.trim().split(' ')[0]);
                sources.forEach(s => add(s, "Responsive Image", "image", el));
            }
            // Video/Audio sources
            if (el.tagName === 'VIDEO' || el.tagName === 'AUDIO') {
                const sources = el.querySelectorAll('source');
                sources.forEach(s => add(s.src, "Media Source", "media", s));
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
                    add(match[1], "Background Image", "bg", el);
                }
            }
        });

        return Array.from(found.values());
    }

    function stopScanning() {
        isScanning = false;
        sentUrls.clear();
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
        let stallCount = 0;
        const maxScrolls = 100;
        const maxStalls = 5; // Stop after 5 consecutive no-change scrolls

        autoScrollInterval = setInterval(() => {
            window.scrollTo(0, document.body.scrollHeight);
            scrollCount++;

            // Re-scan and send only NEW links
            const allFound = scanPage(allowedExtensions);
            const newLinks = allFound.filter(l => !sentUrls.has(l.url));
            if (newLinks.length > 0) {
                newLinks.forEach(l => sentUrls.add(l.url));
                chrome.runtime.sendMessage({
                    action: "links_found",
                    links: newLinks
                });
            }

            if (document.body.scrollHeight === lastHeight) {
                stallCount++;
                if (stallCount >= maxStalls) {
                    stopScanning();
                    chrome.runtime.sendMessage({ action: "scan_complete", reason: "stalled" });
                    return;
                }
            } else {
                stallCount = 0;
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
