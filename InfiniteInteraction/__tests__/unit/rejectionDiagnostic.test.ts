import {describe,expect,it} from 'vitest';
import {rejectionDiagnostic} from '../../server/models/generic/rejection-diagnostic';
describe('safe provider rejection diagnostics',()=>{
 it.each([
  ['first and last frame dimensions must match','image_dimensions'],
  ['insufficient balance','balance_or_quota'],
  ['payload too large','payload_size'],
  ['too many requests','rate_limit'],
  ['invalid API key','authentication'],
  ['content policy violation','content_policy'],
  ['unexpected request failure','unclassified'],
 ])('classifies %s without returning response content',(message,category)=>{
  expect(rejectionDiagnostic(400,Buffer.from(JSON.stringify({error:{message},token:'test-secret',url:'https://example.invalid/private?key=test-secret'})))).toEqual({httpStatus:400,category});
 });
 it('does not echo malformed responses',()=>expect(rejectionDiagnostic(429,Buffer.from('not-json test-secret'))).toEqual({httpStatus:429,category:'unclassified'}));
});
