import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jobFixture } from './jobs-fixture.ts';
import { requeueDeadJob } from '../src/jobs.ts';

const input={reason:'Projection restored'};
test('requeues the same dead event with a fresh retry budget',t=>{
  const {db,ctx,id,state,now}=jobFixture(t);
  const before=state();
  const r=requeueDeadJob(ctx,id,input,'r1');
  const after=state();
  assert.deepEqual(r,{id,status:'PENDING',attempts:0,previousAttempts:5});
  assert.equal(after.status,'PENDING');
  assert.equal(after.attempts,0);
  assert.equal(after.available_at,now().toISOString());
  assert.equal(after.updated_at,now().toISOString());
  for(const k of ['id','tenant_id','topic','aggregate_id','payload','max_attempts','created_at'] as const)
    assert.equal(after[k],before[k]);
  assert.equal(after.last_error,null);
  assert.equal(after.lease_token,null);
  assert.equal(after.lease_until,null);
  assert.equal(db.one('SELECT count(*) n FROM outbox').n,1);
});
test('records the operator, reason and previous failure once',t=>{
  const {ctx,id,audits,keys}=jobFixture(t);
  requeueDeadJob(ctx,id,{reason:'  Projection restored  '},'r2');
  const [a]=audits();
  assert.equal(a.tenant_id,'northstar');
  assert.equal(a.actor_id,'test-operator');
  assert.deepEqual(JSON.parse(a.details),{
    reason:'Projection restored',previousAttempts:5,lastError:'Temporary projection failure'
  });
  assert.equal(audits().length,1);
  assert.equal(keys(),1);
});
test('idempotent replay never resets a newer job state',t=>{
  const {db,ctx,id,state,audits,keys}=jobFixture(t);
  const r=requeueDeadJob(ctx,id,input,'r3');
  db.run("UPDATE outbox SET status='RUNNING',attempts=1,lease_token='new-token' WHERE id=?",id);
  const current=state();
  assert.deepEqual(requeueDeadJob(ctx,id,input,'r3'),r);
  assert.deepEqual(state(),current);
  assert.equal(audits().length,1);
  assert.equal(keys(),1);
});
test('changed input with the same key conflicts without side effects',t=>{
  const {ctx,id,state,audits}=jobFixture(t);
  requeueDeadJob(ctx,id,input,'r4');
  const current=state();
  assert.throws(()=>requeueDeadJob(ctx,id,{reason:'Different'},'r4'),
    {code:'IDEMPOTENCY_CONFLICT'});
  assert.deepEqual(state(),current);
  assert.equal(audits().length,1);
});
test('new keys cannot requeue pending, running or completed jobs',t=>{
  for(const status of ['PENDING','RUNNING','DONE'] as const) {
    const {ctx,id,state,audits,keys}=jobFixture(t,status);
    const before=state();
    assert.throws(()=>requeueDeadJob(ctx,id,input,'r5'),{code:'JOB_NOT_DEAD'});
    assert.deepEqual(state(),before);
    assert.equal(audits().length,0);
    assert.equal(keys(),0);
  }
});
test('viewer and foreign tenant cannot recover the job',t=>{
  const {other,viewer,id,state,audits,keys}=jobFixture(t);
  const before=state();
  assert.throws(()=>requeueDeadJob(viewer,id,input,'r6'),{code:'FORBIDDEN'});
  assert.throws(()=>requeueDeadJob(other,id,input,'r6'),{code:'NOT_FOUND'});
  assert.deepEqual(state(),before);
  assert.equal(audits().length,0);
  assert.equal(keys(),0);
});
test('rejects invalid reason and missing or malformed key',t=>{
  const {ctx,id,state,audits,keys}=jobFixture(t);
  const before=state();
  assert.throws(()=>requeueDeadJob(ctx,id,{reason:' '},'r7'),{code:'INVALID_INPUT'});
  assert.throws(()=>requeueDeadJob(ctx,id,input),{code:'INVALID_KEY'});
  assert.throws(()=>requeueDeadJob(ctx,id,input,'bad key'),{code:'INVALID_KEY'});
  assert.deepEqual(state(),before);
  assert.equal(audits().length,0);
  assert.equal(keys(),0);
});
test('audit failure rolls back job update and idempotency receipt',t=>{
  const {db,ctx,id,state,audits,keys}=jobFixture(t);
  const before=state();
  db.raw.exec(`CREATE TRIGGER reject_requeue BEFORE INSERT ON audit_log
    WHEN NEW.action='job.requeued'
    BEGIN SELECT RAISE(ABORT,'audit unavailable'); END`);
  assert.throws(()=>requeueDeadJob(ctx,id,input,'r8'),/audit unavailable/);
  assert.deepEqual(state(),before);
  assert.equal(audits().length,0);
  assert.equal(keys(),0);
});

test('a later exhaustion can be recovered with a new key',t=>{
  const {db,ctx,id,audits}=jobFixture(t);
  requeueDeadJob(ctx,id,input,'first');
  db.run("UPDATE outbox SET status='DEAD',attempts=max_attempts WHERE id=?",id);
  requeueDeadJob(ctx,id,input,'second');
  assert.equal(audits().length,2);
});
