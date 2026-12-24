'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Monitor, Smartphone, Square } from 'lucide-react';
import * as Dialog from '@/app/_components/ui/dialog';
import { Button } from '@/app/_components/ui/button';
import { FormField, Card, Notice, Toolbar } from '@/app/_components/ui/surface';
import { Input, Select } from '@/app/_components/ui/input';
import ProjectCover from './ProjectCover';
import type { CloudProject, Operation } from './model';

type Values = CloudProject['settings'] & {title:string};
type Attempt = {
  settings?:{input:Values;expected:Values};
};
type Props = {
  trackDraft(operations:Operation[]):void;
  project:CloudProject;
  saving:boolean;
  hasPendingSave?:boolean;
  onRun(operations:Operation[]):Promise<boolean>;
  registerLeaveGuard?:(guard:(()=>Promise<boolean>)|null)=>void;
  onDirtyChange?:(dirty:boolean)=>void;
};
const ratios = {'16:9':Monitor, '9:16':Smartphone, '1:1':Square};
const languages = new Map([
  ['zh-CN','简体中文'], ['zh-TW','繁體中文'], ['en-US','英语（美国）'], ['en-GB','英语（英国）'],
  ['ja-JP','日语'], ['ko-KR','韩语'], ['fr-FR','法语'], ['es-ES','西班牙语'], ['de-DE','德语']
]);
const same = (a:Values,b:Values) => a.title===b.title && a.ratio===b.ratio && a.language===b.language;
function validLanguage(value:string) {
  if (/^x(?:-[a-z0-9]{1,8})+$/i.test(value)) return true;
  try { return Intl.getCanonicalLocales(value).length === 1; }
  catch { return false; }
}

export default function ProjectSettings({project,saving,hasPendingSave=false,onRun,registerLeaveGuard,onDirtyChange,trackDraft}:Props) {
  const server=useMemo<Values>(()=>({title:project.title,ratio:project.settings.ratio,language:project.settings.language}),
    [project.title,project.settings.ratio,project.settings.language]);
  const [edit,setEdit] = useState<{baseline:Values;values:Values}|null>(null);
  const failedAttempt = useRef<Attempt|null>(null);
  const wasPending = useRef(false);
  const [failure,setFailure] = useState('');
  const [submitting,setSubmitting] = useState(false);
  const [leaving,setLeaving] = useState(false);
  const pending = useRef<((allowed:boolean)=>void)|null>(null);
  const accepted = useRef(false);
  const languageInput = useRef<HTMLInputElement>(null);
  const values = edit?.values ?? server;
  const stale = !!edit && !same(server,edit.baseline);
  const dirty = !!edit;
  useEffect(()=>{
    if(dirty)trackDraft([{type:'project.rename',title:values.title},{type:'project.settings',ratio:values.ratio,language:values.language}]);
    return ()=>trackDraft([]);
  },[dirty,values,trackDraft]);
  const subjects = '项目设置';
  const busy = saving || submitting;
  // The global recovery action replays the original immutable command. An
  // author can continue typing while that request is awaiting a retry.
  useEffect(()=>{
    if (hasPendingSave) { wasPending.current=true; return; }
    if (!wasPending.current || busy) return;
    wasPending.current=false;
    setFailure('');
    if (!failedAttempt.current) return;
    const {settings}=failedAttempt.current;
    if (settings && same(settings.expected,server)) {
      setEdit(current=>!current || same(current.values,settings.input) || same(current.values,server)
        ? null : {baseline:server,values:current.values});
    }
    failedAttempt.current=null;
  },[hasPendingSave,busy,server]);
  const invalidLanguage = values.language !== server.language && !validLanguage(values.language.trim());
  const invalid = !values.title.trim() || invalidLanguage;
  const change = (partial:Partial<Values>, baseline = edit?.baseline ?? server) => {
    const next = {...values,...partial};
    accepted.current = false;
    setEdit(!hasPendingSave && (same(next,server) || same(next,baseline)) ? null : {baseline,values:next});
    setFailure('');
  };
  const reload = () => {setEdit(null);setFailure('');};
  const merge = () => {
    if(!edit)return;
    change({
      title:values.title===edit.baseline.title ? server.title : values.title,
      ratio:values.ratio===edit.baseline.ratio ? server.ratio : values.ratio,
      language:values.language===edit.baseline.language ? server.language : values.language
    }, server);
  };
  useEffect(() => {onDirtyChange?.(dirty);}, [dirty,onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  useEffect(() => () => pending.current?.(false), []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event:BeforeUnloadEvent) => {event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return () => window.removeEventListener('beforeunload',warn);
  }, [dirty]);
  useEffect(() => {
    registerLeaveGuard?.(() => {
      if (accepted.current || !dirty) return Promise.resolve(true);
      if (busy || pending.current) return Promise.resolve(false);
      return new Promise<boolean>(resolve => {pending.current=resolve;setLeaving(true);});
    });
    return () => registerLeaveGuard?.(null);
  }, [dirty,busy,registerLeaveGuard]);
  const finishLeave = (allowed:boolean) => {
    if (allowed) {accepted.current=true;reload();}
    setLeaving(false);
    pending.current?.(allowed);
    pending.current=null;
  };
  const submit = async (operations:Operation[],attempt:Attempt) => {
    try {
      if (await onRun(operations)) {failedAttempt.current=null;return true;}
    } catch { /* Keep both drafts available for another attempt. */ }
    failedAttempt.current=attempt;
    return false;
  };
  const save = async () => {
    if (busy || hasPendingSave || (edit && (stale || invalid))) return;
    const operations:Operation[] = [];
    const attempt:Attempt={};
    if (edit) {
      const title=values.title.trim();
      const language=values.language===server.language ? server.language : values.language.trim();
      const ratio=values.ratio;
      operations.push({type:'project.rename',title},{type:'project.settings',ratio,language});
      attempt.settings={input:values,expected:{title,ratio,language}};
    }
    if (!operations.length) return;
    setSubmitting(true);
    setFailure('');
    try {
      const ok = await submit(operations,attempt);
      if (ok) {
        if (pending.current) finishLeave(true);
        else reload();
      } else setFailure('保存未完成，当前输入仍保留，请重试。');
    } finally {setSubmitting(false);}
  };

  return <>
    <Card as="section" className="project-preferences">
      <div className="project-pref-heading"><h2>项目设置</h2><span role="status" data-dirty={!!edit}>{submitting&&edit?'保存中…':edit?'未保存':'已保存'}</span></div>
      {hasPendingSave&&!busy&&<Notice tone="warning">上次保存未完成。请在页面顶部重试保存或重新载入。重试只会提交上次的内容，后续输入会留在表单中。</Notice>}
      {stale && <Notice tone="warning">
        <strong>项目设置已在其他操作中变化。</strong>
        <p>磁盘为「{server.title}」 · {server.ratio} · {server.language}。保留输入会载入磁盘未编辑的字段，再由你核对并保存。</p>
        <Toolbar><Button disabled={busy||hasPendingSave} onClick={merge}>保留输入</Button><Button disabled={busy||hasPendingSave} onClick={reload}>重新载入</Button></Toolbar>
      </Notice>}
      <div className="project-pref-layout">
        <form className="settings-form" onSubmit={event=>{event.preventDefault();void save();}}>
          <FormField>项目名称<Input name="title" value={values.title} onChange={event=>change({title:event.target.value})} required maxLength={120} disabled={busy}/></FormField>
          <fieldset className="project-ratios" disabled={busy}>
            <legend>画幅</legend>
            <Toolbar>{(Object.keys(ratios) as Values['ratio'][]).map(ratio=>{
              const Icon=ratios[ratio];
              return <Button type="button" key={ratio} name="ratio" value={ratio} aria-pressed={ratio===values.ratio} onClick={()=>change({ratio})}><Icon size={15}/>{ratio}</Button>;
            })}</Toolbar>
          </fieldset>
          <div className="project-language">
            <FormField>语言<Select value={languages.has(values.language)?values.language:''} onChange={event=>{
              if(event.target.value)change({language:event.target.value});
              else languageInput.current?.select();
            }} disabled={busy}>
              {[...languages].map(([code,name])=><option key={code} value={code}>{name}</option>)}
              <option value="">自定义</option>
            </Select></FormField>
            <FormField>语言标识<Input name="language" ref={languageInput} value={values.language} onChange={event=>change({language:event.target.value})} required maxLength={20} disabled={busy} aria-invalid={invalidLanguage} aria-describedby="project-language-hint"/></FormField>
          </div>
          <small id="project-language-hint" role={invalidLanguage?'alert':undefined}>{invalidLanguage?'语言标识无效，请使用 zh-CN、en 或 ja-JP 等格式。':'可从列表选择，或直接输入其他语言标识。'}</small>
          {failure && !hasPendingSave && <Notice>{failure}</Notice>}
          <Button type="submit" variant="primary" disabled={busy || hasPendingSave || stale || invalid || !edit} className="primary">{submitting?'保存中…':'保存设置'}</Button>
        </form>
        <figure className="project-ratio-preview">
          <figcaption>画幅预览 <strong>{values.ratio}</strong></figcaption>
          <div><div data-ratio={values.ratio} style={{aspectRatio:values.ratio.replace(':','/')}}><ProjectCover project={project}/></div></div>
        </figure>
      </div>
    </Card>
    <Dialog.Root open={leaving} onOpenChange={open=>{if(!open&&!busy)finishLeave(false);}}>
      <Dialog.Portal><Dialog.Overlay/><Dialog.Content>
        <Dialog.Title>保存{subjects}？</Dialog.Title>
        <Dialog.Description>{hasPendingSave&&!busy?'保存未完成。请选择「继续编辑」，在页面顶部重试保存或重新载入，再切换页面。':stale?'磁盘设置已变化，请继续编辑并核对冲突。':invalid?'请继续编辑，检查项目名称和语言标识。':subjects+'还有未保存的修改。'}</Dialog.Description>
        {failure && !hasPendingSave && <Notice>{failure}</Notice>}
        <footer>
          <Button disabled={busy} onClick={()=>finishLeave(false)}>继续编辑</Button>
          <Button disabled={busy||hasPendingSave} onClick={()=>finishLeave(true)}>放弃修改</Button>
          <Button variant="primary" disabled={busy||hasPendingSave||stale||invalid} onClick={()=>void save()}>{submitting?'保存中…':'保存并离开'}</Button>
        </footer>
      </Dialog.Content></Dialog.Portal>
    </Dialog.Root>
  </>;
}
