import {saved} from './useLocalProject';
import {useProjectSessionStore} from './app/_features/project-session/store';

export async function updateLocalMedia(route:'frame'|'unregister',fields:Record<string,unknown>){
  const store=useProjectSessionStore;
  if(store.getState().dirty)await store.getState().saveNow();
  if(store.getState().dirty || !saved.digest)throw Error('请先完成保存，再试一次。');
  const response=await fetch('./'+route,{method:'POST',headers:{'Content-Type':'application/json','X-II':'1'},
    body:JSON.stringify({...fields,digest:saved.digest}),redirect:'error'});
  const result=await response.json();
  if(!response.ok||!result.project)throw Error(result.error||'本地素材更新失败，请重试。');
  window.dispatchEvent(new Event('focus'));
}
