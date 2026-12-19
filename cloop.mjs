#!/usr/bin/env node
import fs from 'node:fs';
import {createHash, randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const read = p => fs.readFileSync(p,'utf8').replace(/^\uFEFF/,'');
const local = p => new URL(p, import.meta.url);
const flow = JSON.parse(read(local('flow.json')));
const [cmd='status', ...args] = process.argv.slice(2);
const [a,b,c,d] = args;
const dir='cloop', file=dir+'/state.json', log=dir+'/events.jsonl';
const print = value => console.log(JSON.stringify(value));
const check = (ok,why) => { if (!ok) throw Error(why); };
const text = x => typeof x==='string' && x.trim().length>0;
const input = x => x==='-' ? read(0) : x?.startsWith('@') ? read(x.slice(1)) : x;
const json = x => JSON.parse(input(x));
const seats=['A','B'];
const card = name => read(local('cards/'+name+'.md'));
const help = {
  input:"Use '@cloop/file.json' or - for stdin. Keep evidence under cloop/.",
  start:['turn "exact user message"','init DIRECT|COUNCIL "goal" [--source FILE]','escalate "reason"'],
  council:['ask plan|explore "question"','packet A|B','answer TOKEN A|B ACTOR JSON','compare','decide "choice and evidence"'],
  proposal:{answer:'proposal',basis:'source and decisive observation'},
  rubric:"rubric '@cloop/rubric.json' — array of {id,property,source,priority:CORE|NON-CORE,kind:DETERMINISTIC|HYBRID|JUDGMENT,input,proof,integrated:boolean}",
  work:['build ACTOR "changes"','run ID[,ID...] -- executable args... (emit raw observations for every listed ID)','ask review','ask narrow ID "precise distinguishing question"'],
  verdict:[{id:'ID',status:'MET|NOT_MET|UNVERIFIED',basis:'specific evidence',case:'required for NOT_MET'}],
  recovery:['probe ID -- executable args...','note "reason"','correct "reason"','stop "reason"'],
  finish:['verify','accept "exact later reply"','status','report','audit'],
  issue:{when:'only after the task is DONE or STOPPED, when the owner asks to report a problem met; only a transferable cLoop workflow failure is reported, never a product-only defect',
    steps:['issue draft (lists citable record events and the finding schema)','issue draft @cloop/issue/finding.json (transferable false ends reporting)','issue preview','issue consent "exact owner reply" | issue decline "exact owner reply"','issue submit'],
    sink:'.cloop/report-sink.json {"command":[argv],"preview":[optional argv],"consent":"optional path"}; without it nothing leaves the project'}
};

// Include untracked inputs. State and tool files are outside the candidate.
function revision(){
  const h=createHash('sha256');
  function visit(p){
    for(const name of fs.readdirSync(p).sort()){
      if(['.git','node_modules'].includes(name) || (p==='.' && ['cloop','.cloop'].includes(name))) continue;
      const f=p+'/'+name, st=fs.lstatSync(f);
      if(st.isDirectory()) visit(f);
      else {
        check(st.isFile()||st.isSymbolicLink(),'Unsupported candidate path '+f);
        const data=st.isSymbolicLink()?fs.readlinkSync(f):fs.readFileSync(f);
        h.update(JSON.stringify([f,st.mode,Buffer.byteLength(data)])).update(data);
      }
    }
  }
  visit('.');
  return h.digest('hex');
}
let s,rev,locked=false;
const event={time:new Date().toISOString(),command:cmd,args};
function move(next){
  check(flow.states[s.state]?.includes(next),'Invalid transition from '+s.state+' to '+next);
  s.state=next;
}
function current(id){
  const r=s.runs?.[id];
  return r?.revision===rev && r.after===rev ? r : null;
}
function outcomes(){
  return (s.rubric||[]).map(i=>({...i,status:current(i.id)?.status||'UNVERIFIED'}));
}
const open = () => outcomes().filter(i=>i.status!=='MET');
const readyForReview = i => i.kind!=='DETERMINISTIC' && current(i.id)?.ready && !current(i.id).review;
function status(){
  let next={BRIEF:'rubric',PLAN:s.plan?'rubric':'ask plan',ACCEPT:s.verified===rev?'accept':'correct',DONE:null,STOPPED:null}[s.state];
  if(s.state==='LOOP'){
    const due=open();
    next=s.built!==rev?'build':!due.length?'verify':
      due.some(i=>i.status==='NOT_MET')?'diagnose':
      due.some(i=>!current(i.id)?.ready)?'run':
      due.some(readyForReview)?'ask review':'probe or narrow';
  }
  const p=s.pending;
  // Proposal pairs (plan, explore) close with decide; verdict pairs (review, narrow) with compare.
  if(p) next=p.rev!==rev?'invalidate':seats.every(k=>p.answers[k])?(p.items.length?'compare':'decide'):'packet or answer';
  // COUNCIL builders wait for a recorded plan decision, a frozen rubric (LOOP) and no open pair.
  const buildReady=s.route==='COUNCIL'?s.state==='LOOP'&&!!s.plan?.decision&&!p:undefined;
  return {version:flow.version,task:s.task,route:s.route,state:s.state,goal:s.goal,revision:rev,
    next:next??null,buildReady,afterRubric:next==='rubric'&&s.route==='COUNCIL'?'LOOP: ask explore if alternatives need a comparison, otherwise build':undefined,
    open:open().map(i=>i.id),outcomes:outcomes(),turn:s.turn,lastHook:s.lastHook,
    pending:s.pending && {phase:s.pending.phase,token:s.pending.token,packets:s.pending.packets,received:Object.keys(s.pending.answers)},
    actors:s.actors,reason:s.stop};
}
function ask(){
  check(flow.phases.includes(a),'Unknown phase');
  const required=a==='plan'?'PLAN':'LOOP';
  if(s.state!==required)throw Error('Next: '+(status().next??s.state)+'. ask '+a+' requires '+required);
  check(s.route==='COUNCIL','Use escalate with the reason for council work');
  let question=b,items=[];
  if(a==='review'){
    items=open().filter(readyForReview);
    check(items.length && s.built===rev,'No review ready. Check status.next and run the missing evidence for: '+open().filter(i=>i.kind!=='DETERMINISTIC'&&!current(i.id)?.ready).map(i=>i.id).join(',')+'. Use run ID[,ID...] -- executable args...');
    question='Which criteria hold on the observed result?';
  }else if(a==='narrow'){
    const r=current(b);
    check(r?.review && r.status==='UNVERIFIED','Narrow only an unresolved reviewed criterion');
    question=c;
    check(text(question) && !r.questions.includes(question.trim().toLowerCase()),'Need a new distinguishing question');
    r.questions.push(question.trim().toLowerCase());
    items=open().filter(i=>i.id===b);
  }
  check(text(question),'Give a consequential question');
  const packet=items.map(i=>{
    const {command,stdout,stderr,probe}=current(i.id);
    return {...i,command,stdout,stderr,probe};
  });
  s.pending={phase:a,question,items:packet,rev,token:randomUUID(),answers:{}};
  const folder=dir+'/packets/'+s.pending.token;
  fs.mkdirSync(folder,{recursive:true});
  const packets={},hashes={};
  for(const seat of seats){
    const body=JSON.stringify(getPacket(seat),null,2)+'\n';
    packets[seat]=folder+'/'+seat+'.json';
    hashes[seat]=digest(body);
    fs.writeFileSync(packets[seat],body,{flag:'wx'});
  }
  Object.assign(s.pending,{packets,hashes});
  Object.assign(event,{question,packets,hashes});

}
const digest=body=>createHash('sha256').update(body).digest('hex');
function intact(p,seat){
  const file=p.packets?.[seat];
  return !!file && fs.existsSync(file) && digest(fs.readFileSync(file))===p.hashes[seat];
}
function getPacket(seat=a){
  const p=s.pending;
  check(p && seats.includes(seat) && p.rev===rev,'Need current council request and seat A or B');
  const judging=p.items.length>0;
  return {seat,token:p.token,phase:p.phase,goal:s.goal,source:s.source,question:p.question,
    role:card(judging?'judge':'member'),revision:p.rev,items:judging?p.items:s.rubric,
    perspective:seat==='A'?'Read from the intended user outcome. Seek a plausible missed obligation.':
      'Apply the engineering perspective of rigorous maintainers such as Linus Torvalds. Look for broken invariants, needless complexity and real boundary failures. Do not imitate a person or add requirements.'};
}
function answer(){
  const p=s.pending;
  check(p && p.rev===rev && p.token===a,'Stale or missing request');
  check(seats.includes(b) && !p.answers[b] && text(c),'Need one actor for an unanswered seat');
  check(intact(p,b),'Packet missing or altered. Invalidate and request a fresh pair.');
  event.packetHash=p.hashes[b];
  const actor=c.trim().toLowerCase();
  const prior=p.phase==='narrow'?current(p.items[0].id).review.actors[b]:null;
  check(!s.actors.includes(actor)||actor===prior,'Require independent actor');
  check(!Object.values(p.answers).some(x=>x.actor===actor),'Seats must differ');
  const result=json(d);
  if(p.items.length){
    const ids=new Set(p.items.map(i=>i.id));
    check(Array.isArray(result) && result.every(v=>ids.delete(v.id) && text(v.basis) &&
      ['MET','NOT_MET','UNVERIFIED'].includes(v.status) && (v.status!=='NOT_MET'||text(v.case))) && !ids.size,
      'Cover exactly the requested IDs with evidence and a case for each violation');
  }else check(text(result.answer)&&text(result.basis),'Need answer and basis');
  p.answers[b]={actor,result};
  if(!s.actors.includes(actor))s.actors.push(actor);
  event.submission={seat:b,actor,result};
}
function compare(){
  const p=s.pending;
  check(p && p.rev===rev && seats.every(k=>p.answers[k]),'Need both current answers');
  if(!p.items.length){
    check(cmd==='decide' && text(a),'Compare both proposals and record decide with evidence');
    s[p.phase]={...p,decision:a};
    if(p.phase==='plan') {s.rubric=[];s.runs={};s.built=null;s.explore=null;}
  }else{
    check(cmd==='compare','Use compare for verdicts');
    for(const i of p.items){
      const r=current(i.id);
      const pair=seats.map(k=>p.answers[k].result.find(x=>x.id===i.id));
      const actors=Object.fromEntries(seats.map(k=>[k,p.answers[k].actor]));
      r.review={pair,actors};
      // A disputed or unobserved allegation cannot grant credit.
      r.status=pair.every(v=>v.status==='MET')?'MET':
        pair.every(v=>v.status==='NOT_MET')?'NOT_MET':'UNVERIFIED';
    }
  }
  event.comparison=p;s.pending=null;
}
function run(){
  const ids=(a||'').split(',');
  const items=ids.map(id=>s.rubric.find(i=>i.id===id));
  check(items.every(Boolean) && ids.length===new Set(ids).size && (cmd!=='probe'||ids.length===1) &&
    b==='--' && text(c) && s.built===rev,'Need current build and distinct rubric IDs: run ID[,ID...] -- executable args...');
  event.ids=ids;
  const prior=current(a);
  if(cmd==='probe') check(prior?.review && prior.status!=='MET','Need open reviewed claim');
  const res=spawnSync(c,args.slice(3),{encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});
  const after=revision(), {stdout,stderr,status:exit}=res;
  const valid=after===rev && !res.error && exit!==null;
  const ready=valid && exit===0 && text((stdout||'')+(stderr||''));
  event.run={command:args.slice(2),revision:rev,after,stdout,stderr,exit,error:res.error?.message,ready};
  if(cmd==='probe'){
    prior.probe=event.run;
    prior.status=valid && exit!==0?'NOT_MET':'UNVERIFIED';
  }else{
    for(const item of items){
      // A failed combined command does not identify which property failed.
      let status='UNVERIFIED';
      if(valid && exit!==0 && items.length===1) status='NOT_MET';
      if(ready && item.kind==='DETERMINISTIC') status='MET';
      s.runs[item.id]={...event.run,status,questions:[]};
    }
  }
  if(!ready) process.exitCode=1;
  rev=after;
}
// Issue reports, only after the task is resolved (DONE or STOPPED) and only for a transferable cLoop workflow failure,
// never for the product defect the task fixed. issue draft lists this task's citable record events; the root states
// its judgment in a finding that cites them, and issue draft @finding.json renders the only report issue preview
// accepts. preview stores the exact bytes with their sha256 after a redaction scan; consent or decline quotes the
// owner's new turn and binds to that sha256; submit sends those bytes once to the sink configured in
// .cloop/report-sink.json. Without that file nothing leaves the project: the owner files the approved report.
const ISSUE_DIR=dir+'/issue', SINK='.cloop/report-sink.json';
const LEAKS=[
  ['absolute path',/(?:\b[A-Za-z]:[\\/](?:Users|home|Documents)|\/(?:Users|home)\/)[^\s'"`)]+/g],
  ['email address',/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g],
  ['credential',/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|xox[abp]-[\w-]{10,})\b|-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ['secret assignment',/\b(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*\S{6,}/gi],
];
// Beyond what a sink checks: this machine's project, home and temp folders in native, slash and MSYS (/c/...) form,
// and other absolute system paths.
const localRoots=()=>[...new Set([process.cwd(),os.homedir(),os.tmpdir()].filter(p=>p&&p.length>3)
  .flatMap(p=>{const slash=p.replaceAll('\\','/');return [p,slash,slash.replace(/^([A-Za-z]):/,(_,d)=>'/'+d.toLowerCase())];}))].sort((x,y)=>y.length-x.length);
const SYSTEM_PATH=/(?<![\w.~-])\/(?:tmp|var|private|opt|mnt|srv|root|[a-z])\/[^\s'"`)]+/g;
function leaks(body){
  const found=[];
  for(const [kind,re] of LEAKS)for(const m of body.matchAll(re))found.push({kind,at:m.index,sample:m[0].slice(0,6)+'…'});
  for(const root of localRoots()){const at=body.indexOf(root);if(at>=0)found.push({kind:'local path',at,sample:root.slice(0,6)+'…'});}
  for(const m of body.matchAll(SYSTEM_PATH))found.push({kind:'local path',at:m.index,sample:m[0].slice(0,6)+'…'});
  return found;
}
function redact(value,max=240){
  let out=String(value??'');
  for(const root of localRoots())out=out.split(root).join('<project>');
  for(const [kind,re] of LEAKS)out=out.replace(re,'<'+kind+'>');
  out=out.replace(SYSTEM_PATH,'<path>').replace(/\s+/g,' ').trim();
  return out.length>max?out.slice(0,max)+'…':out;
}
function insideProject(rel){
  const full=path.resolve(rel),root=path.resolve('.');
  check(full.startsWith(root+path.sep),SINK+' may only name paths inside the project: '+rel);
}
function sinkConfig(){
  if(!fs.existsSync(SINK))return null;
  let cfg;
  try{cfg=JSON.parse(read(SINK));}catch(e){throw Error(SINK+' is not valid JSON: '+e.message);}
  const argv=x=>Array.isArray(x)&&x.length>0&&x.every(text);
  check(argv(cfg?.command),SINK+': command must be a nonempty argument array; the report goes to its stdin');
  check(cfg.preview===undefined||argv(cfg.preview),SINK+': preview must be an argument array');
  const i=cfg.command.indexOf('--consent');
  const consent=cfg.consent??(i>=0?cfg.command[i+1]:null);
  if(consent)insideProject(consent);
  return {command:cfg.command,preview:cfg.preview??null,consent};
}
const taskEvents=()=>fs.existsSync(log)?read(log).split('\n').filter(Boolean).map(l=>JSON.parse(l)).filter(e=>e.task===s.task):[];
const firstLine=v=>redact(String(v??'').split('\n').map(x=>x.trim()).find(Boolean)??'',200);
const shown=argv=>redact((argv||[]).map(x=>/[\\/]/.test(x)&&path.isAbsolute(x)?path.basename(x):x).join(' '),160);
// The citable events: refusals, failed runs and probes, council verdicts that found a violation or split, the root's
// recoveries, and the owner's turns during the work. Turns after the task closed (asking for this report, consenting)
// are not part of the problem, and neither is the acceptance.
function evidenceEvents(){
  const list=[];
  let closed=false;
  taskEvents().forEach((e,i)=>{
    const n=i+1,at=(e.time||'').slice(11,19),put=line=>list.push({n,line:at+' '+line});
    if(e.command!=='issue'){
      if(e.refusal)put('the engine refused `'+e.command+'`: '+redact(e.refusal,200));
      else if(e.command==='turn'&&!closed&&e.prompt!==s.acceptance)put('owner turn: "'+redact(e.prompt,200)+'"');
      else if(e.run&&(e.run.exit!==0||e.run.error||!e.run.ready))
        put(e.command+' '+(e.ids||[e.args?.[0]]).join(',')+' `'+shown(e.run.command)+'` '+(e.run.error?'failed to run: '+redact(e.run.error,160):
          e.run.after!==e.run.revision?'changed the candidate while it ran':e.run.exit!==0?'exited '+e.run.exit+': '+firstLine(e.run.stderr||e.run.stdout):'produced no output'));
      else if(e.command==='compare'&&e.comparison?.items?.length){
        const seat=k=>e.comparison.answers?.[k]?.result||[];
        const found=e.comparison.items.map(item=>seats.map(k=>[k,seat(k).find(v=>v?.id===item.id)])).filter(pair=>
          pair.some(([,v])=>v?.status==='NOT_MET')||new Set(pair.map(([,v])=>v?.status)).size>1);
        if(found.length)put('council '+e.comparison.phase+': '+found.map(pair=>pair[0][1]?.id+' '+pair.map(([k,v])=>k+' '+v?.status+
          (v?.status==='NOT_MET'?' ('+redact(v.case,120)+')':'')).join(', ')).join('; '));
      }
      else if(['correct','escalate','invalidate','stop'].includes(e.command))put(e.command+' by the root: '+redact(e.args.join(' '),200));
    }
    if(['DONE','STOPPED'].includes(e.after)&&!e.refusal)closed=true;
  });
  return list;
}
const FINDING={transferable:'true only for a cLoop workflow failure that would recur in another project; false for a product-only defect',
  judgment:'why it transfers to other projects, or why it is product-only',title:'one line naming the workflow failure',
  goal:'what the workflow step was meant to achieve, stated without this project',evidence:['numbers of the listed record events that show it'],
  sequence:[{action:'what was done, in reproducible terms',expected:'what the workflow should have done',observed:'what it did'}],
  cause:{supported:'the earliest cause the cited events support',evidence:['subset of evidence'],uncertainty:'what the record leaves open, or none'},
  remedy:{change:'the step, change or workaround that worked',proof:'the observation showing it worked'},
  condition:'the general condition under which it recurs',regression:{check:'a check that tells the defect apart from its fix',before:'its result with the defect',after:'its result once fixed'},
  attribution:{owner:'what the owner discovered or decided',agents:'what the root, council members and builders did'}};
// The installation the report names. A public profile is named only while the installed policy block is the one the
// installer recorded. A block changed afterwards (a local trial override, a hand edit) is reported as a local policy,
// so a report never credits a local trial to a public profile.
const MANAGED=['<!-- cloop:managed:start -->','<!-- cloop:managed:end -->'];
function installed(){
  let st;
  try{st=JSON.parse(read('.cloop/state.json'));}catch{return 'no recorded installation (edition and profile unknown)';}
  // state.edition from 1.5.2; an older state is read from its install (fusion was called exp before 1.5.2).
  const edition=st.edition?(st.edition==='exp'?'fusion':st.edition):st.instructionFile==='AGENTS.md'?'codex':st.codexPermission||/\+ gpt-/.test(st.council||'')?'fusion':'claude';
  const builders=!st.builders||st.builders==='none'?'the root builds':st.builders+' builders from cheapGPT '+(st.buildersSource?.version||'unknown');
  let block=null;
  try{
    const body=read(st.instructionFile||'CLAUDE.md'),start=body.indexOf(MANAGED[0]),end=body.indexOf(MANAGED[1]);
    if(start>=0&&end>start){
      let stop=end+MANAGED[1].length;
      if(body[stop]==='\r')stop++;
      if(body[stop]==='\n')stop++;
      block=body.slice(start,stop);
    }
  }catch{}
  const pub=!!block&&[block,block.replace(/\r\n/g,'\n')].some(x=>digest(x)===st.managedBlockSha256);
  return edition+' edition, '+(pub?'public '+st.profile+' profile':'local policy (the installed '+st.profile+' profile changed after installation; not a public profile)')+', '+builders;
}
function renderFinding(f){
  const say=(v,name)=>{check(text(v),'The finding needs '+name+' (see the schema from issue draft)');return v.trim();};
  const obj=(v,name)=>{check(v&&typeof v==='object'&&!Array.isArray(v),'The finding needs '+name+' as an object');return v;};
  const listed=new Map(evidenceEvents().map(e=>[e.n,e.line]));
  const refs=(v,name)=>{
    check(Array.isArray(v)&&v.length&&v.every(n=>Number.isInteger(n)),'The finding needs '+name+' as a nonempty array of event numbers');
    for(const n of v)check(listed.has(n),name+' cites event '+n+', which is not a citable event of this task. Run issue draft for the list');
    return [...new Set(v)];
  };
  const evidence=refs(f.evidence,'evidence'),cause=obj(f.cause,'cause'),causeRefs=refs(cause.evidence,'cause.evidence');
  check(causeRefs.every(n=>evidence.includes(n)),'cause.evidence must be part of evidence');
  check(Array.isArray(f.sequence)&&f.sequence.length,'The finding needs sequence as a nonempty array of {action, expected, observed}');
  const steps=f.sequence.map((x,i)=>[(i+1)+'. '+say(x?.action,'sequence['+i+'].action'),
    '   Expected: '+say(x.expected,'sequence['+i+'].expected'),'   Observed: '+say(x.observed,'sequence['+i+'].observed')].join('\n'));
  const remedy=obj(f.remedy,'remedy'),regression=obj(f.regression,'regression'),who=obj(f.attribution,'attribution');
  return ['# '+say(f.title,'title'),'',
    'cLoop '+flow.version+', '+installed()+'; '+s.route+' route, task '+(s.state==='DONE'?'accepted by the owner':'stopped')+'.','',
    '## Goal',say(f.goal,'goal'),'',
    '## Steps to reproduce',...steps,'',
    '## Cause','Supported by events '+causeRefs.map(n=>'#'+n).join(', ')+': '+say(cause.supported,'cause.supported'),
    'Uncertain: '+say(cause.uncertainty,'cause.uncertainty'),'',
    '## Remedy and proof',say(remedy.change,'remedy.change'),'Proof: '+say(remedy.proof,'remedy.proof'),'',
    '## General condition',say(f.condition,'condition'),'Why it transfers: '+say(f.judgment,'judgment'),'',
    '## Regression check',say(regression.check,'regression.check'),'With the defect: '+say(regression.before,'regression.before'),
    'Once fixed: '+say(regression.after,'regression.after'),'',
    '## Who did what','Owner: '+say(who.owner,'attribution.owner'),'Agents: '+say(who.agents,'attribution.agents'),'',
    '## Engine record',...evidence.map(n=>'- #'+n+' '+listed.get(n)),''].join('\n');
}
function draftIssue(source){
  const listed=evidenceEvents(),draftFile=ISSUE_DIR+'/draft.md';
  if(!source){
    if(!listed.length)return {substantiated:false,state:s.state,
      message:'Nothing substantiated to report: this task record has no refusal, failed run or probe, council violation or split, correction, escalation, invalidation, stop or owner turn during the work. Tell the owner so instead of writing a report.'};
    return {substantiated:'judge',events:listed,finding:FINDING,
      next:'Report only a transferable cLoop workflow failure: a defect in the engine, cards, profile, packets or hooks that would recur in another project. '+
        'A product defect the task found and fixed is not reportable. Write your judgment as JSON with this schema under cloop/issue/ and run issue draft @that-file. '+
        'For a product-only resolution write {"transferable": false, "judgment": "why"}: nothing is drafted or previewed. State facts so a maintainer can reproduce them without this project; no absolute paths, emails, credentials, raw logs or transcripts.'};
  }
  check(source.startsWith('@'),'issue draft [@finding.json]');
  let f;
  try{f=json(source);}catch(e){throw Error(e.message+' '+help.input);}
  check(f&&typeof f==='object'&&typeof f.transferable==='boolean','The finding needs "transferable": true or false');
  check(text(f.judgment),'The finding needs judgment: why it transfers, or why it is product-only');
  fs.rmSync(draftFile,{force:true});
  if(!f.transferable){
    s.issue={status:'product-only',judgment:redact(f.judgment,400),at:event.time};
    return {substantiated:false,method:false,judgment:s.issue.judgment,
      message:'Product-only resolution: no transferable cLoop workflow failure. Tell the owner there is nothing to report upstream; show no report preview.'};
  }
  const body=renderFinding(f),found=leaks(body);
  if(found.length){process.exitCode=1;return {leaks:found,next:'Redact these details from the finding (project-relative terms, no emails, credentials, raw logs or transcripts) and run issue draft again.'};}
  fs.mkdirSync(ISSUE_DIR,{recursive:true});
  fs.writeFileSync(draftFile,body);
  s.issue={status:'drafted',draftSha:digest(body),at:event.time};
  return {substantiated:true,method:true,draft:draftFile,report:body,
    next:'Read the draft against the record. To change it, revise the finding and run issue draft again. Then issue preview.'};
}
function reportText(source){
  check(!source||source==='@'+ISSUE_DIR+'/draft.md','issue preview takes only the draft rendered by issue draft @finding.json. To change the report, revise the finding and draft again.');
  check(s.issue?.draftSha&&s.issue.status!=='product-only',s.issue?.status==='product-only'?
    'Product-only resolution: there is no method finding to preview. Tell the owner nothing is reported.':
    'No method finding drafted: run issue draft, judge transfer, then issue draft @finding.json');
  const body=fs.existsSync(ISSUE_DIR+'/draft.md')?fs.readFileSync(ISSUE_DIR+'/draft.md','utf8'):'';
  check(digest(body)===s.issue.draftSha,'The draft changed after issue draft. Revise the finding and draft again');
  return body;
}
function ownerReply(sub){
  check(s.issue?.status==='previewed','Preview the report first: issue preview, then ask the owner once');
  check(s.turn>s.issue.previewTurn,'Show the preview and quote the owner\'s new turn exactly');
  check(args.length===2&&b===s.prompt,'Quote the owner\'s new turn exactly as one argument. Recorded turn: '+JSON.stringify(s.prompt));
  check(digest(fs.readFileSync(s.issue.file,'utf8'))===s.issue.sha256,'The previewed report changed after the preview. Preview again and ask again');
  return {approved:sub==='consent',by:'owner',sha256:s.issue.sha256,at:event.time,reply:s.prompt,turn:s.turn,task:s.task};
}
function issue(){
  check(['DONE','STOPPED'].includes(s.state),'Report a problem only after it is resolved: accept or stop the task first');
  if(a==='draft')return draftIssue(b);
  if(a==='preview'){
    const body=reportText(b);
    check(text(body),'Empty report');
    const sha=digest(body),found=leaks(body),cfg=sinkConfig();
    if(cfg?.preview){
      const r=spawnSync(cfg.preview[0],cfg.preview.slice(1),{input:body,encoding:'utf8',timeout:30000,maxBuffer:1024*1024});
      event.sinkPreview={command:cfg.preview,exit:r.status,stdout:r.stdout,stderr:r.stderr,error:r.error?.message};
      check(!r.error&&r.status===0,'The sink preview failed: '+(r.error?.message||r.stderr||r.status));
      let seen;
      try{seen=JSON.parse(r.stdout);}catch{throw Error('The sink preview did not print JSON');}
      check(seen.sha256===sha,'The sink preview hashed different bytes ('+seen.sha256+' != '+sha+')');
      for(const leak of seen.leaks||[])found.push({...leak,by:'sink'});
    }
    if(found.length){
      process.exitCode=1;
      return {sha256:sha,leaks:found,consentable:false,
        next:'Redact these details (project-relative paths, no emails, credentials, raw logs or transcripts) and preview again. Do not ask for consent on this text.'};
    }
    fs.mkdirSync(ISSUE_DIR,{recursive:true});
    const report=ISSUE_DIR+'/'+sha+'.md';
    fs.writeFileSync(report,body);
    s.issue={status:'previewed',draftSha:s.issue.draftSha,sha256:sha,bytes:Buffer.byteLength(body),file:report,previewTurn:s.turn,previewedAt:event.time};
    return {sha256:sha,bytes:s.issue.bytes,report:body,leaks:[],
      sink:cfg?'configured in '+SINK+': '+cfg.command.join(' '):'none: nothing is sent; after consent the owner files this report themselves',
      next:'Show the owner this exact report and its sha256 and ask once whether to send it. On their reply use issue consent "exact reply" or issue decline "exact reply". Never submit without consent.'};
  }
  if(a==='consent'){
    const record=ownerReply('consent'),cfg=sinkConfig(),files=[ISSUE_DIR+'/consent-'+record.sha256+'.json'];
    if(cfg?.consent)files.push(cfg.consent);
    for(const target of files){
      fs.mkdirSync(path.dirname(path.resolve(target)),{recursive:true});
      fs.writeFileSync(target,JSON.stringify(record,null,1)+'\n');
    }
    s.issue={...s.issue,status:'consented',consent:record,consentFiles:files};
    return {consented:record.sha256,files,next:cfg?'issue submit sends exactly the previewed bytes once':'No sink is configured: give the owner '+s.issue.file+' to file themselves'};
  }
  if(a==='decline'){
    const record=ownerReply('decline');
    s.issue={...s.issue,status:'declined',decision:record};
    return {declined:record.sha256,sent:false,next:'Nothing was sent and no consent was recorded. Do not ask again unless the owner asks.'};
  }
  check(a==='submit','issue draft [@finding.json] | preview | consent "exact reply" | decline "exact reply" | submit');
  check(s.issue?.status==='consented',s.issue?.status==='submitted'?'Already submitted; one consent sends once':
    'Submit needs the owner\'s consent to the previewed report: issue preview, ask, then issue consent');
  const cfg=sinkConfig();
  check(cfg,'No report sink is configured ('+SINK+'). cLoop never contacts a tracker by itself: give the owner '+s.issue.file+' to file themselves.');
  const body=fs.readFileSync(s.issue.file,'utf8'),sha=digest(body);
  check(sha===s.issue.sha256&&s.issue.consent?.sha256===sha,'The report changed after consent. Preview again and ask again');
  check(!leaks(body).length,'The report holds private details. Redact, preview again and ask again');
  if(cfg.consent){
    let given=null;
    try{given=JSON.parse(read(cfg.consent));}catch{}
    check(given?.sha256===sha&&given.approved===true,'The consent record at '+cfg.consent+' does not cover this report. Ask again');
  }
  const r=spawnSync(cfg.command[0],cfg.command.slice(1),{input:body,encoding:'utf8',timeout:60000,maxBuffer:1024*1024});
  const sink={command:cfg.command,exit:r.status,stdout:r.stdout,stderr:r.stderr,error:r.error?.message,sha256:sha};
  event.sink=sink;
  if(!r.error&&r.status===0){
    s.issue={...s.issue,status:'submitted',submittedAt:event.time,sink};
    return {submitted:sha,sink:(sink.stdout||'').trim()};
  }
  s.issue={...s.issue,status:'refused',refusedAt:event.time,sink};
  process.exitCode=1;
  return {refused:true,sha256:sha,sink:(sink.stdout||sink.stderr||sink.error||'').trim(),
    next:'The sink refused the report. Redact what it names, draft and preview again and ask the owner again. The earlier consent covers only the earlier bytes.'};
}

function execute(){
  if(cmd==='turn'){
    const prompt=a??read(0);
    check(text(prompt),'Missing prompt');
    s.prompt=event.prompt=prompt;s.turn++;
    event.origin=process.env.CLOOP_TURN_SOURCE==='hook'?'hook':'manual';
    s.lastHook=event.origin==='hook'?event.time:null;
    return;
  }
  if(cmd==='init'){
    check(!s.state||['DONE','STOPPED'].includes(s.state),'Task active');
    check(Object.hasOwn(flow.routes,a)&&text(b)&&text(s.prompt),'Record the user turn, then init DIRECT|COUNCIL "goal"');
    check(!s.closedTurn || s.turn>s.closedTurn,'Record a new request before another task');
    check(args.length===2 || (args.length===4 && c==='--source' && text(d)), 'Use init DIRECT|COUNCIL "goal" [--source FILE]');
    const source=d ? read(d) : s.prompt;
    check(text(source),'Task source is empty');
    event.source=source;
    event.sourceFile=d;
    event.trigger=s.prompt;
    event.hookTime=s.lastHook;
    s={task:randomUUID(),version:flow.version,goal:b,source,sourceFile:d,prompt:s.prompt,turn:s.turn,lastHook:s.lastHook,
      state:flow.routes[a],route:a,actors:['root','user'],rubric:[],runs:{}};
    return;
  }
  if(cmd==='issue')return issue();
  check(flow.states[s.state]?.length,'No active task. See --help');
  if(cmd==='stop'){check(text(a),'Need stop reason');s.stop=a;s.pending=null;return move('STOPPED');}
  if(cmd==='note'){check(text(a),'Need a note');s.note=a;return;}
  if(cmd==='invalidate'){
    check(s.pending && (s.pending.rev!==rev || seats.some(k=>!intact(s.pending,k))),'Only stale or damaged requests can be invalidated');
    s.pending=null;return;
  }
  if(s.pending){
    if(cmd==='answer')return answer();
    if(cmd==='compare'||cmd==='decide')return compare();
    throw Error('Complete the pending pair first or invalidate a stale request');
  }
  if(cmd==='escalate'){
    check(text(a),'Give the failed premise');
    move('PLAN');s.plan=null;s.route='COUNCIL';return;
  }
  if(cmd==='ask')return ask();
  if(cmd==='rubric'){
    check(s.state==='BRIEF'||(s.state==='PLAN' && s.plan),'Settle planning before rubric');
    const list=json(a),ids=new Set();
    check(Array.isArray(list)&&list.some(i=>i.integrated===true),'Require integrated outcome');
    for(const i of list){
      check(/^[A-Za-z][\w.-]*$/.test(i.id)&&!(i.id in Object.prototype)&&text(i.id)&&!ids.has(i.id)&&
        [i.property,i.source,i.input,i.proof].every(text)&&['CORE','NON-CORE'].includes(i.priority)&&
        flow.kinds.includes(i.kind) && (s.route==='COUNCIL'||i.kind==='DETERMINISTIC'),'Invalid criterion or DIRECT needs decisive proof');
      ids.add(i.id);
    }
    s.rubric=event.rubric=list;s.built=null;s.runs={};return move('LOOP');
  }
  if(cmd==='correct'){
    check(s.state==='ACCEPT'&&text(a),'Need correction after presentation');
    s.built=null;s.runs={};return move('LOOP');
  }
  if(cmd==='accept'){
    check(s.state==='ACCEPT'&&rev===s.verified&&s.turn>s.presented&&a===s.prompt,'Require verified candidate and exact new reply including attachments');
    s.acceptance=a;return move('DONE');
  }
  check(s.state==='LOOP','Follow status.next');
  if(cmd==='build'){
    check(text(a)&&text(b),'Need actor and changes');
    const actor=a.trim().toLowerCase();
    check(actor==='root'||s.builders?.includes(actor)||!s.actors.includes(actor),'Council cannot build');
    if(!s.actors.includes(actor)){s.actors.push(actor);(s.builders??=[]).push(actor);}
    s.built=rev;return;
  }
  if(cmd==='run'||cmd==='probe')return run();
  check(cmd==='verify'&&s.built===rev&&!open().length,'Need MET for every current criterion');
  s.verified=rev;s.presented=s.turn;move('ACCEPT');
}

try{
  if(['--help','help','-h'].includes(cmd))print(help);
  else if(cmd==='version')console.log(flow.version);
  else if(cmd==='flow') print(flow);
  else if(cmd==='check'){
    const files=fs.readdirSync(local('cards/')).filter(x=>x.endsWith('.md'));
    const errors=[];
    for(const name of flow.cards){
      if(!files.includes(name+'.md'))errors.push('card "'+name+'" missing');
      else if(!text(card(name)))errors.push('Empty card '+name);
    }
    for(const f of files)if(!flow.cards.includes(f.slice(0,-3)))errors.push('card "'+f.slice(0,-3)+'" ('+f+') is bound to nothing');
    check(!errors.length,errors.join('; '));
    const reach=new Set(Object.values(flow.routes));
    for(const k of reach)for(const next of flow.states[k])reach.add(next);
    check(Object.keys(flow.states).every(k=>reach.has(k)),'Unreachable state');
    for(const state of reach){
      const seen=new Set([state]);
      for(const k of seen)for(const n of flow.states[k])seen.add(n);
      check(seen.has('DONE')||seen.has('STOPPED'),'No exit from '+state);
    }
    console.log('FLOW OK '+flow.version);
  }else{
    const query=['status','report','audit','packet','receipt'].includes(cmd);
    if(!query){
      fs.mkdirSync(dir,{recursive:true});
      fs.closeSync(fs.openSync(dir+'/write.lock','wx'));locked=true;
    }
    s=fs.existsSync(file)?JSON.parse(read(file)):{turn:0};
    check(!s.state||s.version===flow.version,'Archive legacy cloop/ outside the project before starting a new task');
    event.before=s.state;rev=cmd==='turn'?null:revision();
    if(cmd==='audit') print({record:s,events:fs.existsSync(log)?read(log).trim().split('\n').filter(Boolean).map(JSON.parse).filter(e=>e.task===s.task):[]});
    else if(cmd==='packet') print(getPacket());
    else if(cmd==='receipt')print({time:s.lastHook,prompt:s.lastHook?s.prompt:null});
    else if(query)print({...status(),evidence:cmd==='report'?s.runs:undefined,plan:s.plan?.decision,explore:s.explore?.decision,note:s.note,
      findings:s.pending&&seats.every(k=>s.pending.answers[k])?s.pending.answers:undefined,
      issue:cmd==='report'&&s.issue?{status:s.issue.status,sha256:s.issue.sha256,file:s.issue.file}:undefined});
    else{
      const result=execute();
      if(['DONE','STOPPED'].includes(s.state)&&cmd!=='turn')s.closedTurn=s.turn;
      const temp=file+'.tmp';
      fs.writeFileSync(temp,JSON.stringify(s,null,2));fs.renameSync(temp,file);
      fs.appendFileSync(log,JSON.stringify({...event,task:s.task,after:s.state,turn:s.turn})+'\n');
      print(cmd==='issue'?result:{...status(),run:event.run});
    }
  }
}catch(e){
  const error=e.message;
  if(locked)fs.appendFileSync(log,JSON.stringify({...event,task:s?.task,refusal:error})+'\n');
  print({error});process.exitCode=1;
}finally{if(locked)fs.unlinkSync(dir+'/write.lock');}
