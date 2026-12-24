import {localAssetId} from './local-asset';
import {z} from 'zod';

const referenceId=z.string().min(1).max(100).regex(/^[a-zA-Z0-9:_-]+$/);
const title=z.string().trim().min(1).max(120);
const assetIds=z.array(localAssetId).superRefine((ids,context)=>{
  if(new Set(ids).size!==ids.length)context.addIssue({code:'custom',message:'同一设定不能重复引用素材。'});
});

const completeBase={
  schemaVersion:z.literal(2),id:referenceId,name:title,
  description:z.string().trim().min(1).max(10000),assetIds:assetIds.min(1),
};
const complete=(category:'person'|'scene'|'voice'|'prop')=>z.object({
  ...completeBase,category:z.literal(category),details:z.object({}).strict(),
}).strict();
export const completeReferenceSchema=z.discriminatedUnion('category',[
  complete('person'),complete('scene'),complete('voice'),complete('prop'),
]);

export const referenceReadSchema=completeReferenceSchema;
export type Reference=z.infer<typeof completeReferenceSchema>;
