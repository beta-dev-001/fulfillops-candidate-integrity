import { readdirSync } from 'node:fs';
import { join } from 'node:path';
export function walk(directory: string): string[] {
  return readdirSync(directory,{withFileTypes:true}).flatMap(entry=>{
    const path=join(directory,entry.name);
    if(entry.name==='node_modules'||entry.name.startsWith('.'))return [];
    return entry.isDirectory()?walk(path):[path];
  });
}
