import {spawnSync} from 'node:child_process';
import {walk} from './files.ts';
const files=['apps','packages','scripts'].flatMap(walk).filter(file=>/\.(js|ts)$/.test(file)).sort();
for(const file of files){
  const check=spawnSync(process.execPath,['--check',file],{stdio:'inherit'});
  if(check.status!==0)process.exit(check.status??1);
}
console.log('Syntax check passed for '+files.length+' JavaScript and TypeScript files.');
