import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildSliceCommand, captureWindow, cutList, runFfmpeg, sliceOffsetSeconds } from "../src/ffmpeg.mjs";
import { nyLocalToIso } from "../src/time.mjs";

test("17-second capture window is start-1s to end+1s", () => {
  const window = captureWindow("2026-12-27T15:00:00.000Z");
  assert.equal(window.playStart, "2026-12-27T15:00:00.000Z");
  assert.equal(window.playEnd, "2026-12-27T15:00:15.000Z");
  assert.equal(window.captureStart, "2026-12-27T14:59:59.000Z");
  assert.equal(window.captureEnd, "2026-12-27T15:00:16.000Z");
  assert.equal(window.durationSeconds, 17);
});

test("cut list calculates a 17-second window for every ad", () => {
  const cuts = cutList([
    { play_order: 1, order_ref: "PM-1", scheduled_play_at: "2026-12-27T15:00:00.000Z" },
    { play_order: 2, order_ref: "PM-2", scheduled_play_at: "2026-12-27T15:00:15.000Z" },
  ]);
  assert.equal(cuts.length, 2);
  assert.equal(cuts[0].captureStart, "2026-12-27T14:59:59.000Z");
  assert.equal(cuts[1].captureStart, "2026-12-27T15:00:14.000Z");
  assert.equal(cuts[1].durationSeconds, 17);
});

test("New York local play times convert to UTC", () => {
  assert.equal(nyLocalToIso("2026-12-28T20:00"), "2026-12-29T01:00:00.000Z");
});

test("ffmpeg slice command builder targets a 17-second clip", () => {
  const command = buildSliceCommand({
    input: "/tmp/raw.mp4",
    output: "/tmp/clip.mp4",
    startSeconds: 4.5,
    ffmpegPath: "/usr/bin/ffmpeg",
  });
  assert.equal(command.bin, "/usr/bin/ffmpeg");
  assert.deepEqual(command.args.slice(0, 6), ["-y", "-ss", "4.500", "-i", "/tmp/raw.mp4", "-t"]);
  assert.equal(command.args[6], "17");
  assert.equal(sliceOffsetSeconds({ explicitOffset: "2.25" }), 2.25);
});

test("real ffmpeg smoke slice produces a playable 17-second mp4", { skip: !fs.existsSync("/usr/bin/ffmpeg") }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "popmoment-ffmpeg-"));
  const input = path.join(dir, "raw.mp4");
  const output = path.join(dir, "clip.mp4");
  const generated = spawnSync("/usr/bin/ffmpeg", [
    "-y", "-f", "lavfi", "-i", "color=c=teal:s=320x240:d=20",
    "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
    "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", input,
  ], { encoding: "utf8" });
  assert.equal(generated.status, 0, generated.stderr);
  await runFfmpeg(buildSliceCommand({ input, output, startSeconds: 1 }));
  assert.equal(fs.existsSync(output), true);
  const probe = spawnSync("/usr/bin/ffmpeg", ["-i", output], { encoding: "utf8" });
  assert.match(probe.stderr, /Duration: 00:00:1[67]/);
});
