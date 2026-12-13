// @vitest-environment node
import {it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import {gptImage2V3,gptImage2V4,gptImage2V5,gptImage2V6,gptImage2V7} from '../../server/models/adapters/tuzi/gpt-image-2';
import {tuziProvider} from '../../server/models/adapters/tuzi/provider';
import {serializeAdapterRequest} from '../../server/models/adapters/serialize';
import {effectiveParameters,type GenericInput} from '../../shared/generic/contracts';
import {composerMedia} from '../../shared/generic/composer-parameters';
it('allows the supplier CDN origin observed in production logs',()=>{
 expect(tuziProvider.resultOrigins).toContain('https://apioss20.sydney-ai.com');
 expect(tuziProvider.resultOrigins).toContain('https://apioss37.sydney-ai.com');
});
it('encodes every reference in order as repeated image files and retains resolution pricing',async()=>{
 const media=Array.from({length:12},(_,i)=>({assetId:randomUUID(),refKey:randomUUID(),role:'reference_image' as const,mime:'image/png',bytes:1,durationMs:0,sha256:'a'.repeat(64),dataUrl:`data:image/png;base64,${Buffer.from([i]).toString('base64')}`}));
 const input:GenericInput={schemaVersion:3,modelId:gptImage2V5.modelId,outputKind:'image',mode:'reference',prompt:'two references',parameters:effectiveParameters(gptImage2V5.capability,{resolution:'2K',quality:'auto'}),media,referenceSelections:[]};
 const prepared=gptImage2V5.prepare!(input,media.map(m=>({assetId:m.assetId,refKey:m.refKey,role:m.role,mime:m.mime,bytes:m.bytes,durationMs:m.durationMs,sha256:m.sha256})));expect(prepared.media).toHaveLength(12);expect(JSON.stringify(prepared)).not.toContain('base64');expect(gptImage2V5.estimate!(prepared).exactMicroYuan).toBe(120000);
 const request=gptImage2V5.submit(input,media);expect(request.path).toBe('v1/images/edits');const wire=await serializeAdapterRequest(request);
 const form=await new Response(new Uint8Array(wire.body!),{headers:{'content-type':wire.contentType}}).formData();
 expect(form.get('quality')).toBe('auto');expect(form.get('size')).toBe('2048x2048');expect(form.get('prompt')).toBe(input.prompt);expect(form.getAll('image')).toHaveLength(12);
 for(const [i,file] of form.getAll('image').entries())expect(new Uint8Array(await (file as File).arrayBuffer())).toEqual(new Uint8Array([i]));
 expect(()=>gptImage2V5.prepare!({...input,media:[...media,media[0]]},[...media,media[0]])).toThrow();
 expect(()=>gptImage2V3.prepare!(input,media)).toThrow();
 const historical=gptImage2V4.submit(input,media);expect((historical.body as {fields:{quality:string}}).fields.quality).toBe('2k');
});
it('repairs stale first/last-frame roles without dropping material identity or frozen history',()=>{
 const media=[{assetId:randomUUID(),refKey:randomUUID(),role:'first_frame' as const},{assetId:randomUUID(),refKey:randomUUID(),role:'last_frame' as const}];
 expect(composerMedia(gptImage2V5.capability,'reference',media)).toEqual(media.map(m=>({...m,role:'reference_image'})));
 expect(media[0].role).toBe('first_frame');
});
it('uses Tuzi async submission and recovers the completed image result',()=>{
 const input:GenericInput={schemaVersion:3,modelId:gptImage2V6.modelId,outputKind:'image',mode:'text',prompt:'async image',parameters:effectiveParameters(gptImage2V6.capability,{resolution:'1K',ratio:'1:1',quality:'auto',output_format:'png'}),media:[],referenceSelections:[]};
 const submit=gptImage2V6.submit(input,[]);
 expect(submit.path).toBe('async/v1/images/generations');
 expect(gptImage2V6.taskId!({id:'provider-task-1'})).toBe('provider-task-1');
 expect(gptImage2V6.query!('provider-task-1')).toEqual({method:'GET',path:'get-async?id=provider-task-1'});
 expect(gptImage2V6.state!({id:'provider-task-1',status:'not_start'},'provider-task-1')).toBe('queued');
 expect(gptImage2V6.state!({id:'provider-task-1',status:'in_progress'},'provider-task-1')).toBe('running');
 const completed={id:'provider-task-1',status:'completed',status_code:200,result:JSON.stringify({data:[{url:'https://api.tu-zi.com/result.png'}]})};
 expect(gptImage2V6.state!(completed,'provider-task-1')).toBe('succeeded');
 expect(gptImage2V6.result(input,completed)).toEqual({format:'url',value:'https://api.tu-zi.com/result.png'});
 expect(gptImage2V6.state!({...completed,status_code:500},'provider-task-1')).toBe('failed');
 expect(()=>gptImage2V6.state!(completed,'another-task')).toThrow('Task ID mismatch');
});
it('keeps multipart references while moving the edits request behind Tuzi async',()=>{
 const media=[{assetId:randomUUID(),refKey:randomUUID(),role:'reference_image' as const,mime:'image/png',bytes:1,durationMs:0,sha256:'a'.repeat(64),dataUrl:'data:image/png;base64,AA=='}];
 const input:GenericInput={schemaVersion:3,modelId:gptImage2V6.modelId,outputKind:'image',mode:'reference',prompt:'async reference',parameters:effectiveParameters(gptImage2V6.capability,{resolution:'1K',ratio:'1:1',quality:'auto',output_format:'png'}),media,referenceSelections:[]};
 const request=gptImage2V6.submit(input,media);
 expect(request.path).toBe('async/v1/images/edits');
 expect(request.encoding).toBe('multipart');
});
it('uses the current synchronous image path with deterministic recovery',()=>{
 const input:GenericInput={schemaVersion:3,modelId:gptImage2V7.modelId,outputKind:'image',mode:'text',prompt:'recoverable image',parameters:effectiveParameters(gptImage2V7.capability,{resolution:'1K',ratio:'16:9',quality:'auto',output_format:'png'}),media:[],referenceSelections:[]};
 expect(gptImage2V7.submit(input,[]).path).toBe('v1/images/generations');
 expect(gptImage2V7.submissionRecovery?.header).toBe('X-Request-Id');
 expect(gptImage2V7.submissionRecovery?.request('job-1')).toEqual({method:'GET',path:'log/get-request?id=job-1'});
 expect(gptImage2V7.submissionRecovery?.state({status:'processing_or_not_found'},'job-1')).toBe('pending');
 expect(gptImage2V7.submissionRecovery?.state({status:'succeeded',request_id:'job-1',data:[{url:'https://api.tu-zi.com/result.png'}]},'job-1')).toBe('succeeded');
 expect(gptImage2V7.result(input,{status:'succeeded',data:[{url:'https://api.tu-zi.com/result.png'}]})).toEqual({format:'url',value:'https://api.tu-zi.com/result.png'});
 expect(gptImage2V7.submissionRecovery?.state({status:'failed'},'job-1')).toBe('failed');
});
