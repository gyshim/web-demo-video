
import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rmdir, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { parseArgs } from 'node:util';
import { probeVideo, sha256 } from './chapter-media.mjs';

function runFfmpeg(executable, args) {
  return new Promise((resolve, reject) => {
    const process = spawn(executable, args, {windowsHide:true, stdio:['ignore','ignore','pipe']});
    let stderr = '';
    process.stderr.setEncoding('utf8');
    process.stderr.on('data', chunk => { stderr = (stderr+chunk).slice(-10000); });
    process.on('error', reject);
    process.on('close', code => code === 0 ? resolve() : reject(new Error(stderr || 'FFmpeg exit code '+code)));
  });
}

const seconds = ms => (ms/1000).toFixed(3);
const metaValue = value => value.replace(/[\\=;#]/g, c=>'\\'+c).replace(/[\r\n]/g,' ');

function editPlan(item, media) {
  if (!Array.isArray(item.remove) || !item.remove.length) throw new Error('Empty removal list for '+item.filename);
  const indexes = new Set();
  for (const removed of item.remove) {
    const original = media.chapters[removed.index];
    if (!Number.isInteger(removed.index) || indexes.has(removed.index) || !original ||
        removed.startMs!==original.startMs || removed.endMs!==original.endMs || removed.title!==original.title) {
      throw new Error('Invalid or stale chapter '+removed.id+' in '+item.filename);
    }
    indexes.add(removed.index);
  }
  if (indexes.size === media.chapters.length) throw new Error('The selection removes every chapter of '+item.filename);
  const cuts = [];
  for (const index of [...indexes].sort((a,b)=>a-b)) {
    const chapter=media.chapters[index], previous=cuts.at(-1);
    if (previous && previous.end===chapter.startMs) previous.end=chapter.endMs;
    else cuts.push({start:chapter.startMs,end:chapter.endMs});
  }
  const keep=[];
  let cursor=0;
  for (const cut of cuts) {
    if (cursor<cut.start) keep.push({start:cursor,end:cut.start});
    cursor=cut.end;
  }
  if (cursor<media.durationMs) keep.push({start:cursor,end:media.durationMs});
  const translate = ms => ms-cuts.reduce((lost,cut)=>lost+Math.max(0,Math.min(ms,cut.end)-cut.start),0);
  const chapters=media.chapters.filter((_,index)=>!indexes.has(index)).map(({title,startMs,endMs})=>({
    title,startMs:translate(startMs),endMs:translate(endMs),
  }));
  return {keep,chapters,durationMs:translate(media.durationMs)};
}

async function validateOutput(ffmpeg, output, plan) {
  const actual=probeVideo(ffmpeg, output);
  if (Math.abs(actual.durationMs-plan.durationMs)>130+plan.keep.length*55 ||
      actual.chapters.length!==plan.chapters.length ||
      actual.chapters.some((chapter,i)=>{
        const expected=plan.chapters[i];
        return chapter.title!==expected.title || chapter.startMs!==expected.startMs ||
          Math.abs(chapter.endMs-expected.endMs)> (i===actual.chapters.length-1?45:0);
      })) {
    throw new Error('Revised duration or chapter timeline differs from the edit plan for '+output);
  }
  await runFfmpeg(ffmpeg,['-hide_banner','-nostdin','-v','error','-xerror','-i',output,'-map','0:v:0','-f','null','-']);
}

async function render(ffmpeg, scratch, index, {input,media,plan}) {
  const chain=[], links=[];
  for (const [i,range] of plan.keep.entries()) {
    const from=seconds(range.start), to=seconds(range.end);
    chain.push('[0:v:0]trim=start='+from+':end='+to+',setpts=PTS-STARTPTS[v'+i+']');
    links.push('[v'+i+']');
    if (media.hasAudio) {
      chain.push('[0:a:0]atrim=start='+from+':end='+to+',asetpts=PTS-STARTPTS[a'+i+']');
      links.push('[a'+i+']');
    }
  }
  chain.push(links.join('')+'concat=n='+plan.keep.length+':v=1:a='+(media.hasAudio?'1[v][a]':'0[v]'));
  const filters=path.join(scratch,index+'.filter');
  const metadata=path.join(scratch,index+'.ffmeta');
  const output=path.join(scratch,index+'.mp4');
  await writeFile(filters, chain.join(';\n'));
  await writeFile(metadata, [';FFMETADATA1',...plan.chapters.flatMap(ch=>[
    '[CHAPTER]','TIMEBASE=1/1000','START='+ch.startMs,'END='+ch.endMs,'title='+metaValue(ch.title),
  ])].join('\n')+'\n');
  await runFfmpeg(ffmpeg,[
    '-nostdin','-hide_banner','-v','error','-i',input,'-f','ffmetadata','-i',metadata,
    '-filter_complex_script',filters,'-map','[v]',...(media.hasAudio?['-map','[a]','-c:a','aac']:['-an']),
    '-map_metadata','1','-map_chapters','1','-c:v','libx264','-preset','fast','-crf','18','-pix_fmt','yuv420p',
    '-fps_mode','vfr','-movflags','+faststart',output,
  ]);
  await validateOutput(ffmpeg,output,plan);
  return output;
}

async function main() {
  const {values} = parseArgs({options:{
    selection:{type:'string'}, 'source-dir':{type:'string'}, 'output-dir':{type:'string'}, ffmpeg:{type:'string'},
  }});
  if (!values.selection || !values['source-dir'] || !values['output-dir']) {
    throw new Error('Usage: node remove-chapters.mjs --selection cuts.json --source-dir videos --output-dir revised [--ffmpeg path]');
  }
  const dataset=JSON.parse((await readFile(values.selection,'utf8')).replace(/^\uFEFF/,''));
  if (dataset.format!=='web-demo-chapter-removals/v1' || !Array.isArray(dataset.videos) || !dataset.videos.length) {
    throw new Error('Expected a non-empty exported chapter removal list');
  }
  const ffmpeg=values.ffmpeg ?? 'ffmpeg';
  const outputDir=path.resolve(values['output-dir']);
  const plans=[];
  const names=new Set();
  for (const item of dataset.videos) {
    if (typeof item.filename!=='string' || !/^[^/\\:\u0000]+\.mp4$/i.test(item.filename) ||
        names.has(item.filename.toLowerCase()) || !/^[a-f0-9]{64}$/.test(item.sha256)) {
      throw new Error('Invalid or duplicate source filename or source hash');
    }
    names.add(item.filename.toLowerCase());
    const input=path.resolve(values['source-dir'],item.filename);
    if (await sha256(input)!==item.sha256) throw new Error('The selection refers to a different revision of '+item.filename);
    const media=probeVideo(ffmpeg,input);
    if (media.videoStreams!==1 || media.audioStreams>1 || media.subtitleStreams>0) {
      throw new Error('This helper supports one video track and at most one audio track, with no separate subtitle tracks');
    }
    const output=path.join(outputDir,path.parse(item.filename).name+'_편집본.mp4');
    const exists=await stat(output).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;});
    if (exists) throw new Error('The revised video already exists: '+output);
    plans.push({input,output,media,plan:editPlan(item,media)});
  }
  await mkdir(outputDir,{recursive:true});
  const scratch=await mkdtemp(path.join(tmpdir(),'web-demo-edit-'));
  for (const [index,task] of plans.entries()) task.stage=await render(ffmpeg,scratch,index,task);
  for (const task of plans) {
    await copyFile(task.stage,task.output,constants.COPYFILE_EXCL);
    console.log(task.output+' · '+seconds(task.plan.durationMs)+'s · '+task.plan.chapters.length+' chapters');
  }
  for (const [i,task] of plans.entries()) {
    for (const file of [task.stage,path.join(scratch,i+'.filter'),path.join(scratch,i+'.ffmeta')]) {
      await unlink(file).catch(error=>console.warn('Could not clean up '+file+' ('+error.code+')'));
    }
  }
  await rmdir(scratch).catch(error=>console.warn('Could not clean up '+scratch+' ('+error.code+')'));
}

main().catch(error=>{
  console.error(error.message);
  process.exitCode=1;
});
