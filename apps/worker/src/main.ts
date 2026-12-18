import { openDatabase } from '../../../packages/storage/src/database.ts';
import { drain } from './queue.ts';

const db=openDatabase();
let stopped=false;
function stop() {
  if(stopped) return;
  stopped=true;
  clearInterval(timer);
  db.close();
}
function tick() {
  try {
    const result=drain(db);
    if(result.processed||result.failed) console.log(JSON.stringify({component:'worker',...result}));
  } catch(error) { console.error('Worker tick failed:',error); process.exitCode=1; }
}
let timer: ReturnType<typeof setInterval> | undefined;
if(process.argv.includes('--once')) {
  tick();
  stop();
} else {
  console.log('FulfillOps worker running; polling outbox every second');
  tick();
  timer=setInterval(tick,1000);
  process.on('SIGINT',stop);
  process.on('SIGTERM',stop);
}
