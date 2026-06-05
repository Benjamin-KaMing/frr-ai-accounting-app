import { readFile } from "node:fs/promises";
import { inflateRawSync, inflateSync } from "node:zlib";

const TEXT_LIMIT = 12000;

export async function extractDocumentText(storagePath: string, mimeType: string) {
  const lowerPath = storagePath.toLowerCase();

  if (mimeType === "application/pdf" || lowerPath.endsWith(".pdf")) {
    const text = extractPdfText(await readFile(storagePath));
    return text || "PDF uploaded, but no embedded text was found. This may be a scanned PDF and needs OCR or image rendering.";
  }

  if (mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || lowerPath.endsWith(".docx")) {
    const text = extractDocxText(await readFile(storagePath));
    return text || "DOCX uploaded, but no readable document text was found.";
  }

  if (mimeType.startsWith("text/") || lowerPath.endsWith(".txt") || lowerPath.endsWith(".csv")) {
    return (await readFile(storagePath, "utf8")).slice(0, TEXT_LIMIT);
  }

  return "";
}

function extractDocxText(bytes: Buffer) {
  const parts = readZipXmlParts(bytes, (name) => /^word\/(document|header\d*|footer\d*|comments)\.xml$/.test(name));
  return parts.map(xmlToText).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, TEXT_LIMIT);
}

function readZipXmlParts(bytes: Buffer, shouldRead: (name: string) => boolean) {
  const entries: string[] = [];
  const centralDirOffset = findCentralDirectoryOffset(bytes);
  if (centralDirOffset === null) return entries;

  let cursor = centralDirOffset;
  while (cursor < bytes.length && bytes.readUInt32LE(cursor) === 0x02014b50) {
    const method = bytes.readUInt16LE(cursor + 10);
    const compressedSize = bytes.readUInt32LE(cursor + 20);
    const fileNameLength = bytes.readUInt16LE(cursor + 28);
    const extraLength = bytes.readUInt16LE(cursor + 30);
    const commentLength = bytes.readUInt16LE(cursor + 32);
    const localHeaderOffset = bytes.readUInt32LE(cursor + 42);
    const name = bytes.toString("utf8", cursor + 46, cursor + 46 + fileNameLength);

    if (shouldRead(name)) {
      const localNameLength = bytes.readUInt16LE(localHeaderOffset + 26);
      const localExtraLength = bytes.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
      const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
      entries.push(unzipEntry(compressed, method).toString("utf8"));
    }

    cursor += 46 + fileNameLength + extraLength + commentLength;
  }

  return entries;
}

function findCentralDirectoryOffset(bytes: Buffer) {
  for (let cursor = bytes.length - 22; cursor >= Math.max(0, bytes.length - 66000); cursor -= 1) {
    if (bytes.readUInt32LE(cursor) === 0x06054b50) return bytes.readUInt32LE(cursor + 16);
  }
  return null;
}

function unzipEntry(bytes: Buffer, method: number) {
  if (method === 0) return bytes;
  if (method === 8) return inflateRawSync(bytes);
  return Buffer.alloc(0);
}

function xmlToText(xml: string) {
  return decodeXmlEntities(
    xml
      .replace(/<w:tab\/>/g, "\t")
      .replace(/<\/w:tc>/g, "\t")
      .replace(/<\/w:p>|<\/w:tr>/g, "\n")
      .replace(/<[^>]+>/g, "")
  )
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function extractPdfText(bytes: Buffer) {
  const raw = bytes.toString("latin1");
  const chunks = [raw, ...inflatePdfStreams(raw)];
  const text = chunks.flatMap(extractPdfTextOperations).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return text.slice(0, TEXT_LIMIT);
}

function inflatePdfStreams(raw: string) {
  const streams: string[] = [];
  const streamPattern = /<<(?:.|\n|\r)*?\/FlateDecode(?:.|\n|\r)*?>>\s*stream\r?\n?([\s\S]*?)\r?\n?endstream/g;
  let match: RegExpExecArray | null;

  while ((match = streamPattern.exec(raw))) {
    const streamBytes = Buffer.from(match[1], "latin1");
    try {
      streams.push(inflateSync(streamBytes).toString("latin1"));
    } catch {
      try {
        streams.push(inflateRawSync(streamBytes).toString("latin1"));
      } catch {
        // Ignore compressed streams that are image data or use unsupported filters.
      }
    }
  }

  return streams;
}

function extractPdfTextOperations(content: string) {
  const lines: string[] = [];
  const tjPattern = /\((?:\\.|[^\\)])*\)\s*Tj/g;
  const arrayPattern = /\[((?:.|\n|\r)*?)\]\s*TJ/g;
  const hexPattern = /<([0-9a-fA-F\s]+)>\s*Tj/g;
  let match: RegExpExecArray | null;

  while ((match = tjPattern.exec(content))) {
    lines.push(decodePdfString(match[0].replace(/\s*Tj$/, "")));
  }

  while ((match = arrayPattern.exec(content))) {
    const itemText = Array.from(match[1].matchAll(/\((?:\\.|[^\\)])*\)|<([0-9a-fA-F\s]+)>/g))
      .map((item) => (item[1] ? decodePdfHexString(item[1]) : decodePdfString(item[0])))
      .join("");
    if (itemText.trim()) lines.push(itemText);
  }

  while ((match = hexPattern.exec(content))) {
    lines.push(decodePdfHexString(match[1]));
  }

  return lines
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 1);
}

function decodePdfString(value: string) {
  const body = value.replace(/^\(/, "").replace(/\)$/, "");
  return body.replace(/\\([nrtbf()\\])/g, (_, escaped: string) => {
    const map: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "(": "(", ")": ")", "\\": "\\" };
    return map[escaped] ?? escaped;
  });
}

function decodePdfHexString(value: string) {
  const clean = value.replace(/\s+/g, "");
  if (!clean) return "";
  const bytes = Buffer.from(clean.length % 2 === 0 ? clean : `${clean}0`, "hex");
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let text = "";
    for (let index = 2; index + 1 < bytes.length; index += 2) text += String.fromCharCode(bytes.readUInt16BE(index));
    return text;
  }
  return bytes.toString("latin1");
}

function decodeXmlEntities(value: string) {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}
