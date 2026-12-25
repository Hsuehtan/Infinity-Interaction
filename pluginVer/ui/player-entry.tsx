import './validation';
import Providers from './Providers';
import {createRoot} from 'react-dom/client';
import Standalone from './Standalone';
import {toProject} from './localOps';
const el=document.getElementById('root')!;
fetch('./film.json').then(r=>r.json()).then(state=>{
  const project=toProject(state);
  document.title=project.title;
  createRoot(el).render(<Providers><Standalone project={project}/></Providers>);
}).catch(()=>{el.textContent='无法读取作品，请检查播放器文件是否完整。'});
