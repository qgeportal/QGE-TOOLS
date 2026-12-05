# QGE TOOLS

A free, public collection of browser-based file utilities built with React and Vite.

## Included tools

- PDF to Excel (extract text-positioned rows; OCR scanned pages)
- Image to Excel (detects table borders, removes grid/filter artifacts, OCRs one column at a time, and retries low-confidence cells; includes Only Table and Extract All Data modes)
- Image to Text (English and Urdu OCR)
- PDF to Text (embedded text extraction with OCR fallback)
- PDF to Image (PNG pages in a ZIP archive)
- Image to PDF
- Image Upscaler (2× / 4× browser resampling)
- Image Compressor
- Image Converter (PNG, JPG, WebP)
- Merge PDF
- Split PDF (one PDF per page in a ZIP archive)

## Local development

```bash
npm install
npm run dev
```

## Production build

```bash
npm run build
npm run preview
```

## Privacy and processing

The application does not require accounts and does not upload selected documents to a QGE TOOLS server. File conversion and OCR run in the user's browser. The first OCR run downloads the Tesseract worker and the selected language data; those assets are used locally for recognition.

For OCR, QGE TOOLS automatically enlarges smaller images, normalizes contrast, converts to grayscale and applies light sharpening. For images with visible spreadsheet-style ruling, it detects horizontal and vertical grid lines, removes the rules and spreadsheet filter icons before OCR, recognizes each column separately, and rechecks low-confidence cells at a larger scale. OCR is not guaranteed: very blurred, handwritten, obstructed or missing characters may remain unreadable and should be checked before relying on the result.

The Image Upscaler uses high-quality browser resampling. It enlarges pixel dimensions but is not a generative AI super-resolution model and cannot invent missing detail.

PDF-to-Excel uses text positions and spacing to infer rows and columns. Complex or unusual PDF layouts may need manual cleanup in Excel.

## Technology

React, Vite, PDF.js, pdf-lib, SheetJS, Tesseract.js and JSZip.

## GitHub Pages deployment

This repository is configured for GitHub Pages at:

`https://qgeportal.github.io/QGE-TOOLS/`

The Vite base path is set to `/QGE-TOOLS/`. Pushes to `main` run the GitHub Actions workflow in `.github/workflows/build.yml`, which builds `dist/` and publishes it with the official Pages artifact/deploy actions.

One-time repository setup: open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**. Then the workflow can deploy every subsequent push to `main`.
