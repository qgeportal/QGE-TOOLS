import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PDFDocument } from "pdf-lib";
import * as XLSX from "xlsx";
import JSZip from "jszip";
import { createWorker, OEM } from "tesseract.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function makeFileResult(blob, name, type) {
  return { blob, name, type: type || blob.type || "application/octet-stream" };
}

function saveCanvas(canvas, type = "image/png", quality = 0.9) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Your browser could not export this image."));
    }, type, quality);
  });
}

async function loadImage(file) {
  if ("createImageBitmap" in window) return createImageBitmap(file);
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not open this image file."));
    };
    image.src = url;
  });
}

function imageCanvas(image, width, height, smoothing = true) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.imageSmoothingEnabled = smoothing;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);
  return canvas;
}

async function openPdf(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return pdfjsLib.getDocument({ data: bytes }).promise;
}

async function renderPdfPage(pdf, pageNumber, scale = 1.6) {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext("2d", { alpha: false });
  await page.render({ canvasContext: context, viewport }).promise;
  return canvas;
}

async function prepareOcrImage(input) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(input);
  } catch {
    return input;
  }

  const longestSide = Math.max(bitmap.width, bitmap.height);
  const scale = Math.min(2.5, 2200 / longestSide);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();

  const frame = context.getImageData(0, 0, width, height);
  const pixels = frame.data;
  const grayscale = new Uint8ClampedArray(width * height);
  const histogram = new Uint32Array(256);

  for (let i = 0, pixel = 0; i < pixels.length; i += 4, pixel += 1) {
    const value = Math.round(pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114);
    grayscale[pixel] = value;
    histogram[value] += 1;
  }

  const total = grayscale.length;
  const lowTarget = total * 0.02;
  const highTarget = total * 0.98;
  let cumulative = 0;
  let low = 0;
  let high = 255;
  for (let value = 0; value < 256; value += 1) {
    cumulative += histogram[value];
    if (cumulative >= lowTarget) { low = value; break; }
  }
  cumulative = 0;
  for (let value = 0; value < 256; value += 1) {
    cumulative += histogram[value];
    if (cumulative >= highTarget) { high = value; break; }
  }
  const range = Math.max(32, high - low);
  const normalized = new Uint8ClampedArray(total);
  for (let pixel = 0; pixel < total; pixel += 1) {
    normalized[pixel] = Math.max(0, Math.min(255, Math.round((grayscale[pixel] - low) * 255 / range)));
  }

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const pixel = y * width + x;
      const neighborAverage = (normalized[pixel - 1] + normalized[pixel + 1] + normalized[pixel - width] + normalized[pixel + width]) / 4;
      const sharpened = Math.max(0, Math.min(255, Math.round(normalized[pixel] + (normalized[pixel] - neighborAverage) * 0.35)));
      const offset = pixel * 4;
      pixels[offset] = sharpened;
      pixels[offset + 1] = sharpened;
      pixels[offset + 2] = sharpened;
      pixels[offset + 3] = 255;
    }
  }
  for (let pixel = 0; pixel < total; pixel += 1) {
    const offset = pixel * 4;
    if (offset >= pixels.length) break;
    if (pixels[offset + 3] !== 255 || pixel === 0 || pixel === total - 1) {
      const value = normalized[pixel];
      pixels[offset] = value;
      pixels[offset + 1] = value;
      pixels[offset + 2] = value;
      pixels[offset + 3] = 255;
    }
  }
  context.putImageData(frame, 0, 0);
  return canvas;
}

async function recognize(input, language, onProgress) {
  const prepared = await prepareOcrImage(input);
  let worker;
  try {
    worker = await createWorker(language, OEM.LSTM_ONLY, {
      logger: (event) => {
        if (event.status === "recognizing text" && typeof event.progress === "number") {
          onProgress?.(event.progress);
        } else if (event.status) {
          onProgress?.(null, event.status);
        }
      }
    });
    const result = await worker.recognize(prepared);
    return result.data;
  } finally {
    if (worker) await worker.terminate();
  }
}

/* OCR_IMAGE_PREPROCESSOR_END */

function __oldRecognizeRemoved() {
  const worker = null;
    logger: (event) => {
      if (event.status === "recognizing text" && typeof event.progress === "number") {
        onProgress?.(event.progress);
      } else if (event.status) {
        onProgress?.(null, event.status);
      }
    }
  });


function groupOcrWords(words) {
  const clean = (words || []).filter((word) => word.text && word.text.trim() && word.bbox);
  clean.sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0);
  const lines = [];
  for (const word of clean) {
    const y = (word.bbox.y0 + word.bbox.y1) / 2;
    let line = lines.find((entry) => Math.abs(entry.y - y) < Math.max(9, (word.bbox.y1 - word.bbox.y0) * 0.65));
    if (!line) {
      line = { y, words: [] };
      lines.push(line);
    }
    line.words.push(word);
    line.y = line.words.reduce((sum, item) => sum + (item.bbox.y0 + item.bbox.y1) / 2, 0) / line.words.length;
  }
  return lines.sort((a, b) => a.y - b.y).map((line) => {
    const row = [];
    const lineWords = line.words.sort((a, b) => a.bbox.x0 - b.bbox.x0);
    let cell = "";
    let previous = null;
    for (const word of lineWords) {
      const gap = previous ? word.bbox.x0 - previous.bbox.x1 : 0;
      const threshold = previous ? Math.max(22, (previous.bbox.x1 - previous.bbox.x0) * 0.9) : 0;
      if (previous && gap > threshold) {
        row.push(cell.trim());
        cell = "";
      }
      cell += (cell ? " " : "") + word.text.trim();
      previous = word.bbox;
    }
    if (cell.trim()) row.push(cell.trim());
    return row;
  }).filter((row) => row.length);
}

function pdfItemsToRows(items) {
  const entries = (items || [])
    .filter((item) => item.str && item.str.trim() && item.transform)
    .map((item) => ({
      text: item.str.trim(),
      x: item.transform[4],
      y: item.transform[5],
      width: item.width || 0
    }))
    .sort((a, b) => b.y - a.y || a.x - b.x);

  const lines = [];
  for (const entry of entries) {
    let line = lines.find((item) => Math.abs(item.y - entry.y) < 4);
    if (!line) {
      line = { y: entry.y, entries: [] };
      lines.push(line);
    }
    line.entries.push(entry);
  }

  return lines.sort((a, b) => b.y - a.y).map((line) => {
    const parts = line.entries.sort((a, b) => a.x - b.x);
    const row = [];
    let current = "";
    let previous = null;
    for (const part of parts) {
      const gap = previous ? part.x - (previous.x + previous.width) : 0;
      if (previous && gap > 20) {
        row.push(current.trim());
        current = "";
      }
      current += (current ? " " : "") + part.text;
      previous = part;
    }
    if (current.trim()) row.push(current.trim());
    return row;
  }).filter((row) => row.length);
}

function makeWorkbook(rows, sheetName = "Extracted data") {
  const safeRows = rows.length ? rows : [["No readable text found"]];
  const sheet = XLSX.utils.aoa_to_sheet(safeRows);
  sheet["!cols"] = Array.from({ length: Math.min(12, Math.max(...safeRows.map((row) => row.length))) }, () => ({ wch: 22 }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName.slice(0, 31));
  const data = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  return new Blob([data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

function extensionOf(file) {
  return (file.name.split(".").pop() || "").toLowerCase();
}

async function imageToPdf(file) {
  const pdf = await PDFDocument.create();
  let bytes = await file.arrayBuffer();
  const extension = extensionOf(file);
  let image;
  if (extension === "jpg" || extension === "jpeg") {
    image = await pdf.embedJpg(bytes);
  } else if (extension === "png") {
    image = await pdf.embedPng(bytes);
  } else {
    const bitmap = await loadImage(file);
    const canvas = imageCanvas(bitmap, bitmap.width, bitmap.height);
    bytes = await (await saveCanvas(canvas, "image/png")).arrayBuffer();
    image = await pdf.embedPng(bytes);
    bitmap.close?.();
  }
  const page = pdf.addPage([image.width, image.height]);
  page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
  const result = await pdf.save();
  return new Blob([result], { type: "application/pdf" });
}

async function processPdfToExcel(file, language, onProgress) {
  const pdf = await openPdf(file);
  const rows = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    onProgress?.((pageNumber - 1) / pdf.numPages, "Reading page " + pageNumber + " of " + pdf.numPages);
    const page = await pdf.getPage(pageNumber);
    const text = await page.getTextContent();
    const pageRows = pdfItemsToRows(text.items);
    if (pageRows.length) {
      rows.push(...pageRows);
    } else {
      onProgress?.((pageNumber - 1) / pdf.numPages, "Scanned page found — running OCR");
      const canvas = await renderPdfPage(pdf, pageNumber, 2);
      const data = await recognize(canvas, language, (progress) => {
        if (progress !== null) onProgress?.(((pageNumber - 1) + progress) / pdf.numPages, "Recognizing scanned page " + pageNumber);
      });
      rows.push(...groupOcrWords(data.words));
    }
  }
  onProgress?.(1, "Preparing Excel workbook");
  return makeWorkbook(rows, "PDF data");
}

async function processPdfToText(file, language, onProgress) {
  const pdf = await openPdf(file);
  const pages = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    onProgress?.((pageNumber - 1) / pdf.numPages, "Reading page " + pageNumber + " of " + pdf.numPages);
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    let text = content.items.map((item) => item.str || "").join(" ").trim();
    if (!text) {
      const canvas = await renderPdfPage(pdf, pageNumber, 2);
      const data = await recognize(canvas, language, (progress) => {
        if (progress !== null) onProgress?.(((pageNumber - 1) + progress) / pdf.numPages, "OCR page " + pageNumber);
      });
      text = data.text || "";
    }
    pages.push("----- Page " + pageNumber + " -----\n" + text);
  }
  return new Blob([pages.join("\n\n")], { type: "text/plain;charset=utf-8" });
}

async function processImageToExcel(file, language, onProgress) {
  const data = await recognize(file, language, (progress, status) => {
    if (progress !== null) onProgress?.(progress, "Recognizing text");
    else if (status) onProgress?.(null, status);
  });
  const rows = groupOcrWords(data.words);
  if (!rows.length && data.text) {
    return makeWorkbook(data.text.split(/\r?\n/).filter(Boolean).map((line) => [line]), "Image data");
  }
  return makeWorkbook(rows, "Image data");
}

async function processPdfToImages(file, onProgress) {
  const pdf = await openPdf(file);
  const zip = new JSZip();
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    onProgress?.((pageNumber - 1) / pdf.numPages, "Converting page " + pageNumber + " of " + pdf.numPages);
    const canvas = await renderPdfPage(pdf, pageNumber, 1.8);
    const blob = await saveCanvas(canvas, "image/png");
    zip.file("page-" + String(pageNumber).padStart(3, "0") + ".png", blob);
  }
  onProgress?.(1, "Creating download");
  return zip.generateAsync({ type: "blob" });
}

async function processPdfSplit(file, onProgress) {
  const source = await PDFDocument.load(await file.arrayBuffer());
  const zip = new JSZip();
  for (let index = 0; index < source.getPageCount(); index += 1) {
    onProgress?.(index / source.getPageCount(), "Splitting page " + (index + 1));
    const output = await PDFDocument.create();
    const [page] = await output.copyPages(source, [index]);
    output.addPage(page);
    zip.file("page-" + String(index + 1).padStart(3, "0") + ".pdf", await output.save());
  }
  return zip.generateAsync({ type: "blob" });
}

async function processPdfMerge(files, onProgress) {
  const merged = await PDFDocument.create();
  for (let index = 0; index < files.length; index += 1) {
    onProgress?.(index / files.length, "Adding " + files[index].name);
    const source = await PDFDocument.load(await files[index].arrayBuffer());
    const pages = await merged.copyPages(source, source.getPageIndices());
    pages.forEach((page) => merged.addPage(page));
  }
  return new Blob([await merged.save()], { type: "application/pdf" });
}

async function processImageTool(toolId, file, options, onProgress) {
  const image = await loadImage(file);
  try {
    if (toolId === "image-upscaler") {
      const scale = Number(options.scale || 2);
      const canvas = imageCanvas(image, Math.round(image.width * scale), Math.round(image.height * scale), true);
      onProgress?.(1, "Exporting enhanced image");
      return saveCanvas(canvas, "image/png");
    }

    if (toolId === "image-compressor") {
      const quality = Number(options.quality || 0.72);
      const type = options.format || (file.type === "image/png" ? "image/png" : "image/jpeg");
      const canvas = imageCanvas(image, image.width, image.height);
      onProgress?.(1, "Compressing image");
      return saveCanvas(canvas, type, quality);
    }

    if (toolId === "image-converter") {
      const type = options.format || "image/webp";
      const canvas = imageCanvas(image, image.width, image.height);
      onProgress?.(1, "Converting image");
      return saveCanvas(canvas, type, 0.92);
    }

    throw new Error("Unsupported image operation.");
  } finally {
    image.close?.();
  }
}

export async function processTool(toolId, files, options = {}, onProgress) {
  if (!files || files.length === 0) throw new Error("Please choose a file first.");
  const file = files[0];
  const language = options.language || "eng+urd";
  const baseName = file.name.replace(/\.[^.]+$/, "") || "qge-tools";

  if (toolId === "image-to-text") {
    const data = await recognize(file, language, (progress) => {
      if (progress !== null) onProgress?.(progress, "Recognizing text");
    });
    return [makeFileResult(new Blob([data.text || ""], { type: "text/plain;charset=utf-8" }), baseName + ".txt", "text/plain")];
  }

  if (toolId === "image-to-excel") {
    const blob = await processImageToExcel(file, language, onProgress);
    return [makeFileResult(blob, baseName + "-extracted.xlsx", blob.type)];
  }

  if (toolId === "pdf-to-excel") {
    const blob = await processPdfToExcel(file, language, onProgress);
    return [makeFileResult(blob, baseName + ".xlsx", blob.type)];
  }

  if (toolId === "pdf-to-text") {
    const blob = await processPdfToText(file, language, onProgress);
    return [makeFileResult(blob, baseName + ".txt", blob.type)];
  }

  if (toolId === "pdf-to-image") {
    const blob = await processPdfToImages(file, onProgress);
    return [makeFileResult(blob, baseName + "-images.zip", "application/zip")];
  }

  if (toolId === "image-to-pdf") {
    const blob = await imageToPdf(file);
    return [makeFileResult(blob, baseName + ".pdf", "application/pdf")];
  }

  if (toolId === "image-upscaler" || toolId === "image-compressor" || toolId === "image-converter") {
    const blob = await processImageTool(toolId, file, options, onProgress);
    const extension = options.format === "image/png" ? "png" : options.format === "image/webp" ? "webp" : toolId === "image-upscaler" ? "png" : "jpg";
    return [makeFileResult(blob, baseName + (toolId === "image-upscaler" ? "-upscaled.png" : "-converted." + extension), blob.type)];
  }

  if (toolId === "pdf-merge") {
    if (files.length < 2) throw new Error("Select at least two PDF files to merge.");
    const blob = await processPdfMerge(files, onProgress);
    return [makeFileResult(blob, "merged-document.pdf", "application/pdf")];
  }

  if (toolId === "pdf-split") {
    const blob = await processPdfSplit(file, onProgress);
    return [makeFileResult(blob, baseName + "-split-pages.zip", "application/zip")];
  }

  throw new Error("This tool is not available yet.");
}
