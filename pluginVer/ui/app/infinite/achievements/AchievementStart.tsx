'use client';
import { ArrowRight, Plus, Trophy } from 'lucide-react';
import { Button } from '@/app/_components/ui/button';
import { Card } from '@/app/_components/ui/surface';
import type { CloudProject } from '../model';
import ProjectCover from '../ProjectCover';

type Props = {
  project: CloudProject;
  tab: 'definitions' | 'components';
  onCreate: () => void;
  onDefine: () => void;
};

export default function AchievementStart({project,tab,onCreate,onDefine}:Props) {
  const designing = tab === 'components';
  const metric = project.achievements?.definitions[0];
  const sample = metric ?? {name:'色彩探索',initial:3,min:0,target:10};
  const range = sample.target - sample.min;
  const percent = range > 0 ? Math.max(0,Math.min(1,(sample.initial - sample.min)/range)) : 1;
  const meter = <div className="achievement-sample">
    <div><Trophy size={16}/><strong>{sample.name}</strong><b>{sample.initial} / {sample.target}</b></div>
    <span><span style={{width:percent*100+'%'}}/></span>
  </div>;

  return <Card className="achievement-start">
    {designing
      ? <ol className="achievement-steps">{['定义指标','设计组件','放入剪辑'].map((title,index)=>
        <li key={title} aria-current={index===(metric?1:0)?'step':undefined}><b>{index+1}</b>{title}</li>)}</ol>
      : <span className="achievement-start-icon"><Trophy size={32}/></span>}
    <h2>{!designing?'创建第一项成就':metric?'设计第一个组件':'先定义成就指标'}</h2>
    <p>{designing?'组件把成就数值显示在画面中，放入剪辑后会随玩家的选择更新。':'给玩家的选择设定一个可变化的数值，达到目标时解锁成就。'}</p>
    {designing ? <div className="achievement-preview-sample">
      <ProjectCover project={project}/><small>效果示例</small>{meter}
    </div> : <div className="achievement-metric-sample">
      <small>示例</small>{meter}<p>初始值 0　 · 　达成目标 10</p>
    </div>}
    {designing && !metric ? <>
      <Button variant="primary" onClick={onDefine}>去定义指标<ArrowRight size={16}/></Button>
      <Button size="sm" variant="link" onClick={onCreate}>直接创建空白组件</Button>
    </> : <Button variant="primary" onClick={onCreate}><Plus size={16}/>新建{designing?'组件':'成就'}</Button>}
  </Card>;
}
