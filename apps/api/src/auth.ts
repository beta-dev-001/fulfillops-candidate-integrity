import { DomainError } from '../../../packages/domain/src/errors.ts';
import type { Actor } from '../../../packages/domain/src/types.ts';
const accounts: Record<string,Actor> = {
  'northstar-demo':{tenantId:'northstar',actorId:'northstar-operator',role:'operator'},
  'harbor-demo':{tenantId:'harbor',actorId:'harbor-operator',role:'operator'},
  'northstar-viewer':{tenantId:'northstar',actorId:'northstar-viewer',role:'viewer'}
};
export function authenticate(authorization: string | undefined): Actor {
  const match=authorization?.match(/^Bearer ([A-Za-z0-9-]+)$/);
  const actor=match && Object.hasOwn(accounts,match[1]) ? accounts[match[1]] : undefined;
  if(!actor) throw new DomainError('UNAUTHORIZED','Provide a valid local demo token',401);
  return {...actor};
}
