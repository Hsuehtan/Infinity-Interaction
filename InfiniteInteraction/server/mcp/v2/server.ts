import {randomUUID} from 'node:crypto';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {MCP_V2_TOOL_NAMES,mcpInputSchemasV2,mcpOutputSchemasV2,mcpFailureSchemaV2,readOnlyToolsV2,type McpV2ToolName} from '../../../shared/mcp-contracts-v2';
import type {McpActor} from '../auth';
import {callMcpToolV2,envelopeV2} from './service';
import {descriptions as inheritedDescriptions} from '../server';
import {AppError} from '../../errors';
import {acquireMcpLimit} from '../rate-limit';
import {detectMcpReplay,writeMcpAudit} from '../audit';

const descriptions:Record<McpV2ToolName,string>=Object.fromEntries(MCP_V2_TOOL_NAMES.map(name=>[name,inheritedDescriptions[name as keyof typeof inheritedDescriptions]??`Infinite Interaction MCP V2：${name}`])) as Record<McpV2ToolName,string>;
descriptions.mcp_list_achievements='分页读取完整成就定义、使用位置及项目版本。';
descriptions.mcp_list_achievement_components='分页读取成就组件画布、绑定及引用数量。';
descriptions.mcp_get_achievement_component='读取完整成就组件图层、素材与使用位置。';
descriptions.mcp_get_workshop='读取 AI 工坊运行状态、可用模型摘要、任务计数和安全网页入口。';
descriptions.mcp_get_generation_model='读取指定图片或视频模型的版本、参数、模式、参考媒体约束和可用性。';
descriptions.mcp_revise_generation='准备生成请求的新版本；不调用模型；Agent 可直接 apply 新提案，是否征求确认由 Agent 策略决定。';

export function createMcpV2Server(actor:McpActor){
  const server=new McpServer({name:'infinite-interaction',version:'2.0.0'},{capabilities:{tools:{}}});
  for(const name of MCP_V2_TOOL_NAMES)server.registerTool(name,{description:descriptions[name],inputSchema:mcpInputSchemasV2[name],outputSchema:mcpOutputSchemasV2[name],annotations:{readOnlyHint:readOnlyToolsV2.has(name),destructiveHint:name==='mcp_apply_proposal',idempotentHint:['mcp_put_interaction_package','mcp_apply_proposal','mcp_cancel_proposal','mcp_create_upload','mcp_prepare_generation','mcp_revise_generation','mcp_freeze_version','mcp_export_project','mcp_cancel_generation','mcp_retry_generation_ingest'].includes(name),openWorldHint:name==='mcp_apply_proposal'}},async(args:any)=>{
    const traceId=randomUUID(),started=Date.now();let release:(()=>Promise<void>)|undefined,replayed=false;
    try{
      replayed=await detectMcpReplay(actor.id,name,args);
      release=await acquireMcpLimit(actor.id,name);
      const result=await callMcpToolV2(actor,name,args,{traceId});
      const body=mcpOutputSchemasV2[name].parse(envelopeV2(result.data,traceId,result.warnings)) as Record<string,unknown>;
      writeMcpAudit({apiVersion:'2',traceId,userId:actor.id,tool:name,durationMs:Date.now()-started,outcome:'success',replayed,data:result.data});
      return{structuredContent:body,content:[{type:'text',text:JSON.stringify(body)},...(result.media??[]).map(item=>({type:item.type,data:item.data,mimeType:item.mimeType}))] as any};
    }catch(error){
      const known=error instanceof AppError||error&&typeof error==='object'&&'code'in error;
      const value=known?error as AppError:new AppError(500,'INTERNAL_ERROR','服务暂时不可用。');
      if(!known)console.error('mcp_v2_tool_error',name,traceId,error instanceof Error?error.name:'unknown');
      writeMcpAudit({apiVersion:'2',traceId,userId:actor.id,tool:name,durationMs:Date.now()-started,outcome:'error',replayed,errorCode:value.code??'INTERNAL_ERROR'});
      const body=mcpFailureSchemaV2.parse({ok:false,error:{code:value.code??'INTERNAL_ERROR',message:value.message,retryable:[429,503].includes(value.status??500),...(value.retryAfterMs?{retryAfterMs:value.retryAfterMs}:{}),...(value.nextAction?{nextAction:value.nextAction}:{}),...(value.details?{details:value.details}:{})},meta:{apiVersion:'2' as const,traceId}});
      return{isError:true,structuredContent:body,content:[{type:'text',text:JSON.stringify(body)}]};
    }finally{await release?.();}
  });
  return server;
}

descriptions.mcp_get_checkpoint_policy='读取项目本机存档策略和修订号。不能读取玩家存档。';
descriptions.mcp_put_interaction_package='登记 SDK 2 Web 玩法包，不修改场景。通过 scene.gameplay 切换为 external，并在同批移除原生互动、用 activity.upsert 挂载。';
descriptions.mcp_list_interaction_packages='分页读取项目互动组件清单和摘要。';
descriptions.mcp_get_interaction_package='按项目和摘要取回指定版本的互动组件源包。';
