// Check if listener is already added
if (!window.hasPdfFetcherListener) {
    window.hasPdfFetcherListener = true;

    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.action === "fetch_pdfs") {
            const handleFetching = () => {
                const allowedExtensions = request.extensions || ['.pdf'];
                const links = Array.from(document.querySelectorAll('a, img'));

                const foundLinks = links
                    .map(el => {
                        let url, text;
                        if (el.tagName.toLowerCase() === 'a') {
                            url = el.href;
                            text = el.innerText.trim() || el.href;
                        } else if (el.tagName.toLowerCase() === 'img') {
                            url = el.src; // or el.currentSrc
                            text = el.alt.trim() || (url ? url.split('/').pop() : 'Image');
                        }
                        return { text, url };
                    })
                    .filter(link => {
                        if (!link.url) return false;
                        try {
                            // Special handling for magnet links
                            if (link.url.toLowerCase().startsWith('magnet:')) {
                                return allowedExtensions.includes('magnet:');
                            }
                            
                            // Check for base64 data URIs
                            if (link.url.toLowerCase().startsWith('data:')) {
                                // Extract MIME type from data URI (e.g. data:image/png;base64,...)
                                const mimeMatch = link.url.match(/^data:([^;]+);/);
                                if (mimeMatch) {
                                    const mime = mimeMatch[1];
                                    // Map common MIME types to extensions
                                    const mimeMap = {
                                        'image/jpeg': '.jpg',
                                        'image/png': '.png',
                                        'image/gif': '.gif',
                                        'image/webp': '.webp',
                                        'image/svg+xml': '.svg',
                                        'application/pdf': '.pdf'
                                    };
                                    const ext = mimeMap[mime];
                                    if(ext && allowedExtensions.includes(ext)) {
                                         return true;
                                    }
                                }
                                // If not a known MIME type or if we can't parse it easily for our filter list (which creates extensions like .jpg),
                                // currently we might skip or try to guess. 
                                // For now, let's skip complex data URI parsing if not in map, or maybe allow if "images" are selected?
                                // Let's keep it simple: check if any allowed extension matches the "virtual" extension derived from MIME.
                                return false; 
                            }

                            const urlObj = new URL(link.url, document.baseURI);
                            const pathname = urlObj.pathname.toLowerCase();
                            return allowedExtensions.some(ext => ext !== 'magnet:' && pathname.endsWith(ext));
                        } catch (e) {
                            return false;
                        }
                    });

                // Remove duplicates
                const uniqueLinks = [];
                const seenUrls = new Set();
                for (const link of foundLinks) {
                    if (!seenUrls.has(link.url)) {
                        seenUrls.add(link.url);
                        uniqueLinks.push(link);
                    }
                }
                return uniqueLinks;
            };

            if (request.autoScroll) {
                // Auto-scroll logic
                let lastHeight = document.body.scrollHeight;
                let scrollCount = 0;
                const maxScrolls = 20; // Prevent infinite loops

                const scrollInterval = setInterval(() => {
                    window.scrollTo(0, document.body.scrollHeight);
                    scrollCount++;

                    // Check if we reached bottom or max scrolls
                    if (document.body.scrollHeight === lastHeight || scrollCount >= maxScrolls) {
                        // Give a little time for lazy load
                        setTimeout(() => {
                            if (document.body.scrollHeight > lastHeight && scrollCount < maxScrolls) {
                                // Content loaded, continue scrolling
                                lastHeight = document.body.scrollHeight;
                                return;
                            }

                            clearInterval(scrollInterval);
                            const links = handleFetching();
                            sendResponse({ links: links });
                        }, 1500);
                    } else {
                        lastHeight = document.body.scrollHeight;
                    }
                }, 800);

                return true; // Keep channel open for async response
            } else {
                const links = handleFetching();
                sendResponse({ links: links });
            }
        }
        return true;
    });
}
