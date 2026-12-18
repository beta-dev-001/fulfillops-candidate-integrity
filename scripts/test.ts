import {spawnSync} from 'node:child_process';
import {walk} from './files.ts';
const files=['apps','packages'].flatMap(walk).filter(file=>file.endsWith('.test.ts')).sort();
const result=spawnSync(process.execPath,['--test',...files],{stdio:'inherit'});
process.exitCode=result.status??1;
