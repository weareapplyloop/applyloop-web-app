import test from 'node:test';
import { jobFingerprint, scopedProof } from '../src/lib/uploads/submissionScope.js';
import assert from 'node:assert/strict';
import { syncApplicationArtifacts, syncTrackerRow } from '../src/lib/integrations/googleWorkspaceSync.js';
import { evaluateAuditTriage, autoTriageApplication } from '../src/lib/audits/autoTriageApplication.js';
import { readAll } from '../src/lib/supabase/readAll.js';
import { analyzeOperationsIntegrity } from '../src/lib/operations/analyzeOperationsIntegrity.js';
import { decodeProof } from '../src/lib/uploads/decodeProof.js';

test('unscored evidence needs review, and configured minimum can raise the floor', () => {
  const input = { hasSnapshot:true, randomRoll:99 };
  assert.equal(evaluateAuditTriage(input).flags[0].code, 'UNSCORED');
  assert.equal(evaluateAuditTriage({ ...input, atsScore:91, minAtsThreshold:92 }).shouldEnqueue,true);
  assert.equal(evaluateAuditTriage({ ...input, atsScore:91 }).shouldEnqueue,false);
});

test('revisiting identical evidence preserves the first decision without another random draw', async () => {
  const saved = { version: JSON.stringify([null,null,95,true,false]), shouldEnqueue:false };
  const result = await autoTriageApplication({ supabase:{},application:{ id:'1', proof_snapshot_path:'proof', ats_score:95, triage_decision:saved } });
  assert.equal(result,saved);
});

test('proof is checked before recording an application', () => {
  const header = Buffer.from('89504e470d0a1a0a','hex');
  const image = Buffer.concat([header,Buffer.alloc(8388608)]);
  assert.throws(() => decodeProof(image.toString('base64'),'image/png',Error));
  assert.throws(() => decodeProof('data:image/png;base64,ZmFrZQ==','image/png',Error));
  assert.equal(decodeProof('data:image/png;base64,' + header.toString('base64'),'',Error).mime,'image/png');
});

test('lost tracker response is reconciled by application ID without a second append', async () => {
  const calls = [];
  const keys = [['Application ID']];
  const request = async (url,opts) => {
    if (!opts.method) return { ok:true, json:async () => ({values:keys}) };
    calls.push(opts.method);
    const values = JSON.parse(opts.body).values[0];
    assert.equal(values[9],'app1');
    if (opts.method === 'POST') {
      keys.push([values[9]]);
      throw new Error('Lost response');
    }
    assert.match(url,/A2:J2/);
    return {ok:true};
  };
  const input = { row:{id:'app1',applied_at:'2026-10-01'}, request, spreadsheetId:'example' };
  await assert.rejects(syncTrackerRow(input),/Lost response/);
  await syncTrackerRow(input);
  assert.deepEqual(calls,['POST','PUT']);
});

test('failed tracker lookup never appends blindly', async () => {
  let attempted = 0;
  await assert.rejects(syncTrackerRow({ row:{id:'app1'}, request:async () => {attempted++; return {ok:false};} }));
  assert.equal(attempted,1);
});

test('archive failures retain application ID, report step errors, retry only unfinished uploads', async () => {
  const row = { id:'app', client_id:'client', company:'Example', position:'Developer', ats_score:94 };
  let uploads = 0;
  let failMetadata = false;
  const supabase = {
    storage:{from:()=>({upload:async () => ({ error: ++uploads === 1 ? new Error('unavailable') : null })})},
    from(table) {
      assert.ok(['applications','audit_rules'].includes(table));
      let patch;
      return {
        update(values) { patch = values; return this; },
        eq() { return this; }, or() { return this; }, select(){ return this; },
        async maybeSingle() {
          if (table === 'audit_rules') return {data:{}};
          return this.single();
        },
        async single() {
          if (failMetadata && patch.proof_snapshot_path) return {error:new Error('Write failed')};
          Object.assign(row,patch);
          return { data:{ ...row } };
        },
      };
    },
    async rpc(name,params) {
      assert.equal(name,'save_triage');
      row.triage_decision = {version:params.p_version};
      return {data:row.triage_decision};
    },
  };
  const input = { supabase,application:{id:'app'},proofSnapshotBuffer:Buffer.from('sample') };
  const first = await syncApplicationArtifacts(input);
  assert.equal(first.steps.proof,'failed');
  assert.equal(first.syncStatus,'sync_error');
  assert.equal(first.application.id,'app');
  const missing = await syncApplicationArtifacts({supabase,application:input.application});
  assert.equal(missing.syncStatus,'sync_error');
  assert.equal(missing.steps.proof,'failed');
  assert.match(missing.syncMessage,/Reattach/);
  failMetadata = true;
  const second = await syncApplicationArtifacts(input);
  assert.equal(second.steps.proof,'failed');
  assert.equal(second.application.proof_snapshot_path,undefined);
  failMetadata = false;
  const third = await syncApplicationArtifacts(input);
  assert.equal(third.steps.proof,'saved');
  await syncApplicationArtifacts(input);
  assert.equal(uploads,3);
  assert.equal(row.pending_proof_hash,null);
  row.pending_proof_hash = 'replacement';
  const withdrawn = await syncApplicationArtifacts({supabase,application:input.application,withdrawPendingProof:true});
  assert.equal(withdrawn.syncStatus,'archived_locally');
  assert.equal(row.pending_proof_hash,null);
  assert.ok(row.proof_snapshot_path);
});

test('reporting reads all pages and fails explicitly on a broken page', async () => {
  const rows = Array.from({length:1103},(_,i)=>i);
  const result = await readAll({range:(start,end) => ({data:rows.slice(start,end+1)})});
  assert.equal(result.data.length,1103);
  await assert.rejects(readAll({range:() => ({error:new Error('failed query')})}));
});

test('watchtower flags missing assignments, incomplete archives and expired subscriptions', () => {
  const output = analyzeOperationsIntegrity({
    clients:[{id:'client',status:'active'}],
    applications:[{id:'app',client_id:'client',sync_status:'sync_error'}],
    subscriptions:[{client_id:'client',status:'active',current_period_end:'2024-01-01'}],
  });
  const codes = output.alerts.map(a=>a.code);
  for(const code of ['UNASSIGNED','SYNC_INCOMPLETE','RENEWAL_NEEDED']) assert.ok(codes.includes(code));
});

test('proof and note stay with the original client, job, draft and request even after late completion', () => {
  const job = (client, url) => jobFingerprint(client,'Example','Engineer','Detroit',url,'Developer');
  const original = job('first','one');
  const attachment = {key:scopedProof(null,original,'d','r').key,image:'proof',name:'original.png',note:'private'};
  assert.equal(scopedProof(attachment,original,'d','r').proof,attachment);
  for (const [fingerprint,draft,request] of [
    [job('second','one'),'d','r'],[job('first','two'),'d','r'],[original,'other','r'],[original,'d','other'],
  ]) assert.deepEqual(scopedProof(attachment,fingerprint,draft,request).proof,{});
});

test('a previously synced legacy tracker without a matching ID cannot be reported as updated', async () => {
  const row = {id:'example', tracker_sheet_synced_at:'2026-01-01'};
  const request = async (url, options) => {
    assert.equal(options.method,undefined);
    return {ok:true,json:async () => ({values:[['Application ID']]})};
  };
  await assert.rejects(syncTrackerRow({row,request}), /column J/);
});

test('retrying a completed tracker row skips the write when its values already match', async () => {
  const row = {id:'example',company:'Company',position:'Role',status:'Submitted',applied_at:'2026-01-01',tracker_sheet_synced_at:'2026-01-01'};
  const request = async (url,options) => {
    assert.equal(options.method,undefined);
    const values = url.endsWith('J:J') ? [['example']] : [['2026-01-01','Company','Role','','','Submitted','','','','example']];
    return {ok:true,json:async () => ({values})};
  };
  await syncTrackerRow({row,request});
});
