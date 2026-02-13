// Check if listener is already added
if (!window.hasPdfFetcherListener) {
    window.hasPdfFetcherListener = true;

    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.action === "fetch_pdfs") {
            const handleFetching = () => {
                const allowedExtensions = request.extensions || ['.pdf'];
                const links = Array.from(document.querySelectorAll('a'));

                const foundLinks = links
                    .map(a => ({
                        text: a.innerText.trim() || a.href,
                        url: a.href
                    }))
                    .filter(link => {
                        if (!link.url) return false;
                        try {
                            // Special handling for magnet links
                            if (link.url.toLowerCase().startsWith('magnet:')) {
                                return allowedExtensions.includes('magnet:');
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
