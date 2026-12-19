// Generate the installed policy from the shared cards and edition model catalog.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const flow=JSON.parse(read('flow.json'));
function save(f,body){
  if(process.argv.includes('--check')){
    if(read(f).replaceAll('\r','')!==body)throw Error('Profile drift: '+f);
  }else fs.writeFileSync(path.join(root,f),body);
}
for(const edition of ['codex','claude','fusion']){
  const base='editions/'+edition+'/profiles/';
  const catalog=JSON.parse(read(base+'catalog.json'));
  const vendor=JSON.parse(read('editions/'+edition+'/vendor/cheapgpt-builders.json'));
  catalog.buildersSource=vendor.source;
  catalog.packageVersion=flow.version;
  for(const [id,m] of Object.entries(catalog.profiles)){
    m.planningMode='CLOOP '+id+'. DIRECT for bounded exact work. COUNCIL for material judgments. Check status before resuming.';
    const launch=edition==='codex'?
      'Use native spawn_agent with model and reasoning_effort, fork_turns none, or the host delegate_task equivalent with an isolated context.':
      'Use a Claude Code session and the native `Agent` tool, never as a fork, with the requested model and effort. '+
      (edition==='fusion'?'The members come from different labs. Use Claude for A. For B confirm Codex is logged in, then run codex exec -m <model> -c model_reasoning_effort=<effort> -s read-only -C "<project>" with the self-contained packet. Use workspace-write only for an assigned Codex builder.':'Use two independent contexts from the same lab.');
    for(const builders of ['none','cheap','cheap-100']){
      const b=m.builders[builders];
      if(b)for(const k of ['dynamic','mechanical']){
        const row=vendor.profiles[builders][k];
        b[k]=row.model+' '+row.effort;
      }
      const [A,B]=m.council.split(' + ');
      const policy=[
        'PROFILE: '+id,'ISSUE_REPO: Lycvrgvs/cLoop','',
        'You are the cLoop root (the c stands for council). Open work replies with cLoop · route · action and reason.',
        'Root preference: '+m.root+'. The active root remains authoritative.',
        'Member A: '+A+'. Member B: '+B+'. '+launch,
        'Require actual separate calls. Never silently substitute a model or effort. Council members are read-only. Only the root writes records.',
        ...(b?['**Builders** (`--builders '+builders+'`) from cheapGPT '+vendor.source.version+': dynamic '+b.dynamic+', mechanical '+b.mechanical+'. Use the respective installed card and native launch method.']:[]),
        '### THE COUNCIL','The root builds unless builders are assigned above.',
        '',read('cards/root.md').trim(),''
      ].join('\n');
      save(base+(b?b.file:m.file),policy);
    }
  }
  save(base+'catalog.json',JSON.stringify(catalog,null,2)+'\n');
}
