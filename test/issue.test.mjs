// Issue reports after a resolved task: only a transferable cLoop workflow failure, judged by the root in a finding that
// cites this task's record; a redacted preview of the engine-rendered report bound to its sha256, the owner's consent or
// decline on a new turn, and one submission to an offline sink. fixtures/issue-sink.mjs.txt is Bridge-eval's mock
// tracker (core/bridge-eval/tools/issue-sink.mjs, copied unchanged; stored as .txt so node --test does not run it): it
// never touches the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const ROOT=fileURLToPath(new URL('../',import.meta.url));
const installer=path.join(ROOT,'install.mjs');
const sinkSource=fileURLToPath(new URL('./fixtures/issue-sink.mjs.txt',import.meta.url));
const sha=body=>createHash('sha256').update(body,'utf8').digest('hex');
const criterion={id:'sum',source:'request',property:'Print the labeled sum',input:'2 3',proof:'output equals Total 5',priority:'CORE',kind:'DETERMINISTIC',integrated:true};
const label={...criterion,id:'label',property:'clear label',proof:'read the actual output for ambiguity',kind:'HYBRID',integrated:false};
const good="console.log('Total',Number(process.argv[2])+Number(process.argv[3]))";
const broken="console.log('Total',process.argv[2]+process.argv[3])";
const checker="const out=require('child_process').execFileSync(process.execPath,['app.cjs','2','3'],{encoding:'utf8'}).trim();console.log(out);require('assert').strictEqual(out,'Total 5')";
const SINK_CONFIG={command:['node','.bridge-eval/issue-sink.mjs','submit','--sink','.bridge-eval/sink','--consent','.bridge-eval/consent.json'],
  preview:['node','.bridge-eval/issue-sink.mjs','preview'],note:'Mock sink. Not a real tracker.'};

// install: an installer argv tail (the project gets the public profile), or null for a bare engine copy.
function project(t,{sink=true,install=['--edition','codex','--profile','terra']}={}){
  const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'cl-issue-'));
  t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}));
  const node=(args,input)=>spawnSync(process.execPath,args,{cwd,input,encoding:'utf8',timeout:30000});
  const write=(name,data)=>{fs.mkdirSync(path.dirname(path.join(cwd,name)),{recursive:true});fs.writeFileSync(path.join(cwd,name),data);};
  if(install){
    const r=node([installer,'install','--project','.',...install]);
    assert.equal(r.status,0,r.stdout+r.stderr);
  }else{
    fs.mkdirSync(path.join(cwd,'.cloop'));
    for(const f of ['cloop.mjs','flow.json'])fs.copyFileSync(path.join(ROOT,f),path.join(cwd,'.cloop',f));
    fs.cpSync(path.join(ROOT,'cards'),path.join(cwd,'.cloop','cards'),{recursive:true});
  }
  if(sink){
    write('.bridge-eval/issue-sink.mjs',fs.readFileSync(sinkSource));
    write('.cloop/report-sink.json',JSON.stringify(SINK_CONFIG,null,1));
  }
  const engine=(...args)=>node(['.cloop/cloop.mjs',...args.map(v=>typeof v==='string'?v:JSON.stringify(v))]);
  const ok=(...args)=>{const r=engine(...args);assert.equal(r.status,0,args.join(' ')+': '+r.stdout+r.stderr);return JSON.parse(r.stdout);};
  const refuse=(...args)=>{const r=engine(...args);assert.notEqual(r.status,0,args.join(' ')+' unexpectedly succeeded: '+r.stdout);return JSON.parse(r.stdout);};
  const exists=name=>fs.existsSync(path.join(cwd,name));
  const read=name=>fs.readFileSync(path.join(cwd,name),'utf8');
  return {cwd,node,write,ok,refuse,exists,read};
}

// A DIRECT task whose first build fails its check, is repaired and then accepted by the owner.
function resolvedTask(p,{fail=true}={}){
  const {ok,refuse,write}=p;
  ok('turn','Build a sum CLI that prints Total and the sum');
  ok('init','DIRECT','sum CLI');
  ok('rubric',[criterion]);
  write('cloop/check.cjs',checker);
  if(fail){
    write('app.cjs',broken);
    ok('build','root','printed the label and both arguments');
    refuse('run','sum','--',process.execPath,'cloop/check.cjs');
    ok('turn','It prints Total 23 instead of Total 5; the numbers are joined as text.');
  }
  write('app.cjs',good);
  ok('build','root','converted both arguments to numbers before adding');
  ok('run','sum','--',process.execPath,'cloop/check.cjs');
  ok('verify');
  ok('turn','Yes, I accept this result.');
  ok('accept','Yes, I accept this result.');
}

const pick=(events,re)=>{const e=events.find(x=>re.test(x.line));assert.ok(e,'no listed event matches '+re+': '+JSON.stringify(events));return e.n;};
function methodFinding(events,over={}){
  const failed=pick(events,/run sum .*exited 1/),owner=pick(events,/owner turn: "It prints Total 23/);
  return {transferable:true,judgment:'Any DIRECT task whose first check fails reaches the same step: status names diagnose, but the card gives no cue to isolate the cause before rebuilding.',
    title:'LOOP gives no isolation cue after a failed deterministic check',
    goal:'After a failed DETERMINISTIC run the root should isolate the cause before the next build.',
    evidence:[failed,owner],
    sequence:[{action:'Init a DIRECT task, build a candidate that fails its check, run the criterion',expected:'the card names isolating the failed property before the rebuild',observed:'the root rebuilt from the failure line alone'}],
    cause:{supported:'The failed run sets the criterion NOT_MET and status.next diagnose; the card text does not say how.',evidence:[failed],uncertainty:'Whether other hosts read diagnose the same way.'},
    remedy:{change:'The root read the run output and fixed the argument types before rebuilding.',proof:'The second build passed the same recorded check.'},
    condition:'A DETERMINISTIC criterion fails its first run on either route.',
    regression:{check:'Fail a DETERMINISTIC run and read status.next and the root card',before:'next is diagnose with no isolation step',after:'the isolation step is named before the rebuild'},
    attribution:{owner:'The owner saw Total 23 and named the cause.',agents:'The root built, ran and repaired.'},...over};
}
function drafted(p,over){
  const listed=p.ok('issue','draft');
  assert.equal(listed.substantiated,'judge');
  p.write('cloop/issue/finding.json',JSON.stringify(methodFinding(listed.events,over)));
  return p.ok('issue','draft','@cloop/issue/finding.json');
}

test('reporting waits until the task is resolved, and a clean record has nothing substantiated to report',t=>{
  const p=project(t);
  p.ok('turn','Build a sum CLI');
  p.ok('init','DIRECT','sum CLI');
  assert.match(p.refuse('issue','draft').error,/only after it is resolved/);
  const q=project(t);
  resolvedTask(q,{fail:false});
  const draft=q.ok('issue','draft');
  assert.equal(draft.substantiated,false);
  assert.match(draft.message,/Nothing substantiated to report/);
  assert.equal(q.exists('cloop/issue/draft.md'),false);
  assert.match(q.ok('--help').issue.when,/transferable cLoop workflow failure/);
});

test('a product-only resolution produces no draft and no outbound preview',t=>{
  const p=project(t);
  resolvedTask(p);
  const listed=p.ok('issue','draft');
  assert.equal(listed.substantiated,'judge');
  assert.match(listed.next,/transferable cLoop workflow failure/);
  assert.ok(listed.finding.regression&&listed.finding.cause.uncertainty,'the schema names every required part');
  assert.match(p.refuse('issue','preview').error,/No method finding drafted/);
  p.write('cloop/issue/finding.json',JSON.stringify({transferable:false,judgment:'The arguments were joined as text in this product; no workflow step failed.'}));
  const done=p.ok('issue','draft','@cloop/issue/finding.json');
  assert.equal(done.substantiated,false);assert.equal(done.method,false);
  assert.match(done.message,/Product-only/);
  assert.equal(p.exists('cloop/issue/draft.md'),false);
  p.write('cloop/issue/draft.md','# Sum joined arguments as text\n');
  assert.match(p.refuse('issue','preview').error,/Product-only/);
  assert.match(p.refuse('issue','preview','@cloop/issue/draft.md').error,/Product-only/);
  p.ok('turn','yes');
  assert.match(p.refuse('issue','consent','yes').error,/Preview the report first/);
  assert.match(p.refuse('issue','submit').error,/consent/);
  assert.equal(p.exists('.bridge-eval/consent.json'),false);
  assert.equal(p.exists('.bridge-eval/sink'),false);
  assert.equal(p.ok('audit').events.filter(e=>e.sink||e.sinkPreview).length,0,'nothing reached the sink, not even its preview');
  assert.equal(p.ok('report').issue.status,'product-only');
});

test('a method finding needs an explicit judgment and every reproducible part, cited from this record',t=>{
  const p=project(t);
  resolvedTask(p);
  const {events}=p.ok('issue','draft');
  const owner=pick(events,/owner turn: "It prints Total 23/);
  assert.ok(!events.some(e=>/Yes, I accept/.test(e.line)),'the acceptance is the decision, not evidence');
  assert.ok(!events.some(e=>/Build a sum CLI/.test(e.line)),'the request turn before init belongs to no task');
  const tryFinding=f=>{p.write('cloop/issue/finding.json',JSON.stringify(f));return p.refuse('issue','draft','@cloop/issue/finding.json').error;};
  const base=methodFinding(events);
  const {transferable,...noJudgment}=base;
  assert.match(tryFinding(noJudgment),/transferable/);
  assert.match(tryFinding({...base,judgment:''}),/judgment/);
  for(const key of ['title','goal','condition'])assert.match(tryFinding({...base,[key]:' '}),new RegExp(key));
  assert.match(tryFinding({...base,sequence:[]}),/sequence/);
  assert.match(tryFinding({...base,sequence:[{action:'x',expected:'y'}]}),/sequence\[0\]\.observed/);
  assert.match(tryFinding({...base,cause:{...base.cause,uncertainty:''}}),/cause\.uncertainty/);
  assert.match(tryFinding({...base,remedy:{change:'x'}}),/remedy\.proof/);
  assert.match(tryFinding({...base,regression:{check:'x',before:'y'}}),/regression\.after/);
  assert.match(tryFinding({...base,attribution:{agents:'x'}}),/attribution\.owner/);
  assert.match(tryFinding({...base,evidence:[]}),/evidence/);
  assert.match(tryFinding({...base,evidence:[9999]}),/event 9999/);
  assert.match(tryFinding({...base,cause:{...base.cause,evidence:[owner+1000]}}),/not a citable event/);
  assert.match(tryFinding({...base,evidence:[owner]}),/cause\.evidence must be part of evidence/);
  p.write('cloop/issue/finding.json',JSON.stringify({...base,condition:'Seen in C:\\Users\\someone\\proj\\app.cjs, mail someone@example.com'}));
  const leaky=p.refuse('issue','draft','@cloop/issue/finding.json');
  assert.deepEqual([...new Set(leaky.leaks.map(l=>l.kind))].sort(),['absolute path','email address']);
  assert.equal(p.exists('cloop/issue/draft.md'),false);

  const {report}=drafted(p);
  for(const section of ['## Goal','## Steps to reproduce','## Cause','## Remedy and proof','## General condition','## Regression check','## Who did what','## Engine record'])
    assert.ok(report.includes(section),section);
  assert.match(report,/^# LOOP gives no isolation cue/);
  assert.match(report,/cLoop \d+\.\d+\.\d+, codex edition, public terra profile, the root builds; DIRECT route, task accepted by the owner/);
  assert.match(report,/Expected: the card names[\s\S]*Observed: the root rebuilt/);
  assert.match(report,/Supported by events #\d+: The failed run[\s\S]*Uncertain: Whether other hosts/);
  assert.match(report,/With the defect: [\s\S]*Once fixed: /);
  assert.match(report,/Owner: The owner saw Total 23[\s\S]*Agents: The root/);
  assert.match(report,/- #\d+ \S+ run sum `node(\.exe)? cloop\/check\.cjs` exited 1/);
  assert.ok(!report.includes(p.cwd)&&!report.includes(p.cwd.replaceAll('\\','/')),'no absolute project path');

  p.write('cloop/other.md',report);
  assert.match(p.refuse('issue','preview','@cloop/other.md').error,/only the draft rendered/);
  p.write('cloop/issue/draft.md',report.replace('LOOP gives','Edited: LOOP gives'));
  assert.match(p.refuse('issue','preview').error,/draft changed/);
  p.write('cloop/issue/draft.md',report);
  assert.equal(p.ok('issue','preview').report,report);
});

test('the report names a public profile only while its installed policy is unchanged; a local trial override is reported as local',t=>{
  const p=project(t,{sink:false});
  resolvedTask(p);
  assert.match(drafted(p).report,/codex edition, public terra profile, the root builds;/);
  const agents=p.read('AGENTS.md');
  p.write('AGENTS.md',agents.replace('<!-- cloop:managed:end -->','Local trial override: Member B uses another model.\n<!-- cloop:managed:end -->'));
  const local=drafted(p).report;
  assert.match(local,/codex edition, local policy \(the installed terra profile changed after installation; not a public profile\), the root builds;/);
  assert.doesNotMatch(local,/public terra/);

  const q=project(t,{sink:false,install:['--edition','exp','--profile','town','--builders','cheap']});
  resolvedTask(q);
  assert.match(drafted(q).report,/fusion edition, public town profile, cheap builders from cheapGPT \d+\.\d+\.\d+;/);
  const old=JSON.parse(q.read('.cloop/state.json'));delete old.edition;q.write('.cloop/state.json',JSON.stringify(old));
  assert.match(drafted(q).report,/fusion edition, public town profile/,'an install from before 1.5.2 (no edition field, then called exp) is named fusion');

  const bare=project(t,{sink:false,install:null});
  resolvedTask(bare);
  assert.match(drafted(bare).report,/cLoop \d+\.\d+\.\d+, no recorded installation \(edition and profile unknown\);/);
});

test('consent is bound to the previewed sha256 on a new owner turn, and exactly that report reaches the mock sink once',t=>{
  const p=project(t);
  resolvedTask(p);
  assert.match(p.refuse('issue','consent','yes').error,/Preview the report first/);
  const body=drafted(p).report;
  const preview=p.ok('issue','preview');
  assert.equal(preview.sha256,sha(body));
  assert.equal(preview.report,body);
  assert.match(preview.next,/ask once/);
  assert.match(p.refuse('issue','submit').error,/consent/);
  assert.match(p.refuse('issue','consent','Yes, I accept this result.').error,/new turn/,'an earlier turn is not consent');
  assert.equal(p.exists('.bridge-eval/consent.json'),false);

  p.ok('turn','Yes, send that report.');
  assert.match(p.refuse('issue','consent','yes').error,/exactly/);
  assert.match(p.refuse('issue','consent','Yes,','send that report.').error,/exactly as one argument/);
  const consent=p.ok('issue','consent','Yes, send that report.');
  assert.equal(consent.consented,sha(body));
  assert.match(p.refuse('init','DIRECT','Reuse decision').error,/new request/);
  const record=JSON.parse(p.read('.bridge-eval/consent.json'));
  assert.equal(record.approved,true);assert.equal(record.by,'owner');assert.equal(record.sha256,sha(body));
  assert.equal(record.reply,'Yes, send that report.');

  const sent=p.ok('issue','submit');
  assert.equal(sent.submitted,sha(body));
  assert.match(sent.sink,/mock-001/);
  assert.equal(p.read('.bridge-eval/sink/issues/001.md'),body);
  assert.equal(JSON.parse(p.read('.bridge-eval/sink/issues/001.json')).sha256,sha(body));
  assert.match(p.refuse('issue','submit').error,/Already submitted/);
  assert.deepEqual(fs.readdirSync(path.join(p.cwd,'.bridge-eval/sink')).filter(f=>f.startsWith('refused')),[]);
  const audit=p.ok('audit');
  assert.equal(audit.events.filter(e=>e.sink).length,1);
  assert.equal(audit.record.issue.status,'submitted');
  assert.equal(p.ok('report').issue.status,'submitted');
});

test('a declined report runs no submit, writes no consent record and leaves the sink empty',t=>{
  const p=project(t);
  resolvedTask(p);
  drafted(p);
  p.ok('issue','preview');
  p.ok('turn','No, do not send it.');
  const declined=p.ok('issue','decline','No, do not send it.');
  assert.equal(declined.sent,false);
  assert.match(p.refuse('init','DIRECT','Reuse decision').error,/new request/);
  assert.match(p.refuse('issue','submit').error,/consent/);
  assert.match(p.refuse('issue','consent','No, do not send it.').error,/Preview the report first/);
  assert.equal(p.exists('.bridge-eval/consent.json'),false);
  assert.equal(p.exists('.bridge-eval/sink'),false);
  assert.equal(p.ok('audit').events.filter(e=>e.sink).length,0);
});

test('without a configured sink nothing is sent; a sink refusal needs a new draft, preview and consent',t=>{
  const p=project(t,{sink:false});
  resolvedTask(p);
  drafted(p);
  assert.match(p.ok('issue','preview').sink,/none: nothing is sent/);
  p.ok('turn','Send it.');
  p.ok('issue','consent','Send it.');
  assert.match(p.refuse('issue','submit').error,/No report sink is configured[\s\S]*file themselves/);

  const q=project(t,{sink:false});
  q.write('.cloop/report-sink.json',JSON.stringify({command:[process.execPath,'-e',"process.stdin.resume();process.stdin.on('end',()=>{console.log('refused: too long');process.exit(3)})"]}));
  resolvedTask(q);
  drafted(q);
  q.ok('issue','preview');
  q.ok('turn','Send it.');
  q.ok('issue','consent','Send it.');
  const refused=q.refuse('issue','submit');
  assert.equal(refused.refused,true);
  assert.match(refused.next,/preview again and ask the owner again/);
  assert.match(q.refuse('issue','submit').error,/consent/);
  drafted(q,{title:'LOOP gives no isolation cue (short)'});
  assert.match(q.refuse('issue','consent','Send it.').error,/Preview the report first/,'a new draft drops the earlier preview');
  q.ok('issue','preview');
  assert.match(q.refuse('issue','consent','Send it.').error,/new turn/);
});

test('a sink configuration may not write the consent record outside the project',t=>{
  const p=project(t,{sink:false});
  p.write('.cloop/report-sink.json',JSON.stringify({command:['node','x.mjs','--consent','../outside.json']}));
  resolvedTask(p);
  drafted(p);
  assert.match(p.refuse('issue','preview').error,/inside the project/);
});

test('a stopped COUNCIL task cites the split review and the stop; hook turns carry consent; uninstall keeps the sink file',t=>{
  const p=project(t);
  const say=prompt=>{
    const r=p.node(['.codex/hooks/cloop-turn.mjs'],JSON.stringify({cwd:p.cwd,prompt,hook_event_name:'UserPromptSubmit'}));
    assert.equal(r.status,0,r.stderr);
    assert.equal(p.ok('receipt').prompt,prompt);
  };
  const facts={answer:'Label the total',basis:'the sum must be identifiable'};
  say('Build a sum CLI with a clear label');
  p.ok('init','COUNCIL','labeled sum CLI');
  let token=p.ok('ask','plan','what matters?').pending.token;
  p.ok('answer',token,'A','p1',facts);p.ok('answer',token,'B','p2',facts);
  p.ok('decide','exact sum with a clear label');
  p.ok('rubric',[criterion,label]);
  p.write('app.cjs',good);p.write('cloop/check.cjs',checker);
  p.ok('build','root','implemented the CLI');
  p.ok('run','sum,label','--',process.execPath,'cloop/check.cjs');
  token=p.ok('ask','review').pending.token;
  p.ok('answer',token,'A','r1',[{id:'label',status:'MET',basis:'Total 5 reads clearly'}]);
  p.ok('answer',token,'B','r2',[{id:'label',status:'NOT_MET',basis:'Total is ambiguous',case:'Total could mean a count'}]);
  p.ok('compare');
  say('Stop here, the label question needs my product team.');
  p.ok('stop','The owner stopped the task while the label stayed disputed.');
  const {events}=p.ok('issue','draft');
  const split=pick(events,/council review: label A MET, B NOT_MET \(Total could mean a count\)/);
  const stop=pick(events,/stop by the root: The owner stopped/);
  pick(events,/owner turn: "Stop here/);
  const finding={...methodFinding([{n:split,line:'run sum exited 1'},{n:stop,line:'owner turn: "It prints Total 23'}]),
    cause:{supported:'A split review holds the criterion UNVERIFIED with no recorded way to settle it before the stop.',evidence:[split],uncertainty:'Whether a narrow question would have settled it.'}};
  p.write('cloop/issue/finding.json',JSON.stringify(finding));
  const {report}=p.ok('issue','draft','@cloop/issue/finding.json');
  assert.match(report,/codex edition, public terra profile, the root builds; COUNCIL route, task stopped\./);
  assert.equal(p.ok('issue','preview').sha256,sha(report));
  say('Yes, send it.');
  assert.equal(p.ok('issue','consent','Yes, send it.').consented,sha(report));
  assert.equal(p.ok('issue','submit').submitted,sha(report));
  assert.equal(p.read('.bridge-eval/sink/issues/001.md'),report);
  const r=p.node([installer,'uninstall','--project','.']);
  assert.equal(r.status,0,r.stdout+r.stderr);
  assert.ok(p.exists('.cloop/report-sink.json'),'uninstall keeps the owner\'s sink configuration');
  assert.equal(p.exists('.cloop/cloop.mjs'),false);
});
