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
  const scale = Math.min(2.1, 3000 / longestSide);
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

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = y * width + x;
      let value = normalized[pixel];
      if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
        const neighborAverage = (normalized[pixel - 1] + normalized[pixel + 1] + normalized[pixel - width] + normalized[pixel + width]) / 4;
        value = Math.max(0, Math.min(255, Math.round(value + (value - neighborAverage) * 0.35)));
      }
      const offset = pixel * 4;
      pixels[offset] = value;
      pixels[offset + 1] = value;
      pixels[offset + 2] = value;
      pixels[offset + 3] = 255;
    }
  }
  context.putImageData(frame, 0, 0);
  return canvas;
}

function removeTableRules(canvas, grid) {
  if (!canvas || !grid) return;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.save();
  context.fillStyle = "#ffffff";

  const verticalRadius = Math.max(1, Math.round(canvas.width / 1800));
  const horizontalRadius = Math.max(1, Math.round(canvas.height / 1400));

  for (const x of grid.columns) {
    context.fillRect(x - verticalRadius, 0, verticalRadius * 2 + 1, canvas.height);
  }
  for (const y of grid.rows) {
    context.fillRect(0, y - horizontalRadius, canvas.width, horizontalRadius * 2 + 1);
  }
  context.restore();

  const headerTop = Math.max(0, grid.rows[0] + 3);
  const headerBottom = Math.max(headerTop + 1, grid.rows[1] - 5);
  const headerHeight = headerBottom - headerTop;
  const header = context.getImageData(0, headerTop, canvas.width, headerHeight);
  const pixels = header.data;
  let brightness = 0;
  for (let i = 0; i < pixels.length; i += 4) brightness += pixels[i];
  brightness /= Math.max(1, pixels.length / 4);

  if (brightness < 155) {
    for (let i = 0; i < pixels.length; i += 4) {
      const inverted = 255 - pixels[i];
      pixels[i] = inverted;
      pixels[i + 1] = inverted;
      pixels[i + 2] = inverted;
    }
    context.putImageData(header, 0, headerTop);
  }

  context.save();
  context.fillStyle = "#ffffff";
  const iconSize = Math.max(16, Math.round(canvas.width / 80));
  const iconBottom = grid.rows[1] - 3;
  for (let index = 1; index < grid.columns.length; index += 1) {
    const x = grid.columns[index] - iconSize - 3;
    context.fillRect(x, iconBottom - iconSize, iconSize, iconSize);
  }
  context.restore();
}

function createRegionCanvas(source, left, top, right, bottom, scale = 1, padding = 14) {
  const cropWidth = Math.max(1, right - left);
  const cropHeight = Math.max(1, bottom - top);
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(cropWidth * scale) + padding * 2;
  canvas.height = Math.ceil(cropHeight * scale) + padding * 2;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(
    source,
    left, top, cropWidth, cropHeight,
    padding, padding, Math.ceil(cropWidth * scale), Math.ceil(cropHeight * scale)
  );
  return { canvas, padding, scale };
}

async function createOcrWorker(language, onProgress) {
  const worker = await createWorker(language, OEM.LSTM_ONLY, {
    logger: (event) => {
      if (event.status === "recognizing text" && typeof event.progress === "number") {
        onProgress?.(event.progress);
      } else if (event.status) {
        onProgress?.(null, event.status);
      }
    }
  });
  await worker.setParameters({
    preserve_interword_spaces: "1",
    user_defined_dpi: "300"
  });
  return worker;
}

function cellConfidence(words) {
  const scores = words.map((word) => Number(word.confidence)).filter(Number.isFinite);
  return scores.length ? scores.reduce((sum, value) => sum + value, 0) / scores.length : 0;
}

async function extractTableByColumns(source, grid, language, onProgress, mode = "table") {
  const worker = await createOcrWorker(language, onProgress);
  const columnCount = grid.columns.length - 1;
  const columnWords = Array.from({ length: columnCount }, () => []);
  const top = grid.rows[0] + 3;
  const bottom = grid.rows[grid.rows.length - 1] - 3;

  try {
    for (let column = 0; column < columnCount; column += 1) {
      const left = grid.columns[column] + 4;
      const right = grid.columns[column + 1] - 4;
      const region = createRegionCanvas(source, left, top, right, bottom, 1, 16);
      const result = await worker.recognize(region.canvas, {}, { blocks: true });
      const words = extractOcrWords(result.data);
      const yOffset = top - region.padding;

      for (const word of words) {
        columnWords[column].push({
          ...word,
          column,
          bbox: {
            ...word.bbox,
            y0: word.bbox.y0 + yOffset,
            y1: word.bbox.y1 + yOffset
          }
        });
      }
      onProgress?.((column + 1) / columnCount, "Reading table column " + (column + 1) + " of " + columnCount);
    }

    const allWords = columnWords.flat();
    if (!allWords.length) return [];

    const medianWordHeight = median(allWords.map((word) =>
      Math.max(1, word.bbox.y1 - word.bbox.y0)
    ));
    const detectedRowCount = grid.rows.length - 1;

    // Some documents have vertical column dividers but no horizontal
    // row dividers. In that case, use OCR baselines to reconstruct rows
    // instead of putting the entire column into one oversized grid cell.
    const rowGroups = [];
    if (detectedRowCount < 5) {
      const orderedWords = [...allWords].sort((a, b) => {
        const ay = (a.bbox.y0 + a.bbox.y1) / 2;
        const by = (b.bbox.y0 + b.bbox.y1) / 2;
        return ay - by || a.column - b.column || a.bbox.x0 - b.bbox.x0;
      });
      const lineTolerance = Math.max(5, medianWordHeight * 0.58);

      for (const word of orderedWords) {
        const centerY = (word.bbox.y0 + word.bbox.y1) / 2;
        let best = null;
        let distance = Infinity;
        for (const row of rowGroups) {
          const overlap = Math.max(0, Math.min(row.y1, word.bbox.y1) - Math.max(row.y0, word.bbox.y0));
          const minHeight = Math.max(1, Math.min(row.y1 - row.y0, word.bbox.y1 - word.bbox.y0));
          const currentDistance = Math.abs(row.centerY - centerY);
          if (overlap / minHeight >= 0.2 || currentDistance <= lineTolerance) {
            if (currentDistance < distance) {
              best = row;
              distance = currentDistance;
            }
          }
        }
        if (!best) {
          best = { centerY, y0: word.bbox.y0, y1: word.bbox.y1, words: [] };
          rowGroups.push(best);
        }
        best.words.push(word);
        best.y0 = Math.min(best.y0, word.bbox.y0);
        best.y1 = Math.max(best.y1, word.bbox.y1);
        best.centerY = best.words.reduce(
          (sum, item) => sum + (item.bbox.y0 + item.bbox.y1) / 2, 0
        ) / best.words.length;
      }
      rowGroups.sort((a, b) => a.centerY - b.centerY);
    }

    const useDetectedRows = detectedRowCount >= 5;
    let cells;
    let rowBounds;

    if (useDetectedRows) {
      cells = Array.from({ length: detectedRowCount }, () =>
        Array.from({ length: columnCount }, () => [])
      );
      rowBounds = grid.rows;
      for (const word of allWords) {
        const centerY = (word.bbox.y0 + word.bbox.y1) / 2;
        const rowIndex = locateInterval(centerY, grid.rows);
        if (rowIndex >= 0) cells[rowIndex][word.column].push(word);
      }
    } else {
      cells = rowGroups.map(() => Array.from({ length: columnCount }, () => []));
      rowBounds = [top];
      for (let index = 0; index < rowGroups.length - 1; index += 1) {
        rowBounds.push((rowGroups[index].centerY + rowGroups[index + 1].centerY) / 2);
      }
      rowBounds.push(bottom);
      rowGroups.forEach((row, rowIndex) => {
        row.words.forEach((word) => cells[rowIndex][word.column].push(word));
      });
    }

    const output = cells.map((row) => row.map(wordsToCellText));
    const retryQueue = [];

    for (let row = 0; row < cells.length; row += 1) {
      for (let column = 0; column < columnCount; column += 1) {
        const words = cells[row][column];
        if (!words.length) continue;
        const text = output[row][column];
        const confidence = cellConfidence(words);
        const looksLikeNoise = /^[\]\[|(){}~'.,:;_]+$/.test(text);
        if (confidence < 62 || looksLikeNoise || /^0[)\]]$/.test(text)) {
          retryQueue.push({ row, column, confidence, text, looksLikeNoise });
        }
      }
    }

    for (let index = 0; index < retryQueue.length; index += 1) {
      const item = retryQueue[index];
      const left = grid.columns[item.column] + 4;
      const right = grid.columns[item.column + 1] - 4;
      const paddingY = Math.max(8, Math.round(medianWordHeight * 0.8));
      const cellTop = Math.max(top, rowBounds[item.row] - paddingY);
      const cellBottom = Math.min(bottom, rowBounds[item.row + 1] + paddingY);
      const region = createRegionCanvas(source, left, cellTop, right, cellBottom, 2.2, 18);
      const retried = await worker.recognize(region.canvas, {}, { blocks: true });
      const retryWords = extractOcrWords(retried.data);
      const retryText = wordsToCellText(retryWords);
      const retryConfidence = Number(retried.data.confidence) || cellConfidence(retryWords);

      if (retryText && (retryConfidence > item.confidence || item.looksLikeNoise)) {
        output[item.row][item.column] = retryText;
      }
      onProgress?.(
        0.72 + ((index + 1) / Math.max(1, retryQueue.length)) * 0.26,
        "Checking unclear cells " + (index + 1) + " of " + retryQueue.length
      );
    }

    if (mode === "all") {
      const whole = await worker.recognize(source, {}, { blocks: true });
      const allTextWords = extractOcrWords(whole.data);
      const outside = allTextWords.filter((word) => {
        const x = (word.bbox.x0 + word.bbox.x1) / 2;
        const y = (word.bbox.y0 + word.bbox.y1) / 2;
        return x < grid.columns[0] || x > grid.columns[grid.columns.length - 1] ||
          y < grid.rows[0] || y > grid.rows[grid.rows.length - 1];
      });
      if (outside.length) {
        const extras = groupOcrWords(outside).map((row) => [row.join(" ")]);
        return [...extras, ...output.filter((row) => row.some(Boolean))];
      }
    }

    return output.filter((row) => row.some(Boolean));
  } finally {
    await worker.terminate();
  }
}
async function extractImageTable(file, language, onProgress, mode = "table") {
  const prepared = await prepareOcrImage(file);
  const grid = detectTableGrid(prepared);
  if (!grid) {
    onProgress?.(0.1, "No table borders detected — reading text layout");
    const data = await recognize(file, language, (progress, message) => {
      if (progress !== null) onProgress?.(progress, message || "Recognizing text");
      else if (message) onProgress?.(null, message);
    });
    return inferBorderlessTableRows(extractOcrWords(data));
  }

  removeTableRules(prepared, grid);
  return extractTableByColumns(prepared, grid, language, onProgress, mode);
}

async function recognize(input, language, onProgress, includePrepared = false) {
  const prepared = await prepareOcrImage(input);
  const grid = detectTableGrid(prepared);
  if (grid) removeTableRules(prepared, grid);

  const worker = await createOcrWorker(language, onProgress);
  try {
    const result = await worker.recognize(prepared, {}, { blocks: true });
    return includePrepared ? { data: result.data, prepared, grid } : result.data;
  } finally {
    await worker.terminate();
  }
}

function extractOcrWords(data) {
  const words = [];
  for (const block of data?.blocks || []) {
    for (const paragraph of block.paragraphs || []) {
      for (const line of paragraph.lines || []) {
        for (const word of line.words || []) {
          if (!word.text?.trim() || !word.bbox) continue;
          words.push({
            text: word.text.trim(),
            confidence: word.confidence,
            bbox: {
              x0: word.bbox.x0,
              y0: word.bbox.y0,
              x1: word.bbox.x1,
              y1: word.bbox.y1
            }
          });
        }
      }
    }
  }
  return words;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function groupOcrWords(words) {
  const clean = (words || []).filter((word) =>
    word.text?.trim() &&
    word.bbox &&
    Number.isFinite(word.bbox.x0) &&
    Number.isFinite(word.bbox.y0) &&
    Number.isFinite(word.bbox.x1) &&
    Number.isFinite(word.bbox.y1)
  );
  if (!clean.length) return [];

  const medianHeight = median(clean.map((word) => Math.max(1, word.bbox.y1 - word.bbox.y0)));
  const lineTolerance = Math.max(7, medianHeight * 0.55);
  clean.sort((a, b) => {
    const ay = (a.bbox.y0 + a.bbox.y1) / 2;
    const by = (b.bbox.y0 + b.bbox.y1) / 2;
    return ay - by || a.bbox.x0 - b.bbox.x0;
  });

  const lines = [];
  for (const word of clean) {
    const centerY = (word.bbox.y0 + word.bbox.y1) / 2;
    let line = lines.find((entry) => Math.abs(entry.y - centerY) <= lineTolerance);
    if (!line) {
      line = { y: centerY, words: [] };
      lines.push(line);
    }
    line.words.push(word);
    line.y = line.words.reduce(
      (sum, item) => sum + (item.bbox.y0 + item.bbox.y1) / 2,
      0
    ) / line.words.length;
  }

  const rawLines = lines
    .sort((a, b) => a.y - b.y)
    .map((line) => {
      const lineWords = line.words.sort((a, b) => a.bbox.x0 - b.bbox.x0);
      const segments = [];
      let current = null;

      for (const word of lineWords) {
        const gap = current ? word.bbox.x0 - current.x1 : 0;
        const cellGapThreshold = Math.max(8, medianHeight * 0.62);

        if (!current || gap > cellGapThreshold) {
          current = {
            x0: word.bbox.x0,
            x1: word.bbox.x1,
            text: word.text
          };
          segments.push(current);
        } else {
          current.text += " " + word.text;
          current.x1 = Math.max(current.x1, word.bbox.x1);
        }
      }
      return segments;
    })
    .filter((segments) => segments.length);

  if (!rawLines.length) return [];

  // Find repeated starts of cells across rows. These are much more reliable
  // column anchors than splitting every large word gap independently.
  const anchorTolerance = Math.max(12, medianHeight * 1.15);
  const anchors = [];
  rawLines.forEach((segments, lineIndex) => {
    for (const segment of segments.slice(1)) {
      let anchor = anchors.find((item) => Math.abs(item.x - segment.x0) <= anchorTolerance);
      if (!anchor) {
        anchor = { x: segment.x0, count: 0, lineIds: new Set() };
        anchors.push(anchor);
      }
      if (!anchor.lineIds.has(lineIndex)) {
        anchor.lineIds.add(lineIndex);
        anchor.count += 1;
        anchor.x += (segment.x0 - anchor.x) / anchor.count;
      }
    }
  });

  const minSupport = Math.max(2, Math.ceil(rawLines.length * 0.18));
  const columns = anchors
    .filter((anchor) => anchor.count >= minSupport)
    .sort((a, b) => a.x - b.x)
    .filter((anchor, index, list) =>
      index === 0 || anchor.x - list[index - 1].x > anchorTolerance
    );

  // If the image has no repeated table layout, keep each recognized line
  // intact instead of creating misleading, inconsistent columns.
  if (!columns.length) {
    return rawLines.map((segments) => [segments.map((item) => item.text).join(" ")]);
  }

  return rawLines.map((segments) => {
    const cells = Array(columns.length + 1).fill("");
    segments.forEach((segment) => {
      let nearestIndex = -1;
      let nearestDistance = Infinity;
      columns.forEach((anchor, index) => {
        const distance = Math.abs(anchor.x - segment.x0);
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestIndex = index;
        }
      });

      const columnIndex = nearestIndex >= 0 && nearestDistance <= anchorTolerance * 1.35
        ? nearestIndex + 1
        : columns.filter((anchor) => anchor.x < segment.x0).length;

      cells[columnIndex] = cells[columnIndex]
        ? cells[columnIndex] + " " + segment.text
        : segment.text;
    });
    return cells.map((cell) => cell.trim());
  }).filter((row) => row.some(Boolean));
}


function inferBorderlessTableRows(words) {
  const clean = (words || []).filter((word) =>
    word.text?.trim() && word.bbox &&
    Number.isFinite(word.bbox.x0) && Number.isFinite(word.bbox.x1) &&
    Number.isFinite(word.bbox.y0) && Number.isFinite(word.bbox.y1)
  );
  if (!clean.length) return [];

  const heights = clean.map((word) => Math.max(1, word.bbox.y1 - word.bbox.y0));
  const medianHeight = median(heights);
  const lineTolerance = Math.max(5, medianHeight * 0.48);
  clean.sort((a, b) => {
    const ay = (a.bbox.y0 + a.bbox.y1) / 2;
    const by = (b.bbox.y0 + b.bbox.y1) / 2;
    return ay - by || a.bbox.x0 - b.bbox.x0;
  });

  const lines = [];
  for (const word of clean) {
    const centerY = (word.bbox.y0 + word.bbox.y1) / 2;
    let bestLine = null;
    let bestDistance = Infinity;
    for (const line of lines) {
      const overlap = Math.max(0, Math.min(line.y1, word.bbox.y1) - Math.max(line.y0, word.bbox.y0));
      const minHeight = Math.max(1, Math.min(line.y1 - line.y0, word.bbox.y1 - word.bbox.y0));
      const distance = Math.abs(line.centerY - centerY);
      if (overlap / minHeight >= 0.22 || distance <= lineTolerance) {
        if (distance < bestDistance) {
          bestLine = line;
          bestDistance = distance;
        }
      }
    }
    if (!bestLine) {
      bestLine = { centerY, y0: word.bbox.y0, y1: word.bbox.y1, words: [] };
      lines.push(bestLine);
    }
    bestLine.words.push(word);
    bestLine.y0 = Math.min(bestLine.y0, word.bbox.y0);
    bestLine.y1 = Math.max(bestLine.y1, word.bbox.y1);
    bestLine.centerY = bestLine.words.reduce(
      (sum, item) => sum + (item.bbox.y0 + item.bbox.y1) / 2, 0
    ) / bestLine.words.length;
  }

  const orderedLines = lines.sort((a, b) => a.centerY - b.centerY);
  const allGaps = [];
  orderedLines.forEach((line) => {
    const lineWords = line.words.sort((a, b) => a.bbox.x0 - b.bbox.x0);
    for (let i = 1; i < lineWords.length; i += 1) {
      allGaps.push(Math.max(0, lineWords[i].bbox.x0 - lineWords[i - 1].bbox.x1));
    }
  });

  // Separate ordinary spaces between words from the wider gutters between
  // columns. A two-cluster 1-D fit adapts to each image's font and scale.
  const sortedGaps = allGaps.filter((gap) => gap > 0).sort((a, b) => a - b);
  let splitThreshold = Math.max(6, medianHeight * 0.78);
  if (sortedGaps.length >= 8) {
    let low = sortedGaps[Math.floor(sortedGaps.length * 0.25)];
    let high = sortedGaps[Math.floor(sortedGaps.length * 0.85)];
    for (let iteration = 0; iteration < 12; iteration += 1) {
      let lowSum = 0, lowCount = 0, highSum = 0, highCount = 0;
      for (const gap of sortedGaps) {
        if (Math.abs(gap - low) <= Math.abs(gap - high)) {
          lowSum += gap; lowCount += 1;
        } else {
          highSum += gap; highCount += 1;
        }
      }
      if (lowCount) low = lowSum / lowCount;
      if (highCount) high = highSum / highCount;
    }
    if (high < low) [low, high] = [high, low];
    if (high - low >= medianHeight * 0.32 && high >= low * 1.65) {
      splitThreshold = (low + high) / 2;
    }
  }

  const lineSegments = orderedLines.map((line) => {
    const lineWords = line.words.sort((a, b) => a.bbox.x0 - b.bbox.x0);
    const segments = [];
    let current = null;
    for (const word of lineWords) {
      const gap = current ? word.bbox.x0 - current.x1 : 0;
      if (!current || gap >= splitThreshold) {
        current = {
          x0: word.bbox.x0,
          x1: word.bbox.x1,
          words: [word],
          text: word.text.trim()
        };
        segments.push(current);
      } else {
        current.words.push(word);
        current.text += " " + word.text.trim();
        current.x1 = Math.max(current.x1, word.bbox.x1);
      }
    }
    return segments;
  });

  const gutters = [];
  lineSegments.forEach((segments, lineIndex) => {
    for (let index = 1; index < segments.length; index += 1) {
      const left = segments[index - 1];
      const right = segments[index];
      const gap = right.x0 - left.x1;
      if (gap < splitThreshold) continue;
      const center = (left.x1 + right.x0) / 2;
      let cluster = gutters.find((item) =>
        Math.abs(item.x - center) <= Math.max(10, medianHeight * 1.05)
      );
      if (!cluster) {
        cluster = { x: center, count: 0, lineIds: new Set() };
        gutters.push(cluster);
      }
      if (!cluster.lineIds.has(lineIndex)) {
        cluster.lineIds.add(lineIndex);
        cluster.count += 1;
        cluster.x += (center - cluster.x) / cluster.count;
      }
    }
  });

  const minimumSupport = orderedLines.length <= 5
    ? 2
    : Math.max(3, Math.ceil(orderedLines.length * 0.10));
  const boundaries = gutters
    .filter((item) => item.count >= minimumSupport)
    .sort((a, b) => a.x - b.x)
    .filter((item, index, list) =>
      index === 0 || item.x - list[index - 1].x > Math.max(9, medianHeight * 0.7)
    );

  // If no repeated table gutters are visible, retain a clean text-per-line
  // fallback rather than inventing columns from arbitrary word spacing.
  if (!boundaries.length) {
    return lineSegments
      .filter((segments) => segments.length)
      .map((segments) => [segments.map((segment) => segment.text).join(" ")]);
  }

  return lineSegments
    .filter((segments) => segments.length)
    .map((segments) => {
      const cells = Array(boundaries.length + 1).fill("");
      for (const segment of segments) {
        const center = (segment.x0 + segment.x1) / 2;
        let column = 0;
        while (column < boundaries.length && center > boundaries[column].x) column += 1;
        cells[column] = cells[column]
          ? cells[column] + " " + segment.text
          : segment.text;
      }
      return cells.map((cell) => cell.trim());
    })
    .filter((row) => row.some(Boolean));
}

function detectTableGrid(canvas) {
  if (!canvas) return null;
  const width = canvas.width;
  const height = canvas.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const pixels = context.getImageData(0, 0, width, height).data;
  const verticalScores = new Uint32Array(width);
  const horizontalScores = new Uint32Array(height);

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      const offset = rowOffset + x * 4;
      if (pixels[offset] < 40 && pixels[offset + 1] < 40 && pixels[offset + 2] < 40) {
        verticalScores[x] += 1;
        horizontalScores[y] += 1;
      }
    }
  }

  const collectLines = (scores, total, ratio) => {
    const candidates = [];
    for (let index = 0; index < scores.length; index += 1) {
      if (scores[index] / total >= ratio) candidates.push(index);
    }
    if (!candidates.length) return [];
    const groups = [];
    let group = [candidates[0]];
    for (const candidate of candidates.slice(1)) {
      if (candidate - group[group.length - 1] <= 2) group.push(candidate);
      else {
        groups.push(group);
        group = [candidate];
      }
    }
    groups.push(group);
    return groups.map((items) => Math.round(items.reduce((sum, value) => sum + value, 0) / items.length));
  };

  const xLines = collectLines(verticalScores, height, 0.55);
  const yLines = collectLines(horizontalScores, width, 0.65);
  const addEdges = (lines, max, minGap) => {
    const result = [...lines];
    if (!result.length || result[0] > minGap) result.unshift(0);
    if (result[result.length - 1] < max - minGap) result.push(max);
    return result.filter((value, index) => index === 0 || value - result[index - 1] >= minGap);
  };

  const columns = addEdges(xLines, width - 1, Math.max(8, Math.round(width * 0.008)));
  const rows = addEdges(yLines, height - 1, Math.max(8, Math.round(height * 0.006)));
  if (columns.length < 4 || rows.length < 3) return null;

  const widths = columns.slice(1).map((value, index) => value - columns[index]);
  const heights = rows.slice(1).map((value, index) => value - rows[index]);
  if (median(widths) < 20 || median(heights) < 12) return null;
  return { columns, rows };
}

function locateInterval(value, boundaries) {
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    if (value >= boundaries[index] && value < boundaries[index + 1]) return index;
  }
  return value === boundaries[boundaries.length - 1] ? boundaries.length - 2 : -1;
}

function wordsToCellText(words) {
  if (!words.length) return "";
  const sorted = [...words].sort((a, b) => {
    const ay = (a.bbox.y0 + a.bbox.y1) / 2;
    const by = (b.bbox.y0 + b.bbox.y1) / 2;
    return ay - by || a.bbox.x0 - b.bbox.x0;
  });
  const lineTolerance = Math.max(5, median(sorted.map((word) =>
    Math.max(1, word.bbox.y1 - word.bbox.y0)
  )) * 0.65);
  const lines = [];

  for (const word of sorted) {
    const centerY = (word.bbox.y0 + word.bbox.y1) / 2;
    let line = lines.find((entry) => Math.abs(entry.y - centerY) <= lineTolerance);
    if (!line) {
      line = { y: centerY, words: [] };
      lines.push(line);
    }
    line.words.push(word);
    line.y = line.words.reduce((sum, item) =>
      sum + (item.bbox.y0 + item.bbox.y1) / 2, 0
    ) / line.words.length;
  }

  return lines
    .sort((a, b) => a.y - b.y)
    .map((line) => line.words
      .sort((a, b) => a.bbox.x0 - b.bbox.x0)
      .map((word) => word.text.trim())
      .join(" ")
    )
    .join(" ")
    .trim();
}

function tableRowsFromOcr(data, prepared, detectedGrid = null, mode = "table") {
  const words = extractOcrWords(data);
  if (!words.length) {
    return data?.text
      ? data.text.split(/\r?\n/).filter(Boolean).map((line) => [line])
      : [];
  }

  const grid = detectTableGrid(prepared);
  if (!grid) return groupOcrWords(words);

  const rowCount = grid.rows.length - 1;
  const columnCount = grid.columns.length - 1;
  const cells = Array.from({ length: rowCount }, () =>
    Array.from({ length: columnCount }, () => [])
  );
  const outsideWords = [];

  for (const word of words) {
    const centerX = (word.bbox.x0 + word.bbox.x1) / 2;
    const centerY = (word.bbox.y0 + word.bbox.y1) / 2;
    const columnIndex = locateInterval(centerX, grid.columns);
    const rowIndex = locateInterval(centerY, grid.rows);
    if (rowIndex < 0 || columnIndex < 0) {
      outsideWords.push(word);
      continue;
    }
    cells[rowIndex][columnIndex].push(word);
  }

  const rows = cells.map((row) => row.map(wordsToCellText));
  const tableRows = rows.filter((row) => row.some((cell) => cell.length > 0));

  if (mode === "all" && outsideWords.length) {
    const surroundingText = groupOcrWords(outsideWords).map((row) => [row.join(" ")]);
    return [...surroundingText, ...tableRows];
  }
  return tableRows;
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
      onProgress?.((pageNumber - 1) / pdf.numPages, "Scanned page found — running table OCR");
      const canvas = await renderPdfPage(pdf, pageNumber, 2);
      const imageBlob = await saveCanvas(canvas, "image/png");
      const scannedImage = new File([imageBlob], "scanned-page.png", { type: "image/png" });
      const scannedRows = await extractImageTable(scannedImage, language, (progress, message) => {
        if (progress !== null) onProgress?.(((pageNumber - 1) + progress) / pdf.numPages, message);
        else if (message) onProgress?.(null, message);
      }, "table");
      rows.push(...scannedRows);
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

async function processImageToExcel(file, language, onProgress, options = {}) {
  const rows = await extractImageTable(file, language, onProgress, options.mode || "table");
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
    const blob = await processImageToExcel(file, language, onProgress, options);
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
