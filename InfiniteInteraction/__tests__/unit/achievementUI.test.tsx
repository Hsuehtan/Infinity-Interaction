import React,{act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,describe,expect,it,vi} from 'vitest';
import AchievementView from '../../app/infinite/achievements/AchievementView';
import AchievementsPage from '../../app/infinite/achievements/AchievementsPage';
import AchievementEffectsEditor from '../../app/infinite/achievements/AchievementEffectsEditor';
import {dashboardPreset} from '../../app/infinite/achievements/presets';
import {emptyAchievements,type AchievementDefinition} from '../../shared/achievements';
import {blankDocument} from '../../app/infinite/model';
(globalThis as typeof globalThis&{IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
let root:Root,container:HTMLDivElement;
const definitions:AchievementDefinition[]=['好感度','亲密度','财富'].map((name,index)=>({id:`d${index}`,name,description:'',min:index===2?-100:0,max:100,initial:0,target:50}));
const system={...emptyAchievements(),definitions};
async function render(element:React.ReactNode){container=document.createElement('div');document.body.appendChild(container);root=createRoot(container);await act(async()=>root.render(element));}
afterEach(()=>{act(()=>root?.unmount());container?.remove();vi.restoreAllMocks();});
async function click(text:string){const target=[...container.querySelectorAll('button')].find(b=>b.textContent===text);expect(target).toBeTruthy();await act(async()=>target!.click());}
async function input(element:HTMLInputElement,value:string){await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(element,value);element.dispatchEvent(new Event('input',{bubbles:true}));});}
describe('achievement authoring UI',()=>{
  it('renders three independently bound indicators and maps a nonzero minimum correctly',async()=>{
    const component=dashboardPreset(definitions);await render(<AchievementView component={component} system={system} state={{values:{d0:100,d1:50,d2:-100},achieved:{d0:true}}} assetUrl={()=>''}/>);
    const bars=container.querySelectorAll('[role="progressbar"]');expect(bars).toHaveLength(3);expect(bars[0].getAttribute('aria-valuenow')).toBe('100');expect(bars[2].getAttribute('aria-valuemin')).toBe('-100');expect(container.textContent).toContain('好感度');
    expect(bars[0].querySelectorAll('rect')[1].getAttribute('width')).toBe('440');expect(bars[2].querySelectorAll('rect')[1].getAttribute('width')).toBe('0');
  });
  it('keeps incomplete formulas visible without applying invalid project changes',async()=>{
    const changed=vi.fn();await render(<AchievementEffectsEditor definitions={definitions} qte={false} actions={{success:[{achievementId:'d0',formula:'X+1'}],timeout:[]}} onChange={changed}/>);
    const field=container.querySelector('input[placeholder]') as HTMLInputElement;await input(field,'2X+');expect(field.value).toBe('2X+');expect(changed).not.toHaveBeenCalled();expect(container.querySelector('[role="alert"]')).toBeTruthy();
    await input(field,'2X+1');expect(changed).toHaveBeenCalledWith({success:[{achievementId:'d0',formula:'2X+1'}],timeout:[]});
  });
  it('allows both navigation flushes immediately after save-and-leave',async()=>{
    const project={...blankDocument('项目'),id:'project',revision:0,assets:[],createdAt:'',updatedAt:'',canUndo:false,canRedo:false};
    let leave:(()=>Promise<boolean>)|null=null;
    await render(<AchievementsPage project={project} onRun={async()=>true} registerLeaveGuard={guard=>{leave=guard;}} onLocate={()=>{}}/>);
    await click('新建成就');const originalGuard=leave!;let outcome!:Promise<boolean>;
    await act(async()=>{outcome=originalGuard();});
    let nextFlush!:Promise<boolean>;const checked=outcome.then(()=>{nextFlush=originalGuard();});
    await act(async()=>{[...document.querySelectorAll('button')].find(b=>b.textContent==='保存并离开')!.click();});
    await checked;expect(await outcome).toBe(true);expect(await nextFlush).toBe(true);
  });
  it('retains a failed definition save and offers save/discard on navigation',async()=>{
    const project={...blankDocument('项目'),id:'project',revision:0,assets:[],createdAt:'',updatedAt:'',canUndo:false,canRedo:false};
    let leave:(()=>Promise<boolean>)|null=null;const run=vi.fn(async()=>false);
    await render(<AchievementsPage project={project} onRun={run} registerLeaveGuard={guard=>{leave=guard;}} onLocate={()=>{}}/>);
    await click('新建成就');const field=container.querySelector('.achievement-edit-header input') as HTMLInputElement;await input(field,'好感度');await click('保存');expect(field.value).toBe('好感度');expect(container.textContent).toContain('输入已保留');
    let pending!:Promise<boolean>;await act(async()=>{pending=leave!();});expect(document.body.textContent).toContain('保存成就编辑？');
    await act(async()=>{[...document.querySelectorAll('button')].find(b=>b.textContent==='继续编辑')!.click();});expect(await pending).toBe(false);expect(field.value).toBe('好感度');
  });
});
