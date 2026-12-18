import { spawn,spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const seed=spawnSync(process.execPath,['scripts/seed.ts'],{cwd:root,stdio:'inherit'});
if(seed.status!==0)process.exit(seed.status??1);
const children=['apps/api/src/server.ts','apps/worker/src/main.ts'].map(file=>spawn(process.execPath,[file],{cwd:root,stdio:'inherit'}));
let stopping=false;
function stop(code=0){
  if(stopping)return;
  stopping=true;process.exitCode=code;
  for(const child of children) child.kill();
}
for(const child of children){
  child.on('error',error=>{console.error(error);stop(1);});
  child.on('exit',code=>{if(!stopping)stop(code??1);});
}
process.on('SIGINT',()=>stop());process.on('SIGTERM',()=>stop());
