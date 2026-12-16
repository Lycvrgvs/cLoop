#!/usr/bin/env node
import fs from 'node:fs';
import {createHash, randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';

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
  finish:['verify','accept "exact later reply"','status','report','audit']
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
      findings:s.pending&&seats.every(k=>s.pending.answers[k])?s.pending.answers:undefined});
    else{
      execute();
      if(['DONE','STOPPED'].includes(s.state)&&cmd!=='turn')s.closedTurn=s.turn;
      const temp=file+'.tmp';
      fs.writeFileSync(temp,JSON.stringify(s,null,2));fs.renameSync(temp,file);
      fs.appendFileSync(log,JSON.stringify({...event,task:s.task,after:s.state,turn:s.turn})+'\n');
      print({...status(),run:event.run});
    }
  }
}catch(e){
  const error=e.message;
  if(locked)fs.appendFileSync(log,JSON.stringify({...event,task:s?.task,refusal:error})+'\n');
  print({error});process.exitCode=1;
}finally{if(locked)fs.unlinkSync(dir+'/write.lock');}
