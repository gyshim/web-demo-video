
import { spawnSync } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';

export function probeVideo(executable, filename) {
  // FFmpeg prints the input metadata before reporting that no output was specified.
  const result = spawnSync(executable, ['-hide_banner', '-nostdin', '-i', filename], {
    encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  const lines = (result.stderr ?? '').split(/\r?\n/);
  const duration = lines.map(line => line.match(/^\s*Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/)).find(Boolean);
  if (!duration || !lines.some(line => /^\s*Stream #0:\d+.*\bVideo:/i.test(line))) {
    throw new Error('Cannot read the video duration and stream for ' + filename);
  }
  const durationMs = Math.round((Number(duration[1])*3600 + Number(duration[2])*60 + Number(duration[3]))*1000);
  const chapters = [];
  let current;
  for (const line of lines) {
    const chapter = line.match(/^\s*Chapter #0:(\d+): start (-?[\d.]+), end (-?[\d.]+)/);
    if (chapter) {
      current = {
        index: Number(chapter[1]),
        startMs: Math.round(Number(chapter[2])*1000),
        endMs: Math.round(Number(chapter[3])*1000),
      };
      chapters.push(current);
      continue;
    }
    if (/^\s*Stream #/.test(line)) current = undefined;
    const title = current && line.match(/^\s{6,}title\s*:\s*(\S.*?)\s*$/i);
    if (title) current.title = title[1];
  }
  if (!chapters.length) throw new Error('No embedded chapter markers in ' + filename);
  for (let i=0; i<chapters.length; i++) {
    const part = chapters[i];
    const previous = chapters[i-1];
    if (part.startMs < 0 || part.startMs >= part.endMs || part.endMs > durationMs + 45 ||
        (previous && previous.endMs > part.startMs) || !part.title) {
      throw new Error('Invalid or untitled chapter ' + (i+1) + ' in ' + filename);
    }
  }
  // The movie duration in FFmpeg's header is rounded to centiseconds.
  const lastChapterMs = chapters.at(-1).endMs;
  const endMs = Math.abs(durationMs-lastChapterMs)<=5 ? lastChapterMs : Math.max(durationMs,lastChapterMs);
  return {
    durationMs: endMs, chapters,
    videoStreams: lines.filter(line => /^\s*Stream #0:\d+.*\bVideo:/i.test(line)).length,
    audioStreams: lines.filter(line => /^\s*Stream #0:\d+.*\bAudio:/i.test(line)).length,
    subtitleStreams: lines.filter(line => /^\s*Stream #0:\d+.*\bSubtitle:/i.test(line)).length,
    hasAudio: lines.some(line => /^\s*Stream #0:\d+.*\bAudio:/i.test(line)),
  };
}

export async function sha256(filename) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filename)) hash.update(chunk);
  return hash.digest('hex');
}

export function chapterId(videoIndex, chapterIndex) {
  return 'V' + String(videoIndex+1).padStart(2,'0') + '-C' + String(chapterIndex+1).padStart(2,'0');
}
