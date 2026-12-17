import React, {act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import ExternalAgentDialog from '../../app/infinite/ExternalAgentDialog';
import {api} from '../../app/infinite/client';

vi.mock('../../app/infinite/client',()=>({api:vi.fn()}));
(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
let host:HTMLDivElement,root:Root;
beforeEach(()=>{
  host=document.createElement('div');
  document.body.append(host);
  root=createRoot(host);
});
afterEach(()=>{
  act(()=>root.unmount());
  host.remove();
  vi.resetAllMocks();
});
const render=(open=true,proposalId:string|null=null)=>act(async()=>{
  root.render(<ExternalAgentDialog open={open} onOpenChange={vi.fn()} proposalId={proposalId} onApplied={vi.fn()}/>);
});
const click=(title:string)=>act(async()=>{
  [...document.querySelectorAll('button')].find(item=>item.textContent===title)!.click();
});
const conn=(id:string,days:number,revoked=false)=>({
  id,name:'剪辑助手',prefix:'prefix-'+id,expiresAt:new Date(Date.now()+days*86400000).toISOString(),
  lastUsedAt:null,revokedAt:revoked?new Date().toISOString():null
});
const items=[conn('A',90),conn('B',1),conn('C',-1),conn('D',-3,true)];

describe('external agent connections',()=>{
  it('separates revoked, expired and nearly expired connections and confirms a named target before revoking',async()=>{
    vi.mocked(api).mockResolvedValueOnce({items}).mockResolvedValueOnce(conn('B',1,true));
    await render();
    expect(document.querySelectorAll('tbody tr')).toHaveLength(4);
    for(const [label,id] of [['有效','A'],['已到期','C'],['已撤销','D'],['即将到期','B']]){
      await click(label+' 1');
      expect(document.querySelector('tbody')?.textContent).toContain('prefix-'+id);
      expect(document.querySelectorAll('tbody tr')).toHaveLength(1);
    }
    await click('撤销');
    const dialog=document.querySelector('[role=alertdialog]')!;
    expect(dialog.textContent).toContain('剪辑助手');
    expect(dialog.textContent).toContain('prefix-B');
    expect(dialog.textContent).toContain('提案将失效');
    await click('取消');
    expect(api).toHaveBeenCalledTimes(1);
    await click('撤销');
    await click('确认撤销');
    expect(api).toHaveBeenCalledWith('/api/account/mcp-tokens/B/revoke',{method:'POST',body:'{}'});
    await click('已撤销 2');
    expect(document.querySelectorAll('tbody tr')).toHaveLength(2);
  });

  it('does not retain the one-time credential in the list, browser storage or the next dialog',async()=>{
    const record=conn('E',90);
    vi.mocked(api).mockResolvedValueOnce({items:[]}).mockResolvedValueOnce({...record,token:'sample-private-value'}).mockResolvedValueOnce({items:[record]});
    await render();
    expect(document.querySelector('[name=name]')).toBeNull();
    await click('新建连接');
    expect(document.querySelector('.connection-filters')).toBeNull();
    expect(document.body.textContent).toContain('生成和发布');
    const input=document.querySelector<HTMLInputElement>('[name=name]')!;
    input.value='剪辑助手';
    await click('创建连接');
    expect(vi.mocked(api).mock.calls[1][1]?.body).toEqual(JSON.stringify({name:'剪辑助手',expiresInDays:90}));
    expect(document.body.textContent).toContain('sample-private-value');
    expect(localStorage.setItem).not.toHaveBeenCalled();
    await click('返回连接管理');
    expect(document.body.textContent).not.toContain('sample-private-value');
    expect(document.querySelector('tbody')?.textContent).toContain('prefix-E');
    await render(false);
    await render();
    expect(document.body.textContent).not.toContain('sample-private-value');
  });

  it('keeps proposal review independent of credential management and requires review before approval',async()=>{
    const proposal={id:'proposal',summary:'更改互动',kind:'edit',status:'pending',payloadHash:'frozen',changes:[],
      validation:{issues:[],canApprove:true},payload:{externalOperations:[{type:'interaction.review',interactionId:'a',note:'核对出口'}]}};
    vi.mocked(api).mockResolvedValueOnce(proposal).mockResolvedValueOnce({}).mockResolvedValueOnce({...proposal,status:'approved'});
    await render(true,'proposal');
    expect(api).toHaveBeenCalledTimes(1);
    expect(api).toHaveBeenCalledWith('/api/agent-proposals/proposal');
    expect(document.querySelector('.connection-manager')).toBeNull();
    await click('批准');
    expect(api).toHaveBeenCalledTimes(1);
    await act(async()=>document.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
    await click('批准');
    expect(api).toHaveBeenCalledWith('/api/agent-proposals/proposal/approve',{
      method:'POST',body:JSON.stringify({expectedPayloadHash:'frozen',confirmedInteractionIds:['a']})
    });
    expect(document.body.textContent).toContain('执行已批准提案');
  });
});
