
import { parseArgs } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { probeVideo, sha256, chapterId } from './chapter-media.mjs';

function attachCaptions(videos,input) {
  if (input?.format!=='web-demo-caption-index/v1' || !Array.isArray(input.videos) || !input.videos.length) {
    throw new Error('Expected a web-demo-caption-index/v1 subtitle file');
  }
  for (const entry of input.videos) {
    const video = videos.find(v=>v.filename===entry?.filename && v.sha256===entry.sha256);
    if (!video || video.captions) throw new Error('Caption index video does not match a unique input revision: '+entry?.filename);
    if (!Array.isArray(entry.cues)) throw new Error('Missing caption cues: '+video.filename);
    let boundary = 0;
    for (const cue of entry.cues) {
      if (!Number.isInteger(cue?.startMs) || !Number.isInteger(cue.endMs) ||
          cue.startMs<boundary || cue.endMs<=cue.startMs || cue.endMs>video.durationMs ||
          typeof cue.text!=='string' || !cue.text.trim()) {
        throw new Error('Invalid or overlapping caption cue: '+video.filename);
      }
      boundary=cue.endMs;
    }
    video.captions=entry.cues;
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      output: { type:'string' },
      title: { type:'string' },
      ffmpeg: { type:'string' },
      label: { type:'string', multiple:true },
      captions: { type:'string' },
    },
  });
  if (!values.output || positionals.length === 0) {
    throw new Error('Usage: node make-checklist.mjs --output checklist.html [--title title] [--ffmpeg path] [--label label ...] [--captions source.json] -- video.mp4 ...');
  }
  const output = path.resolve(values.output);
  if (path.extname(output).toLowerCase() !== '.html') throw new Error('The output must be an HTML file');
  const filenames = positionals.map(filename => path.resolve(filename));
  if (new Set(filenames.map(file => path.basename(file))).size !== filenames.length) {
    throw new Error('Each video must have a distinct filename so exported cuts can identify its source');
  }
  if (values.label && (values.label.length !== filenames.length || values.label.some(label => !label.trim()))) {
    throw new Error('Pass one non-empty --label per video, in video order');
  }
  const videos = [];
  for (const [index, filename] of filenames.entries()) {
    const media = probeVideo(values.ffmpeg ?? 'ffmpeg', filename);
    const relative = path.relative(path.dirname(output), filename);
    if (path.isAbsolute(relative)) throw new Error('The checklist and videos must be on the same filesystem volume');
    const name = path.basename(filename);
    const label = values.label?.[index]?.trim() ??
      path.parse(name).name.replace(/^\d+[_ -]+/, '').replaceAll('_',' ');
    videos.push({
      filename:name, label, source:'./' + relative.split(path.sep).map(encodeURIComponent).join('/'),
      sha256: await sha256(filename), durationMs:media.durationMs,
      chapters: media.chapters.map((chapter,i) => ({
        id:chapterId(index,i), index:i, title:chapter.title, startMs:chapter.startMs, endMs:chapter.endMs,
      })),
    });
  }
  if (values.captions) {
    const input = JSON.parse((await readFile(values.captions,'utf8')).replace(/^\uFEFF/,''));
    attachCaptions(videos,input);
  }
  const title = values.title ?? '영상 편집 체크리스트';
  const assets = new URL('../assets/', import.meta.url);
  const [template, font, license] = await Promise.all([
    readFile(new URL('checklist.html', assets), 'utf8'),
    readFile(new URL('fonts/PretendardVariable.woff2', assets)),
    readFile(new URL('fonts/OFL.txt', assets), 'utf8'),
  ]);
  const json = JSON.stringify({title, videos}).replaceAll('<', '\\u003c');
  const html = template
    .replace('@@PRETENDARD_DATA@@', () => font.toString('base64'))
    .replace('@@PRETENDARD_LICENSE@@', () => license.replaceAll('&', '&amp;').replaceAll('<', '&lt;'))
    .replace('@@CHAPTER_DATA@@', () => json);
  await writeFile(output, html, {encoding:'utf8', flag:'wx'});
  console.log('Created ' + output + ' with ' + videos.reduce((total,video)=>total+video.chapters.length,0) + ' chapters');
}

main().catch(error => {
  console.error(error.message);
  process.exitCode=1;
});
