# QGE TOOLS

A free, public collection of browser-based file utilities built with React and Vite.

## Included tools

- PDF to Excel (extract text-positioned rows; OCR scanned pages)
- Image to Excel (OCR table-like text into a spreadsheet)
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

For OCR, QGE TOOLS automatically enlarges smaller images, normalizes contrast, converts to grayscale and applies light sharpening. OCR is not guaranteed: very blurred, handwritten, obstructed or missing characters may remain unreadable and should be checked before relying on the result.

The Image Upscaler uses high-quality browser resampling. It enlarges pixel dimensions but is not a generative AI super-resolution model and cannot invent missing detail.

PDF-to-Excel uses text positions and spacing to infer rows and columns. Complex or unusual PDF layouts may need manual cleanup in Excel.

## Technology

React, Vite, PDF.js, pdf-lib, SheetJS, Tesseract.js and JSZip.
