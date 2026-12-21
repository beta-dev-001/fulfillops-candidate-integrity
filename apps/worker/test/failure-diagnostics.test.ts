import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from '../../../packages/application/test/helpers.ts';
import {claimJob,failJob} from '../src/queue.ts';

for(const [label,error,expected] of [
  ['multiline', Error('  network\n  unavailable\t again  '), 'network unavailable again'],
  ['blank', Error('  \r\n\t '), 'Unknown worker error'],
  ['non-Error', '  transient\t failure ', 'transient failure'],
  ['long', Error('x'.repeat(360)), 'x'.repeat(300)]
] as const) {
  test('worker failure diagnostics: '+label,t=>{
    const {db,now,order}=setup();t.after(()=>db.close());order();
    const job=claimJob(db,now())!;
    assert.equal(failJob(db,job,error,now()),true);
    const row=db.one('SELECT * FROM outbox WHERE id=?',job.id);
    assert.equal(row.last_error,expected);
    assert.equal(row.status,'PENDING');
    assert.equal(row.available_at,new Date(now().getTime()+1000).toISOString());
  });
}
