import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from '../../../packages/application/test/helpers.ts';
import {claimJob,failJob} from '../src/queue.ts';

test('terminal failure has no future retry timestamp and clears its lease',t=>{
  const {db,now,order}=setup();t.after(()=>db.close());order();
  db.run('UPDATE outbox SET max_attempts=1');
  const job=claimJob(db,now())!;
  const failureTime=new Date(now().getTime()+250);
  assert.equal(failJob(db,job,Error('Exhausted'),failureTime),true);
  const row=db.one('SELECT * FROM outbox WHERE id=?',job.id);
  assert.equal(row.status,'DEAD');
  assert.equal(row.available_at,failureTime.toISOString());
  assert.equal(row.updated_at,failureTime.toISOString());
  assert.equal(row.lease_token,null);
  assert.equal(row.lease_until,null);
  assert.equal(row.attempts,1);
  assert.equal(failJob(db,job,Error('Stale'),failureTime),false);
  assert.equal(claimJob(db,new Date(failureTime.getTime()+60000)),undefined);
});
test('nonterminal failure remains scheduled at exponential backoff',t=>{
  const {db,now,order}=setup();t.after(()=>db.close());order();
  const job=claimJob(db,now())!;
  assert.equal(failJob(db,job,Error('Transient'),now()),true);
  const row=db.one('SELECT * FROM outbox WHERE id=?',job.id);
  assert.equal(row.status,'PENDING');
  assert.equal(row.available_at,new Date(now().getTime()+1000).toISOString());
  assert.equal(claimJob(db,now()),undefined);
  assert.equal(claimJob(db,new Date(now().getTime()+1000))?.attempts,2);
});
