'use client';
import { useRef, useState, type FormEvent } from 'react';
import { CornerDownLeft, Eye, EyeOff, Infinity as InfinityIcon } from 'lucide-react';
import { Button } from '@/app/_components/ui/button';
import { Input } from '@/app/_components/ui/input';
import { FormField, Notice } from '@/app/_components/ui/surface';

type Props = {
  expired:boolean; username?:string; saving:boolean; error:string;
  onSubmit:(event: FormEvent<HTMLFormElement>)=>Promise<void>;
};

export default function SignIn({expired,username,saving,error,onSubmit}:Props) {
  const [revealed,setRevealed] = useState(false);
  const password = useRef<HTMLInputElement>(null);
  return <main className="sign-in ii-ui" data-ui-scope>
    <div className="auth-logo"><InfinityIcon size={34}/>Infinite Interaction</div>
    <form aria-busy={saving} onSubmit={async event=>{
      if(saving){event.preventDefault();return;}
      await onSubmit(event);
      setRevealed(false);
      password.current?.select();
    }}>
      <h1>{expired?'重新登录并继续创作':'登录创作工作台'}</h1>
      {expired && <p className="muted">使用原账号继续编辑。切换账号会关闭当前项目，未提交的表单输入会丢失。</p>}
      <FormField>账号<Input name="username" autoComplete="username" defaultValue={expired?username:''} required/></FormField>
      <div className="auth-password">
        <FormField>密码<Input ref={password} name="password" type={revealed?'text':'password'} autoComplete="current-password" required
          aria-invalid={!!error} aria-describedby={error?'auth-error':undefined}/></FormField>
        <Button type="button" size="icon" variant="ghost" aria-label={revealed?'隐藏密码':'显示密码'} onClick={()=>setRevealed(!revealed)}>
          {revealed?<EyeOff size={18}/>:<Eye size={18}/>}
        </Button>
      </div>
      {error && <Notice id="auth-error" tone="danger">{error}</Notice>}
      <Button type="submit" variant="primary" disabled={saving}>{saving?'正在登录…':'登录'}<CornerDownLeft size={16}/></Button>
    </form>
    <small>基于 OpenFMV</small>
  </main>;
}
