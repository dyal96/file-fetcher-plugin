# File Link Fetcher - Chrome Extension

**File Link Fetcher** is a powerful Chrome extension designed to scrape, filter, and download various file links from any webpage. Whether you need to grab all PDFs from a research site, images from a gallery, or magnet links from a listing, this tool handles it with ease.

## 🚀 Features

-   **Multi-Format Support**: Fetch links for:
    -   📄 Documents (PDF, DOC/DOCX, TXT)
    -   📊 Spreadsheets (XLS/XLSX, CSV)
    -   🖼️ Images (JPG, PNG, GIF, WEBP, SVG)
    -   📦 Archives (ZIP, RAR, 7Z, TAR, GZ)
    -   🧲 **Torrents & Magnet Links**
    -   ✨ Custom Extensions (user-defined)
-   **Smart Filtering**:
    -   Search and filter found links by name or URL.
    -   Remove individual unwanted links.
-   **Bulk Actions**:
    -   📋 **Copy All**: Copy all filtered URLs to clipboard.
    -   ⬇️ **Download All**: Batch download files directly to your machine.
    -   📑 **Export CSV**: Save a structured list of links to a CSV file.
-   **Auto-Scroll**: Automatically scrolls to the bottom of infinite-scroll pages to capture lazily loaded content.

## 🛠️ Installation

Since this extension is not yet in the Chrome Web Store, you can install it in **Developer Mode**:

1.  **Clone or Download** this repository.
2.  Open Chrome and navigate to `chrome://extensions`.
3.  Toggle **Developer mode** in the top-right corner.
4.  Click **Load unpacked**.
5.  Select the folder where you downloaded/cloned this project (the folder containing `manifest.json`).

## 📖 Usage

1.  Navigate to the webpage you want to scrape.
2.  Click the extension icon in the toolbar.
3.  **Select File Types**: Check the boxes for the file types you want (e.g., PDF, Images, Torrents).
4.  *(Optional)* Check **Auto-Scroll Page** if the site loads content dynamically as you scroll.
5.  Click **Fetch from Tab**.
6.  **Manage Results**:
    -   Use the search box to filter results.
    -   Click the **X** to remove specific files.
    -   Use **Copy All** or **Download All** to save your files.

## 🔒 Permissions

-   `activeTab`: To access the content of the current tab when you click the extension.
-   `scripting`: To inject the content script for scraping links.
-   `storage`: To save your preferences (selected file types, auto-scroll setting).
-   `downloads`: To allow the "Download All" feature to save files to your computer.

## 🤝 Contributing

Contributions are welcome! Feel free to open an issue or submit a pull request.

1.  Fork the project.
2.  Create your feature branch (`git checkout -b feature/AmazingFeature`).
3.  Commit your changes (`git commit -m 'Add some AmazingFeature'`).
4.  Push to the branch (`git push origin feature/AmazingFeature`).
5.  Open a Pull Request.

## 📄 License

Distributed under the MIT License. See `LICENSE` for more information.
