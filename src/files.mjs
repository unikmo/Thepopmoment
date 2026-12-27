import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import Busboy from "busboy";
import { config } from "./config.mjs";

const CREATIVE_TYPES = {
  "image/jpeg": { ext: ".jpg", kind: "image", max: () => config.maxCreativeImageBytes },
  "image/png": { ext: ".png", kind: "image", max: () => config.maxCreativeImageBytes },
  "video/mp4": { ext: ".mp4", kind: "video", max: () => config.maxCreativeVideoBytes },
};

const FOOTAGE_TYPES = {
  "video/mp4": { ext: ".mp4" },
  "video/quicktime": { ext: ".mov" },
  "video/webm": { ext: ".webm" },
};

export function ensureDirs() {
  fs.mkdirSync(config.uploadDir, { recursive: true });
  fs.mkdirSync(config.clipsDir, { recursive: true });
}

export function safeJoin(root, name) {
  const resolved = path.resolve(root, name);
  const base = path.resolve(root);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    throw new Error("Invalid path");
  }
  return resolved;
}

function sniff(buffer, fallbackMime) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return "image/png";
  if (buffer.length >= 12 && buffer.toString("ascii", 4, 8) === "ftyp") {
    const brand = buffer.toString("ascii", 8, 12);
    if (brand.startsWith("qt")) return "video/quicktime";
    return "video/mp4";
  }
  if (buffer.length >= 4 && buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) return "video/webm";
  return fallbackMime;
}

export function parseMultipart(req, { maxFileBytes }) {
  return new Promise((resolve, reject) => {
    const busboy = Busboy({
      headers: req.headers,
      limits: { files: 6, fileSize: maxFileBytes, fields: 40 },
    });
    const fields = {};
    const files = [];
    let failed = false;

    busboy.on("field", (name, value) => {
      fields[name] = value;
    });

    busboy.on("file", (name, stream, info) => {
      const chunks = [];
      let size = 0;
      stream.on("data", (chunk) => {
        size += chunk.length;
        chunks.push(chunk);
      });
      stream.on("limit", () => {
        failed = true;
        reject(Object.assign(new Error("File exceeds the allowed size"), { status: 400 }));
      });
      stream.on("end", () => {
        if (!info.filename) return;
        files.push({
          field: name,
          originalName: info.filename,
          mimeType: info.mimeType,
          buffer: Buffer.concat(chunks),
          size,
        });
      });
    });

    busboy.on("error", reject);
    busboy.on("finish", () => {
      if (!failed) resolve({ fields, files });
    });
    req.pipe(busboy);
  });
}

export function saveCreative(file) {
  const mime = sniff(file.buffer, file.mimeType);
  const spec = CREATIVE_TYPES[mime];
  if (!spec) throw Object.assign(new Error("Creative must be a JPG, PNG or MP4 file"), { status: 400 });
  if (file.size > spec.max()) throw Object.assign(new Error("Creative file is too large"), { status: 400 });
  const storedName = `${randomUUID()}${spec.ext}`;
  fs.writeFileSync(safeJoin(config.uploadDir, storedName), file.buffer);
  return {
    originalName: path.basename(file.originalName).slice(0, 180),
    storedName,
    mimeType: mime,
    sizeBytes: file.size,
  };
}

export function saveFootage(file) {
  const mime = sniff(file.buffer, file.mimeType);
  const spec = FOOTAGE_TYPES[mime];
  if (!spec) throw Object.assign(new Error("Footage must be MP4, MOV or WebM"), { status: 400 });
  if (file.size > config.maxFootageBytes) throw Object.assign(new Error("Footage file is too large"), { status: 400 });
  const storedName = `${randomUUID()}${spec.ext}`;
  fs.writeFileSync(safeJoin(config.uploadDir, storedName), file.buffer);
  return {
    originalName: path.basename(file.originalName).slice(0, 180),
    storedName,
    mimeType: mime,
    sizeBytes: file.size,
  };
}

export function crc32(buffer) {
  let crc = ~0;
  for (let i = 0; i < buffer.length; i += 1) {
    crc ^= buffer[i];
    for (let j = 0; j < 8; j += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

export function zipStore(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const localFull = Buffer.concat([local, name, data]);
    locals.push(localFull);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, name]));
    offset += localFull.length;
  }
  const centralDir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDir.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, centralDir, end]);
}
