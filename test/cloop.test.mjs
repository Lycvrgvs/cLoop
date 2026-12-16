import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const installer=fileURLToPath(new URL('../install.mjs',import.meta.url));
const engine='.cloop/cloop.mjs';
const criterion={id:'sum',source:'request',property:'Print the sum',input:'2 3',proof:'result equals 5',priority:'CORE',kind:'DETERMINISTIC',integrated:true};
const label={...criterion,id:'label',property:'clear label',proof:'read actual output for ambiguity',kind:'HYBRID'};
const result=(id,status='MET')=>({id,status,basis:'read Total 5',case:'check whether Total is ambiguous'});
const facts={answer:'Label the total',basis:'the sum must be identifiable'};
function setup(t){
  const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'cLoop council test '));
  t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}));
  const exec=(args,input)=>spawnSync(process.execPath,args,{cwd,input,encoding:'utf8'});
  const installed=exec([installer,'install','--project','.','--edition','codex','--profile','terra']);
  assert.equal(installed.status,0,installed.stderr);
  const read=p=>fs.readFileSync(path.join(cwd,p),'utf8');
  assert.match(read('AGENTS.md'),/Member A: gpt-6.1-terra medium. Member B: gpt-6.1-terra medium/);
  const call=(code,...args)=>{
    const r=exec([engine,...args.map(v=>typeof v==='string'?v:JSON.stringify(v))]);
    assert.equal(r.status,code,args[0]+': '+r.stdout+r.stderr);
    return JSON.parse(r.stdout);
  };
  const ok=(...args)=>call(0,...args),fail=(...args)=>call(1,...args);
  const write=(name,data)=>fs.writeFileSync(path.join(cwd,name),data);
  const hook=prompt=>{
    const r=exec(['.codex/hooks/cloop-turn.mjs'],JSON.stringify({cwd,prompt,hook_event_name:'UserPromptSubmit'}));
    assert.equal(r.status,0);
    assert.equal(ok('receipt').prompt,prompt);
  };
  const build=()=>{
    write('app.cjs',"console.log('Total',Number(process.argv[2])+Number(process.argv[3]))");
    write('cloop/check.cjs',`const output=require('child_process').execFileSync(process.execPath,['app.cjs','2','3'],{encoding:'utf8'}).trim();console.log(output);require('assert').strictEqual(output,'Total 5')`);
    ok('build','root','implemented CLI');
  };
  const run=(id='sum')=>ok('run',id,'--',process.execPath,'cloop/check.cjs');
  const plan=()=>{
    ok('init','COUNCIL','sum CLI');
    const token=ok('ask','plan','what matters?').pending.token;
    ok('answer',token,'A','p1',facts);
    fail('decide','too early');
    fail('answer',token,'B','p1',facts);
    ok('answer',token,'B','p2',facts);
    ok('decide','exact sum with clear label');
  };
  hook('Build a sum CLI');
  return {cwd,ok,fail,write,hook,run,plan,build};
}
test('installed DIRECT accepts only a later exact turn on the verified candidate',t=>{
  const {ok,fail,hook,run,build}=setup(t);
  ok('init','DIRECT','sum CLI');
  fail('rubric',[label]);ok('rubric',[criterion]);build();
  fail('run','sum','--',process.execPath,'-e','');
  fail('verify');run();ok('verify');fail('accept','Build a sum CLI');
  hook('[Image #1] yes');fail('accept','yes');
  assert.equal(ok('accept','[Image #1] yes').state,'DONE');
  assert.equal(ok('audit').record.acceptance,'[Image #1] yes');
});
test('two blind seats, missing objection stays open, only disputed item returns',t=>{
  const {ok,fail,run,plan,build}=setup(t);
  plan();ok('rubric',[criterion,label]);build();run();run('label');
  const token=ok('ask','review').pending.token;
  const a=ok('packet','A');
  assert.deepEqual(a.items.map(i=>i.id),['label']);
  fail('answer',token,'A','root',[result('label')]);
  fail('answer',token,'A','p1',[result('label')]);
  fail('answer',token,'A','r1',[]);
  ok('answer',token,'A','r1',[result('label')]);
  const b=ok('packet','B');
  assert.deepEqual(a.items,b.items);
  assert.match(b.perspective,/Torvalds/);assert.doesNotMatch(JSON.stringify(b),/r1|read Total 5/);
  ok('answer',token,'B','r2',[result('label','NOT_MET')]);
  assert.deepEqual(ok('compare').open,['label']);
  fail('verify');
  ok('probe','label','--',process.execPath,'cloop/check.cjs');
  fail('verify');
  const narrow=q=>ok('ask','narrow','label',q).pending.token;
  const q='Does Total identify the sum?';
  let next=narrow(q);
  assert.equal(ok('packet','B').items[0].probe.stdout.trim(),'Total 5');
  fail('answer',token,'A','r1',[result('label')]);
  ok('answer',next,'A','r1',[result('label')]);
  ok('answer',next,'B','r2',[result('label','UNVERIFIED')]);
  assert.deepEqual(ok('compare').open,['label']);
  fail('ask','narrow','label',q);
  next=narrow('Does the stated context remove ambiguity?');
  for(const [seat,id] of [['A','r1'],['B','r2']])ok('answer',next,seat,id,[result('label')]);
  ok('compare');assert.equal(ok('verify').state,'ACCEPT');
  ok('correct','new observation');fail('verify');
});
test('exploration, candidate drift, invalidation and stop preserve evidence',t=>{
  const {ok,fail,run,plan,build,write}=setup(t);
  plan();
  assert.match(fail('ask','explore','what form?').error,/rubric.*LOOP/);
  const waiting=ok('status');
  assert.equal(waiting.next,'rubric');
  assert.match(waiting.afterRubric,/LOOP.*ask explore/);
  assert.ok(!waiting.pending);
  ok('rubric',[label]);
  let token=ok('ask','explore','what form?').pending.token;
  for(const id of ['A','B'])ok('answer',token,id,'explore'+id,facts);
  ok('decide','Use a short label');build();run('label');
  token=ok('ask','review').pending.token;
  write('app.cjs','throw Error("incorrect")');
  fail('answer',token,'A','reader',[result('label')]);
  ok('invalidate');ok('build','root','changed CLI');
  assert.equal(fail('run','label','--',process.execPath,'cloop/check.cjs').outcomes[0].status,'NOT_MET');
  assert.equal(ok('escalate','premise failed').state,'PLAN');
  ok('stop','blocked');const audit=ok('audit');
  assert.equal(audit.record.state,'STOPPED');
  assert.ok(audit.events.some(e=>e.refusal&&e.command==='answer'));
});

test('file-backed task preserves the return receipt and supplies both seats after DIRECT escalates',t=>{
  const {ok,hook,write,fail}=setup(t);
  const source='Exact goal, with "quotes".\nKeep the second line.\n';
  write('task source.md',source);
  hook('[Image #1] done');
  const receipt=ok('receipt');
  ok('init','DIRECT','summary','--source','task source.md');
  assert.equal(ok('audit').record.source,source);
  assert.deepEqual(ok('receipt'),receipt);
  write('task source.md','later edit');
  ok('escalate','shared choice');
  ok('ask','plan','Which obligations?');
  for(const seat of ['A','B'])assert.equal(ok('packet',seat).source,source);
  assert.equal(ok('audit').events[0].trigger,receipt.prompt);
  ok('stop','end fixture');
  hook('again');
  fail('init','COUNCIL','summary','--source','missing.md');
});

test('one execution covers exact and interpreted work with separate intact seat files',t=>{
  const {cwd,ok,fail,plan,build,write}=setup(t);
  plan();ok('rubric',[criterion,label]);build();
  write('cloop/once.cjs',"require('fs').writeFileSync('cloop/count','1',{flag:'wx'});require('./check.cjs')");
  const command=['--',process.execPath,'cloop/once.cjs'];
  fail('run','sum,missing',...command);
  fail('run','sum,sum',...command);
  const failed=fail('run','sum,label','--',process.execPath,'-e','process.exit(1)');
  assert.ok(failed.outcomes.every(i=>i.status==='UNVERIFIED'));
  const result=ok('run','sum,label',...command);
  assert.deepEqual(result.open,['label']);
  fail('verify');
  const {pending}=ok('ask','review');
  const files=pending.packets;
  assert.notEqual(files.A,files.B);
  for(const seat of ['A','B']){
    const p=JSON.parse(fs.readFileSync(path.join(cwd,files[seat]),'utf8'));
    assert.deepEqual(p,ok('packet',seat));
    assert.equal(p.items.length,1);
    assert.equal(p.items[0].stdout.trim(),'Total 5');
    assert.equal(p.seat,seat);
    assert.equal(p.source,'Build a sum CLI');
  }
  ok('answer',pending.token,'A','r1',[resultForLabel()]);
  write(files.B,'{}');
  fail('answer',pending.token,'B','r2',[resultForLabel()]);
  assert.equal(ok('audit').events.filter(e=>e.run?.ready).length,1);
  function resultForLabel(){return {id:'label',status:'MET',basis:'Total 5'};}
});

test('status names decide for proposal pairs and holds builders until decision and rubric',t=>{
  const {ok,fail,run,build}=setup(t);
  const ready=()=>ok('status').buildReady;
  ok('init','COUNCIL','sum CLI');
  assert.equal(ready(),false);
  let token=ok('ask','plan','what matters?').pending.token;
  for(const [seat,id] of [['A','p1'],['B','p2']])ok('answer',token,seat,id,facts);
  const paired=ok('status');
  assert.equal(paired.next,'decide');assert.equal(paired.buildReady,false);
  assert.match(fail('compare').error,/decide/);
  assert.equal(ok('decide','exact sum with clear label').next,'rubric');
  assert.equal(ready(),false);
  assert.equal(ok('rubric',[criterion,label]).buildReady,true);
  token=ok('ask','explore','what form?').pending.token;
  assert.equal(ready(),false);
  for(const [seat,id] of [['A','e1'],['B','e2']])ok('answer',token,seat,id,facts);
  assert.equal(ok('status').next,'decide');
  assert.equal(ok('decide','short label').buildReady,true);
  build();run();run('label');
  token=ok('ask','review').pending.token;
  for(const [seat,id] of [['A','r1'],['B','r2']])ok('answer',token,seat,id,[result('label')]);
  assert.equal(ok('status').next,'compare');
  fail('decide','not for verdicts');
  ok('compare');
  assert.equal(ok('escalate','premise failed').buildReady,false);
});
test('DIRECT status carries no builder gate',t=>{
  const {ok}=setup(t);
  ok('init','DIRECT','sum CLI');
  assert.equal(ok('status').buildReady,undefined);
  assert.equal(ok('rubric',[criterion]).next,'build');
});
