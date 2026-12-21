import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,appendFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {archiveName,sha256,checkMetadata,verifyCandidate} from './candidate.ts';
const candidate='ful-109-rc1';
const sourceCommit='a'.repeat(40);
function fixture(t:any) {
  const dir=mkdtempSync(join(tmpdir(),'ful109-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,archiveName);
  writeFileSync(file,'simulated archive bytes');
  const digest=sha256(file);
  const meta={candidate,sourceCommit,archive:archiveName,sha256:digest};
  const save=(value=meta)=>writeFileSync(join(dir,'release.json'),JSON.stringify(value));
  save();
  writeFileSync(join(dir,'SHA256SUMS'),digest+'  '+archiveName+'\n');
  return {dir,file,meta,save};
}
test('valid candidate digest and source identity',t=>{
  const {dir,meta}=fixture(t);
  assert.deepEqual(verifyCandidate(dir,candidate,sourceCommit),meta);
});
test('metadata check alone cannot detect modified bytes',t=>{
  const {dir,file}=fixture(t);
  appendFileSync(file,'extra');
  assert.doesNotThrow(()=>checkMetadata(dir,candidate,sourceCommit));
  assert.throws(()=>verifyCandidate(dir,candidate,sourceCommit),/SHA-256 mismatch/);
});
test('rejects wrong expected source commit',t=>{
  const {dir}=fixture(t);
  assert.throws(()=>verifyCandidate(dir,candidate,'b'.repeat(40)),/identity mismatch/);
});
test('rejects wrong candidate label',t=>{
  const {dir}=fixture(t);
  assert.throws(()=>verifyCandidate(dir,'ful-109-rc2',sourceCommit),/identity mismatch/);
});
test('rejects invalid candidate label',t=>{
  const {dir}=fixture(t);
  assert.throws(()=>verifyCandidate(dir,'../../elsewhere',sourceCommit),/Invalid candidate/);
});
test('rejects malformed digest',t=>{
  const {dir,meta,save}=fixture(t);
  save({...meta,sha256:'xyz'});
  assert.throws(()=>verifyCandidate(dir,candidate,sourceCommit),/Invalid archive digest/);
});
test('rejects altered checksum manifest',t=>{
  const {dir}=fixture(t);
  writeFileSync(join(dir,'SHA256SUMS'),'bad digest\n');
  assert.throws(()=>verifyCandidate(dir,candidate,sourceCommit),/manifest mismatch/);
});
test('rejects unexpected archive name',t=>{
  const {dir,meta,save}=fixture(t);
  save({...meta,archive:'other.zip'});
  assert.throws(()=>verifyCandidate(dir,candidate,sourceCommit),/identity mismatch/);
});
