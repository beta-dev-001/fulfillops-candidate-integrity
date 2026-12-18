import type { IncomingMessage,ServerResponse } from 'node:http';
import { DomainError } from '../../../packages/domain/src/errors.ts';
export function json(res: ServerResponse,status: number,value: unknown): void {
  const body=JSON.stringify(value);
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(body);
}
export async function readJson(req: IncomingMessage): Promise<unknown> {
  if(!req.headers['content-type']?.startsWith('application/json')) throw new DomainError('CONTENT_TYPE','Expected application/json',415);
  const chunks: Buffer[]=[];
  let size=0;
  for await(const chunk of req) {
    size+=chunk.length;
    if(size>65536) throw new DomainError('PAYLOAD_TOO_LARGE','Request body exceeds 64 KiB',413);
    chunks.push(Buffer.from(chunk));
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new DomainError('INVALID_JSON','Malformed JSON request',400); }
}
export function sendError(res: ServerResponse,error: unknown): void {
  if(error instanceof DomainError) json(res,error.status,{error:{code:error.code,message:error.message,details:error.details}});
  else {
    console.error('Unexpected request error',error);
    json(res,500,{error:{code:'INTERNAL_ERROR',message:'Unexpected server error'}});
  }
}
