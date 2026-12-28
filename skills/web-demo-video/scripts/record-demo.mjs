import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, readdir, rmdir, unlink, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as hold } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { createCaptureOverlay } from './capture-overlay.mjs';
import { scrollByWheel, zoomTo } from './walkthrough.mjs';
import { probeVideo, sha256 } from './chapter-media.mjs';

const viewport = { width: 1920, height: 1080 };
const fps = 30;
const exec = promisify(execFile);
const ms = frames => Math.round(frames * 1000 / fps);
const frameAt = time => Math.round(time * fps / 1000);

function escapeMetadata(title) {
  return title.replace(/[\\=;#]/g, '\\$&');
}

async function capture(browser, plan, workDir) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  await page.goto(plan.url);
  // The dedicated page stays open through sign-in and capture. No auth state is exported.
  await plan.waitForLogin?.(page);
  await plan.prepare?.(page);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  let overlay = await createCaptureOverlay(page, { start: plan.start ?? { x: 32, y: 32 } });
  const chapters = [{ title: plan.title.trim(), frame: 0 }];
  const cues = [];
  const frames = [];
  const pending = new Set();
  let activeCue;
  let activeStyle;
  let startedAt;
  let durationMs;
  let captureError;
  let firstFrame;
  const ready = new Promise(resolve => { firstFrame = resolve; });
  const now = () => frameAt(Date.now() - startedAt);

  const session = await page.context().newCDPSession(page);
  let recording = true;
  session.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
    const ack = session.send('Page.screencastFrameAck', { sessionId }).catch(error => {
      if (recording) captureError ??= error;
    });
    if (!recording) return;
    const timestamp = metadata.timestamp === undefined ? Date.now() : metadata.timestamp * 1000;
    const initial = startedAt === undefined;
    if (initial) startedAt = timestamp;
    const at = Math.max(0, Math.round(timestamp - startedAt));
    if (frames.length && frameAt(at) <= frameAt(frames.at(-1).at)) return;
    const name = 'shot-' + frames.length + '.jpg';
    frames.push({ name, at });
    const write = writeFile(path.join(workDir, name), Buffer.from(data, 'base64'))
      .catch(error => { captureError ??= error; });
    pending.add(write);
    await Promise.all([write, ack]);
    pending.delete(write);
    if (initial) firstFrame();
  });
  await session.send('Page.startScreencast', {
    format: 'jpeg', quality: 94, maxWidth: viewport.width, maxHeight: viewport.height, everyNthFrame: 1,
  });

  try {
    await Promise.race([ready, hold(5000, undefined, { ref: false }).then(() => {
      throw new Error('The browser did not provide a first screencast frame');
    })]);
    await plan.record({
      page,
      hold,
      get pointer() { return { ...overlay.position }; },
      chapter(title) {
        const frame = now();
        if (typeof title !== 'string' || !title.trim() || /[\r\n]/.test(title)) {
          throw new Error('Use a non-empty, one-line chapter title');
        }
        if (frame <= chapters.at(-1).frame) throw new Error('Show the current chapter before starting the next one');
        chapters.push({ title: title.trim(), frame });
      },
      async caption(text, style) {
        if (typeof text !== 'string') throw new Error('Use a string for a caption');
        await overlay.setCaption(text, style);
        const frame = now();
        if (activeCue && activeCue.frame < frame) cues.push({ ...activeCue, end: frame });
        activeCue = text.trim() ? { text, frame } : undefined;
        activeStyle = style;
      },
      async click(locator, options) { await overlay.click(locator, options); },
      async moveTo(point) { await overlay.moveTo(point); },
      async type(locator, text, { delayMs = 65 } = {}) {
        if (!Number.isFinite(delayMs) || delayMs < 0) throw new RangeError('Invalid typing delay');
        await overlay.click(locator);
        await page.keyboard.press('ControlOrMeta+a');
        await page.keyboard.press('Backspace');
        for (const { segment } of new Intl.Segmenter().segment(text)) {
          await page.keyboard.insertText(segment);
          await hold(delayMs);
        }
      },
      async scroll(distance) { await scrollByWheel(page, distance); },
      async zoomTo(locator, options) { await zoomTo(page, overlay, locator, options); },
      async raise() { await overlay.raise(); },
      async restoreOverlay() {
        overlay = await createCaptureOverlay(page, { start: overlay.position });
        if (activeCue) await overlay.setCaption(activeCue.text, activeStyle);
      },
    });
    await hold(650);
    durationMs = Math.round(Date.now() - startedAt);
    if (activeCue) cues.push(activeCue);
  } finally {
    recording = false;
    await session.send('Page.stopScreencast');
    await Promise.all(pending);
  }
  if (captureError) throw captureError;
  const endMs = Math.max(durationMs, frames.at(-1).at + 1);
  const concat = ['ffconcat version 1.0'];
  for (const [i, frame] of frames.entries()) {
    const next = frames[i + 1]?.at ?? endMs;
    concat.push('file ' + frame.name, 'option framerate 1000', 'duration ' + ((next - frame.at) / 1000).toFixed(3));
  }
  concat.push('file ' + frames.at(-1).name, 'option framerate 1000');
  await writeFile(path.join(workDir, 'frames.ffconcat'), concat.join('\n') + '\n');
  return { chapters, cues, endMs };
}

async function encode(ffmpeg, cwd, { chapters, cues, endMs }) {
  const run = args => exec(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args], {
    cwd, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
  });
  const { stdout } = await run([
    '-f', 'concat', '-safe', '0', '-i', 'frames.ffconcat', '-map', '0:v:0', '-an',
    '-t', (endMs / 1000).toFixed(3),
    '-vf', 'fps=30,scale=in_range=pc:out_range=tv,setsar=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-color_range', 'tv',
    '-preset', 'veryfast', '-crf', '18', '-threads', '4', '-progress', 'pipe:1', 'video.mp4',
  ]);
  const frames = Number([...stdout.matchAll(/^frame=(\d+)/gm)].at(-1)?.[1]);
  if (!(frames > chapters.at(-1).frame)) throw new Error('The recording ended before its last chapter');
  const boundaries = [...chapters.map(chapter => chapter.frame), frames];
  const metadata = [';FFMETADATA1'];
  for (const [i, chapter] of chapters.entries()) {
    metadata.push('[CHAPTER]', 'TIMEBASE=1/1000', 'START=' + ms(boundaries[i]),
      'END=' + ms(boundaries[i + 1]), 'title=' + escapeMetadata(chapter.title));
  }
  await writeFile(path.join(cwd, 'chapters.ffmeta'), metadata.join('\n') + '\n');
  await run(['-i', 'video.mp4', '-f', 'ffmetadata', '-i', 'chapters.ffmeta', '-map', '0:v:0',
    '-map_metadata', '1', '-map_chapters', '1', '-c', 'copy', '-movflags', '+faststart', 'final.mp4']);
  await run(['-xerror', '-i', 'final.mp4', '-f', 'null', '-']);
  const result = path.join(cwd, 'final.mp4');
  const media = probeVideo(ffmpeg, result);
  if (media.chapters.length !== chapters.length || media.hasAudio) throw new Error('Unexpected MP4 streams or chapters');
  const captionIndex = cues.flatMap(({ text, frame, end }) => {
    const startMs = ms(frame);
    const endMs = end === undefined ? media.durationMs : Math.min(ms(end), media.durationMs);
    return endMs > startMs ? [{ startMs, endMs, text }] : [];
  });
  return { result, captionIndex, durationMs: media.durationMs };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ffmpeg: { type: 'string' },
      playwright: { type: 'string' },
      'browser-executable': { type: 'string' },
      captions: { type: 'string' },
    },
  });
  if (positionals.length !== 2 || path.extname(positionals[1]).toLowerCase() !== '.mp4') {
    throw new Error('Usage: node record-demo.mjs plan.mjs output.mp4 [--ffmpeg path] [--playwright path] [--browser-executable path] [--captions source.json]');
  }
  const planPath = path.resolve(positionals[0]);
  const output = path.resolve(positionals[1]);
  const plan = (await import(pathToFileURL(planPath))).default;
  if (!plan || typeof plan.title !== 'string' || !plan.title.trim() || /[\r\n]/.test(plan.title) ||
      typeof plan.url !== 'string' || typeof plan.record !== 'function' ||
      (plan.waitForLogin !== undefined && typeof plan.waitForLogin !== 'function')) {
    throw new Error('The plan must export a URL, a one-line title, and an async record function');
  }
  const ffmpeg = values.ffmpeg ? path.resolve(values.ffmpeg) : 'ffmpeg';
  const captionsOutput = values.captions && path.resolve(values.captions);
  if (captionsOutput && path.extname(captionsOutput).toLowerCase() !== '.json') {
    throw new Error('The caption index must be a JSON file');
  }
  for (const target of [output, captionsOutput].filter(Boolean)) {
    const existing = await lstat(target).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (existing) throw new Error('Choose a new output path: ' + target);
    await mkdir(path.dirname(target), { recursive: true });
  }
  const requireFromPlan = createRequire(pathToFileURL(planPath));
  const { chromium } = requireFromPlan(values.playwright ? path.resolve(values.playwright) : 'playwright');
  const workDir = await mkdtemp(path.join(tmpdir(), 'web-demo-record-'));
  try {
    const browser = await chromium.launch({
      executablePath: values['browser-executable'], headless: !plan.waitForLogin,
    });
    let timeline;
    try {
      timeline = await capture(browser, plan, workDir);
    } finally {
      await browser.close();
    }
    const { result, captionIndex, durationMs } = await encode(ffmpeg, workDir, timeline);
    await copyFile(result, output, constants.COPYFILE_EXCL);
    if (captionsOutput) {
      const videos = [{ filename: path.basename(output), sha256: await sha256(output), cues: captionIndex }];
      await writeFile(captionsOutput, JSON.stringify({ format: 'web-demo-caption-index/v1', videos }, null, 2) + '\n',
        { encoding: 'utf8', flag: 'wx' });
    }
    console.log('Created ' + output + ' (' + durationMs + ' ms, ' + timeline.chapters.length + ' chapters)');
  } finally {
    for (const file of await readdir(workDir)) await unlink(path.join(workDir, file));
    await rmdir(workDir);
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
