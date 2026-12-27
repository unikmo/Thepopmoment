import { spawn } from "node:child_process";
import { config } from "./config.mjs";

export const AD_SECONDS = 15;
export const CAPTURE_PAD_SECONDS = 1;
export const CAPTURE_SECONDS = AD_SECONDS + CAPTURE_PAD_SECONDS * 2;

export function captureWindow(playStart) {
  const startMs = new Date(playStart).getTime();
  if (!Number.isFinite(startMs)) {
    throw new Error("Invalid play start timestamp");
  }
  const playEndMs = startMs + AD_SECONDS * 1000;
  const captureStartMs = startMs - CAPTURE_PAD_SECONDS * 1000;
  const captureEndMs = playEndMs + CAPTURE_PAD_SECONDS * 1000;
  return {
    playStart: new Date(startMs).toISOString(),
    playEnd: new Date(playEndMs).toISOString(),
    captureStart: new Date(captureStartMs).toISOString(),
    captureEnd: new Date(captureEndMs).toISOString(),
    durationSeconds: CAPTURE_SECONDS,
    adSeconds: AD_SECONDS,
  };
}

export function cutList(items) {
  return items.map((item, index) => ({
    playOrder: item.play_order ?? item.playOrder ?? index + 1,
    bookingId: item.booking_id ?? item.bookingId,
    orderRef: item.order_ref ?? item.orderRef,
    company: item.company,
    scheduledPlayAt: item.scheduled_play_at ?? item.scheduledPlayAt,
    ...captureWindow(item.scheduled_play_at ?? item.scheduledPlayAt),
  }));
}

export function sliceOffsetSeconds({ videoStartedAt, captureStart, explicitOffset }) {
  if (explicitOffset != null && explicitOffset !== "") {
    const value = Number(explicitOffset);
    if (!Number.isFinite(value) || value < 0) throw new Error("Slice offset must be a non-negative number of seconds");
    return value;
  }
  if (!videoStartedAt) throw new Error("Provide a video start time or an explicit in-point");
  const offset = (new Date(captureStart).getTime() - new Date(videoStartedAt).getTime()) / 1000;
  if (!Number.isFinite(offset) || offset < 0) throw new Error("Calculated slice offset is before the start of the raw video");
  return offset;
}

export function buildSliceCommand({ input, output, startSeconds, ffmpegPath = config.ffmpegPath }) {
  const start = Number(startSeconds);
  if (!Number.isFinite(start) || start < 0) throw new Error("Invalid slice start");
  return {
    bin: ffmpegPath,
    args: [
      "-y",
      "-ss",
      start.toFixed(3),
      "-i",
      input,
      "-t",
      String(CAPTURE_SECONDS),
      "-map",
      "0:v:0",
      "-map",
      "0:a:0?",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "20",
      "-c:a",
      "aac",
      "-movflags",
      "+faststart",
      output,
    ],
  };
}

export function runFfmpeg(command, { timeoutMs = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command.bin, command.args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("ffmpeg timed out"));
    }, timeoutMs);
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stderr });
      else reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-800)}`));
    });
  });
}
