import {z} from 'zod';
import {authenticateMcp,checkMcpRequest} from '@/server/mcp/auth';
import {publicError,requireCondition} from '@/server/errors';
import {receiveUpload} from '@/server/assets';
import {database} from '@/server/db';
import {deleteMedia} from '@/server/storage';
export const runtime='nodejs';export const dynamic='force-dynamic';
export async function PUT(request:Request,{params}:{params:Promise<{uploadId:string}>}){try{checkMcpRequest(request);const actor=await authenticateMcp(request),{uploadId}=await params;requireCondition(z.uuid().safeParse(uploadId).success,404,'NOT_FOUND','上传不存在。');const {rows:[upload]}=await database().query('SELECT * FROM mcp_uploads WHERE id=$1 AND user_id=$2',[uploadId,actor.id]);requireCondition(upload&&upload.token_id===actor.tokenId,404,'NOT_FOUND','上传不存在。');const result=await receiveUpload(actor,upload.project_id,upload.asset_id,request);const {rows:[asset]}=await database().query('SELECT * FROM assets WHERE id=$1',[upload.asset_id]);if(asset.status!=='pending'&&asset.content_hash!==upload.expected_hash){await database().query("UPDATE assets SET status='failed',error='上传内容 SHA-256 与声明不符。',updated_at=now() WHERE id=$1",[asset.id]);await deleteMedia(asset.storage_key).catch(()=>{});requireCondition(false,400,'HASH_MISMATCH','上传内容 SHA-256 与声明不符。');}await database().query('UPDATE mcp_uploads SET bytes_received=$2 WHERE id=$1',[uploadId,asset.expected_bytes]);return Response.json(result,{status:202,headers:{'Cache-Control':'no-store'}});}catch(error){return publicError(error);}}
