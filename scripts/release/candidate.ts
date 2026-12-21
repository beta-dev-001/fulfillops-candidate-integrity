import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,appendFileSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';

export const archiveName='fulfillops-source.zip';
export const labelPattern=/^[a-z0-9][a-z0-9._-]{0,48}$/;
const shaPattern=/^[a-f0-9]{40}$/;
const digestPattern=/^[a-f0-9]{64}$/;
export const sha256=(file:string)=>createHash('sha256').update(readFileSync(file)).digest('hex');

export function checkMetadata(dir:string,label:string,commit:string) {
  if(!labelPattern.test(label)) throw Error('Invalid candidate label');
  if(!shaPattern.test(commit)) throw Error('Invalid source commit');
  const meta=JSON.parse(readFileSync(join(dir,'release.json'),'utf8'));
  if(meta.candidate!==label || meta.sourceCommit!==commit || meta.archive!==archiveName)
    throw Error('Candidate identity mismatch');
  if(typeof meta.sha256!=='string' || !digestPattern.test(meta.sha256))
    throw Error('Invalid archive digest');
  const manifest=readFileSync(join(dir,'SHA256SUMS'),'utf8');
  if(manifest!==meta.sha256+'  '+archiveName+'\n') throw Error('Checksum manifest mismatch');
  return meta;
}
export function verifyCandidate(dir:string,label:string,commit:string) {
  const meta=checkMetadata(dir,label,commit);
  if(sha256(join(dir,archiveName))!==meta.sha256) throw Error('Archive SHA-256 mismatch');
  return meta;
}
export function packCandidate(dir:string,label:string,commit:string) {
  if(!labelPattern.test(label)||!shaPattern.test(commit)) throw Error('Invalid candidate identity');
  const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  if(head!==commit) throw Error('Checked-out commit differs from requested source');
  mkdirSync(dir,{recursive:true});
  execFileSync('git',['archive','--format=zip','--output='+join(dir,archiveName),head]);
  const digest=sha256(join(dir,archiveName));
  writeFileSync(join(dir,'SHA256SUMS'),digest+'  '+archiveName+'\n');
  writeFileSync(join(dir,'release.json'),JSON.stringify({
    candidate:label,sourceCommit:commit,archive:archiveName,sha256:digest
  },null,2)+'\n');
  return verifyCandidate(dir,label,commit);
}

if(import.meta.main) {
  const action=process.argv[2];
  const dir='candidate';
  const label=process.env.CANDIDATE_LABEL??'';
  const commit=process.env.GITHUB_SHA??'';
  try {
    if(action==='pack') console.log('PACKED',JSON.stringify(packCandidate(dir,label,commit)));
    else if(action==='metadata') console.log('IDENTITY PASS',JSON.stringify(checkMetadata(dir,label,commit)));
    else if(action==='verify') console.log('INTEGRITY PASS',JSON.stringify(verifyCandidate(dir,label,commit)));
    else if(action==='tamper') {
      appendFileSync(join(dir,archiveName),'NEGATIVE-CONTROL');
      console.log('Controlled corruption applied after checksums were generated');
    } else throw Error('Expected pack, metadata, verify or tamper');
  } catch(error) {
    console.error(error instanceof Error?error.message:String(error));
    process.exitCode=1;
  }
}
