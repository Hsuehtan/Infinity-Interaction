'use client';
import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy, Link, Plus, X } from 'lucide-react';
import { FormField, Notice, Toolbar } from '@/app/_components/ui/surface';
import { Input } from '@/app/_components/ui/input';
import { Button } from '@/app/_components/ui/button';
import { useConfirmation } from '@/app/_components/ui/confirmation';
import * as Dialog from '@/app/_components/ui/dialog';
import { api } from './client';
import './agent-connections.css';

type Connection = {
  id:string;
  name:string;
  prefix:string;
  expiresAt:string;
  lastUsedAt:string|null;
  revokedAt:string|null;
};
const labels = {all:'全部',active:'有效',soon:'即将到期',expired:'已到期',revoked:'已撤销'};
type Filter = keyof typeof labels;
const week = 7 * 24 * 60 * 60 * 1000;
function statusOf(connection:Connection, now:number): Exclude<Filter,'all'> {
  if (connection.revokedAt) return 'revoked';
  const remaining = Date.parse(connection.expiresAt) - now;
  return remaining <= 0 ? 'expired' : remaining <= week ? 'soon' : 'active';
}
const timestamp = new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const date = (value:string) => timestamp.format(new Date(value));
const endpoint = '/api/account/mcp-tokens';

function ConnectionList({connections,onRevoke}:{connections:Connection[];onRevoke:(item:Connection)=>void}) {
  const [filter,setFilter]=useState<Filter>('all');
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    const timer=window.setInterval(()=>setNow(Date.now()),30000);
    return ()=>window.clearInterval(timer);
  },[]);
  const statuses = connections.map(item=>({item,status:statusOf(item,now)}));
  const filtered = statuses.filter(row=>filter==='all' || row.status===filter);
  return <>
    <Toolbar className="connection-filters" role="group" aria-label="按连接状态筛选">
      {(Object.keys(labels) as Filter[]).map(key=>
        <Button key={key} size="sm" variant="ghost" aria-pressed={key===filter} onClick={()=>setFilter(key)}>
          {labels[key]} <span>{key==='all'?statuses.length:statuses.filter(row=>row.status===key).length}</span>
        </Button>
      )}
    </Toolbar>
    {filtered.length ? <div className="connection-table-wrap">
      <table className="connection-table" aria-label="连接管理">
        <thead><tr><th>连接名称</th><th>状态</th><th>到期时间</th><th>操作</th></tr></thead>
        <tbody>{filtered.map(({item,status})=><tr key={item.id}>
          <th scope="row"><strong title={item.name}>{item.name}</strong><code>{item.prefix}…</code></th>
          <td><span className="connection-status" data-status={status}>{labels[status]}</span></td>
          <td><time dateTime={item.expiresAt}>{date(item.expiresAt)}</time></td>
          <td>{item.revokedAt?'—':<Button size="sm" onClick={()=>onRevoke(item)} aria-label={'撤销连接 '+item.name+' '+item.prefix}>撤销</Button>}</td>
        </tr>)}</tbody>
      </table>
    </div>:<p className="connection-empty" role="status">{connections.length?'当前筛选下没有连接':'尚未创建外部 Agent 连接'}</p>}
    <p className="muted">7 天内到期的连接归入「即将到期」。时间按本机时区显示。</p>
  </>;
}

export default function AgentConnections({onOpenChange}:{onOpenChange:(open:boolean)=>void}) {
  const [items,setItems] = useState<Connection[]>([]);
  const [loading,setLoading] = useState(true);
  const [loadAttempt,setLoadAttempt] = useState(0);
  const [creating,setCreating] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [revealed,setRevealed] = useState<string|null>(null);
  const [copied,setCopied] = useState(false);
  const {confirm,confirmation} = useConfirmation();
  useEffect(()=>{
    let mounted=true;
    setLoading(true);
    setError('');
    api<{items:Connection[]}>(endpoint)
      .then(data=>{if(mounted)setItems(data.items);})
      .catch(e=>{if(mounted)setError(e instanceof Error?e.message:'连接载入失败。');})
      .finally(()=>{if(mounted)setLoading(false);});
    return ()=>{mounted=false;};
  },[loadAttempt]);

  const revoke = (item:Connection) => {
    void confirm({
      title:'撤销「'+item.name+'」连接？',
      description:'凭证前缀 '+item.prefix+'…，到期时间 '+date(item.expiresAt)+'，'+(item.lastUsedAt?'上次使用 '+date(item.lastUsedAt):'尚未使用')+'。撤销后此连接无法再访问项目，其待处理或已批准但未执行的提案将失效。',
      confirmLabel:'确认撤销',
      destructive:true,
      onAccept:async()=>{
        const revoked=await api<Connection>(endpoint+'/'+encodeURIComponent(item.id)+'/revoke',{method:'POST',body:'{}'});
        setItems(current=>current.map(existing=>existing.id===item.id?revoked:existing));
      }
    });
  };
  const create = async (event:React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || revealed) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const {token,...metadata}=await api<Connection & {token:string}>(endpoint,{
        method:'POST',body:JSON.stringify({name:form.get('name'),expiresInDays:Number(form.get('days'))})
      });
      setItems(current=>[metadata,...current]);
      setRevealed(token);
    } catch(e) {setError(e instanceof Error?e.message:'创建失败。');}
    finally {setBusy(false);}
  };
  const copy = async () => {
    if (!revealed) return;
    try {
      await navigator.clipboard.writeText(revealed);
      setCopied(true);
      setError('');
    } catch {setError('浏览器无法写入剪贴板，请选中凭证后手动复制。');}
  };

  return <Dialog.Root open onOpenChange={value=>{if(!busy)onOpenChange(value);}}>
    <Dialog.Portal><Dialog.Overlay/><Dialog.Content className="agent-dialog agent-connections">
      <header><Dialog.Title><Link size={20}/>{creating?'新建连接':'外部 Agent 连接'}</Dialog.Title>
        <Dialog.Close asChild><Button variant="ghost" size="sm" aria-label="关闭" disabled={busy}><X size={18}/></Button></Dialog.Close>
      </header>
      <Dialog.Description>连接可直接操作当前及未来的全部项目，包括生成和发布。请仅授权可信工具，并在 Agent 中配置运行与确认策略。</Dialog.Description>
      {error&&<Notice>{error}{!creating&&<Button size="sm" onClick={()=>setLoadAttempt(x=>x+1)}>重试</Button>}</Notice>}
      {creating ? <>
        {revealed ? <section className="token-reveal" role="status">
          <strong>请立即复制，返回或关闭后不再显示</strong>
          <code>{revealed}</code>
          <Button variant="primary" onClick={()=>void copy()}>{copied?<Check size={16}/>:<Copy size={16}/>}{copied?'已复制':'复制 Token'}</Button>
        </section>:<form className="agent-create" onSubmit={create}>
          <FormField>连接名称<Input name="name" required maxLength={120} placeholder="我的 Codex" disabled={busy}/></FormField>
          <FormField>有效期（天）<Input name="days" type="number" min={1} max={365} defaultValue={90} required disabled={busy}/></FormField>
          <p className="muted">有效期为 1 至 365 天。Token 只显示一次，请存入客户端安全配置。</p>
          <Button type="submit" variant="primary" disabled={busy}>{busy?'正在创建…':'创建连接'}</Button>
        </form>}
        <Button variant="ghost" className="connection-back" disabled={busy} onClick={()=>{
          setRevealed(null);setCopied(false);setCreating(false);setError('');
        }}><ArrowLeft size={16}/>返回连接管理</Button>
      </> : loading ? <p role="status">正在载入连接…</p> : !error && <div className="connection-manager">
        <Button className="connection-add" variant="primary" onClick={()=>setCreating(true)}><Plus size={16}/>新建连接</Button>
        <ConnectionList connections={items} onRevoke={revoke}/>
      </div>}
      <div className="connection-endpoints">
        <p>MCP V1　<code>{window.location.origin}/api/mcp</code></p>
        <p>MCP V2　<code>{window.location.origin}/api/mcp/v2</code></p>
      </div>
      {confirmation}
    </Dialog.Content></Dialog.Portal>
  </Dialog.Root>;
}
