import { describe, expect, it, vi } from 'vitest';
import type { AppNode, OpenFMVGraph } from '../../app/_types';
import { blankTimeline } from '../../app/infinite/model';
import { getNodeOutputs, NODE_DEFAULT_OUTPUT_ID } from '../../app/_utils/timelineOutputEdges';
import { makeActivity } from '../../app/_features/node-timeline/activity-factory';
import {
  arrangeCards, clearSpace, freeScenePosition, moveCommands, projectCanvas, readView,
  rememberAlignment, restoreAlignment, sceneCards, shortCodes, storyDepth, suggestGroups, viewKey, type Box, type StoryGroup,
} from '../../app/infinite/story-layout';

function makeNode(id:string, x=0, y=0):AppNode {
  return { id, type:'scene', position:{x,y}, data:{ title:'场景 ' + id, type:'scene', timeline:blankTimeline() } };
}
const link = (source:string,target:string,sourceHandle=NODE_DEFAULT_OUTPUT_ID) => ({
  id:source + '-' + sourceHandle, source, target, sourceHandle,
});
function overlap(a:Box,b:Box) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}
function chapter(title:string,nodes:AppNode[]): StoryGroup {
  return { id:'@group:' + title, title, open:false, members:nodes.map(item => ({ id:item.id,...item.position })) };
}
describe('story view projections',()=>{
  it('never rewrites story routes on expand and aggregates only between two collapsed endpoints',()=>{
    const nodes = ['a','b','c','d','e'].map((id,i)=>makeNode(id,i*360));
    const edges = [link('a','c'),link('b','d'),link('c','a'),link('d','d'),link('e','a')];
    const graph = { nodes,edges };
    const groups = [chapter('1',nodes.slice(0,2)),chapter('2',nodes.slice(2,4))];
    const cards = sceneCards(graph,readView('',graph));
    const snapshot = JSON.stringify(graph);
    const project = () => projectCanvas(cards,groups,edges,storyDepth(graph));
    expect(project().wires.map(item=>item.count)).toEqual([2,1,0]);
    expect(project().panels[0]).toMatchObject({entries:2,exits:2});
    expect(project().visible.map(item=>item.id)).toEqual(['e']);
    groups[0].open=true;
    expect(project().wires).toHaveLength(4);
    expect(project().wires[0]).toMatchObject({source:'a',target:'@group:2',sourceHandle:NODE_DEFAULT_OUTPUT_ID,count:0});
    expect(project().wires[2]).toMatchObject({source:'@group:2',target:'a',count:0});
    groups[1].open=true;
    expect(project().wires).toMatchObject(edges);
    expect(project().wires.every(w=>!w.count)).toBe(true);
    expect(project().visible).toHaveLength(5);
    expect(JSON.stringify(graph)).toBe(snapshot);
  });
  it('infers parallel stages and projects every scene once in a large cyclic graph',()=>{
    const sizes = [2,2,4,8,8,24,24,24,24,24];
    const nodes = sizes.flatMap((size,g)=>Array.from({length:size},(_,i)=>{
      const node=makeNode(g+'_'+i,i*300,g*118);
      node.data.title='阶段 '+g+' · '+i;
      return node;
    }));
    const graph = { nodes,edges:nodes.map((node,i)=>link(node.id,nodes[(i+1)%nodes.length].id)) };
    const groups=suggestGroups(graph);
    expect(groups.map(item=>item.members.length)).toEqual(sizes);
    const view=readView('',graph);
    const cards=sceneCards(graph,view);
    const expanded=projectCanvas(cards,groups.map(g=>({...g,open:true})),graph.edges,storyDepth(graph));
    expect(expanded.wires).toHaveLength(144);
    expect(new Set(expanded.visible.map(item=>item.id)).size).toBe(144);
    expect(expanded.visible.every((item,i,list)=>list.slice(i+1).every(next=>!overlap(item,next)))).toBe(true);
    expect(suggestGroups({nodes:nodes.slice(0,6),edges:[]})).toEqual([]);
  });
  it('preserves order across delete, undo and rearrange, and isolates users, projects and damaged local data',()=>{
    const nodes=['a','b','c'].map(id=>makeNode(id));
    const graph={nodes,edges:[]};
    const key=viewKey('one','u');
    const view={...readView('',graph),picture:true,groups:[chapter('1',nodes)]};
    vi.mocked(localStorage.getItem).mockImplementation(k => k === key ? JSON.stringify(view) : null);
    expect(readView(key,graph)).toEqual(view);
    expect(readView(viewKey('two','u'),graph).picture).toBe(false);
    expect(readView(viewKey('one','v'),graph).picture).toBe(false);
    expect(shortCodes([nodes[2],nodes[0],makeNode('d')],view.order).get('c')).toBe('#003');
    expect(shortCodes(nodes,view.order).get('b')).toBe('#002');
    vi.mocked(localStorage.getItem).mockReturnValueOnce(JSON.stringify({...view,groups:[...view.groups,chapter('2',nodes)]}));
    expect(readView(key,graph).groups).toEqual([]);
    vi.mocked(localStorage.getItem).mockReturnValue(null);
  });
  it('restores group offsets on undo and redo without reversing view-only edits',()=>{
    const nodes=[makeNode('a',60,120),makeNode('b',190,480)];
    const graph={nodes,edges:[link('a','b')]};
    const group={...chapter('chap',nodes),anchor:{x:60,y:120}};
    const view={...readView('',graph),groups:[group]};
    const positions=arrangeCards(graph,sceneCards(graph,view));
    const moved=nodes.map(node=>({...node,position:positions.get(node.id)!}));
    const arranged=rememberAlignment(view,nodes,positions,5);
    expect(restoreAlignment(arranged,nodes,5)).toBe(arranged);
    expect(restoreAlignment(arranged,moved,6)).toBe(arranged);
    const renamed={...arranged,groups:arranged.groups.map(item=>({...item,title:'renamed',open:true}))};
    const undone=restoreAlignment(renamed,nodes,7);
    expect(undone.groups[0]).toEqual({...group,title:'renamed',open:true});
    const redone=restoreAlignment(undone,moved,8);
    expect(redone.groups[0]).toEqual(renamed.groups[0]);
  });
  it('retains optional default links, missing targets, timed failures and mandatory paths',()=>{
    const node=makeNode('a');
    const clip=makeActivity('select',0,4);
    if(clip.activity?.version !== 1)throw Error('select');
    const target=clip.activity.targets[0];
    clip.activity.exits=target.options!.map(o=>({id:o.id,name:o.label,when:{field:target.id,equals:o.id}}));
    node.data.timeline!.duration=4;
    node.data.timeline!.tracks=[{id:'track',name:'选择',type:'interaction',clips:[clip]}];
    const b=makeNode('b'),c=makeNode('c');
    b.data.title=c.data.title='同名';
    const [,first,second]=getNodeOutputs(node);
    const graph:OpenFMVGraph={nodes:[node,b,c],edges:[link('a','b',first.id),link('a','c',second.id)]};
    const cards=()=>sceneCards(graph,readView('',graph));
    expect(cards()[0].height).toBe(142);
    expect(cards()[0].rows.map(row=>row.target)).toEqual(['#002','#003']);
    expect(cards().slice(1).map(item=>item.context)).toEqual(target.options!.map(o=>o.label));
    graph.edges.push(link('a','deleted'));
    expect(cards()[0].rows[0]).toMatchObject({label:'片尾继续',target:'已失效',warning:true});
    graph.edges=[];
    const timed=makeActivity('rapid',0,4);
    if(timed.activity?.version!==2||!timed.activity.timeout)throw Error('timed');
    delete timed.activity.timeout.resume;
    node.data.timeline!.tracks[0].clips=[timed];
    expect(cards()[0].rows.some(row=>row.label.includes('超时')&&row.warning)).toBe(true);
    node.data.timeline!.tracks[0].hidden=true;
    expect(cards()[0].rows).toMatchObject([{label:'片尾继续',warning:true}]);
  });
  it('arranges variable heights, avoids untouched cards and is idempotent on six scenes',()=>{
    const nodes=['a','b','c','d','e','f'].map(id=>makeNode(id,100,100));
    const graph={nodes,edges:[link('a','b'),link('b','c'),link('c','a')]};
    const cards=sceneCards(graph,readView('',graph)).map((card,i)=>({...card,height:[430,506,142,76,468,300][i]}));
    const positions=arrangeCards(graph,cards);
    const arranged=cards.map(item=>({...item,...positions.get(item.id)}));
    expect(arranged.every((item,i)=>arranged.slice(i+1).every(next=>!overlap(item,next)))).toBe(true);
    const moved=nodes.map(node=>({...node,position:positions.get(node.id)!}));
    expect(moveCommands(moved,arrangeCards(graph,arranged))).toEqual([]);
    const locked=cards.map((card,i)=>({...card,locked:i===2}));
    expect(arrangeCards(graph,locked).has('c')).toBe(false);
    expect(arrangeCards(graph,locked,['a','c']).has('c')).toBe(false);
    const some=arrangeCards(graph,cards,['a','c']);
    expect([...some.keys()]).toEqual(['a','c']);
    expect(some.get('a')!.y).toBeGreaterThan(606);
    expect(clearSpace(cards[0],cards.slice(1)).y).toBe(638);
    expect(freeScenePosition(cards,{x:100,y:100}).y).toBe(638);
  });
});
