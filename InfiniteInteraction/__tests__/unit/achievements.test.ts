import { describe, expect, it } from 'vitest';
import { evaluateAchievementFormula, initialAchievementState, settleAchievementEvent, achievementProgress } from '../../shared/achievementRuntime.mjs';
import { achievementDefinitionSchema, achievementEffectSchema, achievementReferences } from '../../shared/achievements';
import type { AchievementSystem } from '../../shared/achievements';
import type { OpenFMVGraph } from '../../app/_types';
const definition={id:'affection',name:'好感度',description:'',min:-10,max:100,initial:10,target:20};
const system={version:1,definitions:[definition,{...definition,id:'wealth'}],components:[]};
describe('achievement arithmetic and settlement',()=>{
  it('parses implicit multiplication, precedence, decimals, parentheses and signs',()=>{
    expect(evaluateAchievementFormula('2X+1',10)).toBe(21);expect(evaluateAchievementFormula('-(x+2) / 2 + .25',2)).toBe(-1.75);
    for(const source of ['Math.random()','X;alert(1)','X ** 2','1/0','(X+1','X+','X.foo'])expect(()=>evaluateAchievementFormula(source,1)).toThrow();
  });
  it('validates configuration without incorrectly rejecting dynamic denominators',()=>{
    expect(achievementEffectSchema.safeParse({achievementId:'affection',formula:'1/(X-1)'}).success).toBe(true);
    expect(achievementDefinitionSchema.safeParse({...definition,min:100}).success).toBe(false);
    expect(achievementDefinitionSchema.safeParse({...definition,initial:0.0001001}).success).toBe(false);
    expect(achievementDefinitionSchema.safeParse({...definition,initial:0.0001}).success).toBe(true);
    expect(achievementDefinitionSchema.safeParse({...definition,id:'__proto__'}).success).toBe(false);
    const renamed={...system,components:[{id:'hud',name:'新面板',width:100,height:100,layers:[]}]} as AchievementSystem;
    const graph={nodes:[{id:'scene',data:{title:'场景',timeline:{tracks:[{clips:[{id:'clip',type:'achievement',componentId:'hud',name:'旧面板'}]}]}}}],edges:[]} as unknown as OpenFMVGraph;
    expect(achievementReferences(renamed,graph,'component','hud')[0].label).toBe('场景 · 新面板');
    expect(achievementProgress(definition,-10)).toBe(0);expect(achievementProgress(definition,100)).toBe(1);
  });
  it('clamps and rounds, latches achievements, and ignores duplicate events',()=>{
    expect(initialAchievementState({...system,definitions:[{...definition,initial:20}]}).achieved.affection).toBe(true);
    const first=settleAchievementEvent(system,initialAchievementState(system),[{achievementId:'affection',formula:'2X+1'}],'visit1');
    expect(first.values.affection).toBe(21);expect(first.achieved.affection).toBe(true);
    const next=settleAchievementEvent(system,first,[{achievementId:'affection',formula:'-100'}],'visit2');expect(next.values.affection).toBe(-10);expect(next.achieved.affection).toBe(true);
    expect(settleAchievementEvent(system,next,[{achievementId:'affection',formula:'100'}],'visit2')).toEqual(next);
    expect(settleAchievementEvent(system,next,[{achievementId:'affection',formula:'1/3'}],'visit3').values.affection).toBe(0.3333);
  });
  it('rolls back the whole group on division by zero and keeps a diagnostic',()=>{
    const state=initialAchievementState(system),next=settleAchievementEvent(system,state,[{achievementId:'affection',formula:'100'},{achievementId:'wealth',formula:'1/(X-10)'}],'event');
    expect(next.values).toEqual(state.values);expect(next.diagnostics).toHaveLength(1);
  });
});
