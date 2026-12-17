import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi} from 'vitest';
import StoryCanvas from '../../app/infinite/StoryCanvas';
import type {CloudProject} from '../../app/infinite/model';
(globalThis as typeof globalThis&{IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
const state=vi.hoisted(()=>({props:{} as Record<string,any>}));
vi.mock('@xyflow/react',()=>({ReactFlow:(props:Record<string,any>)=>{state.props=props;return <div>{props.children}</div>;},Background:()=>null,Controls:()=>null,MiniMap:()=>null,Handle:()=>null,BackgroundVariant:{Dots:'dots'},Position:{Left:'left'},applyNodeChanges:(_:unknown,nodes:unknown)=>nodes}));
vi.mock('../../app/_components/nodes/EditorNodeCardBody',()=>({default:()=>null}));
it('keeps viewport and selection local while committing only changed node positions',async()=>{
 const rootElement=document.createElement('div');document.body.append(rootElement);const root=createRoot(rootElement),command=vi.fn(async()=>true),viewport=vi.fn(),selected=vi.fn();
 const node={id:'scene',type:'scene',position:{x:0,y:0},data:{type:'scene',title:'Scene'}};
 await act(async()=>root.render(<StoryCanvas project={{graph:{nodes:[node],edges:[]}} as unknown as CloudProject} disabled={false} selectedIds={[]} onSelected={selected} onViewport={viewport} onCommand={command} onOpen={()=>{}} onAssets={()=>{}}/>));
 expect(state.props).toMatchObject({panOnDrag:true,panOnScroll:true,zoomOnScroll:false,zoomOnPinch:true,zoomActivationKeyCode:['Meta','Control'],selectionKeyCode:'Shift',panActivationKeyCode:'Space',nodesDraggable:true});
 state.props.onMoveEnd(null,{x:100,y:20,zoom:1.2});state.props.onSelectionChange({nodes:[node]});expect(viewport).toHaveBeenCalled();expect(selected).toHaveBeenCalledWith(['scene']);expect(command).not.toHaveBeenCalled();
 await act(async()=>state.props.onNodeDragStop(null,node,[{...node,position:{x:100,y:20}}]));expect(command).toHaveBeenCalledTimes(1);expect(command).toHaveBeenCalledWith([{type:'scene.move',id:'scene',position:{x:100,y:20}}]);
 await act(async()=>root.unmount());rootElement.remove();
});

it('reveals a folded scene once when returning from the editor and preserves the camera otherwise',async()=>{
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
 const nodes=Array.from({length:28},(_,i)=>({id:'s'+i,type:'scene',position:{x:320*i,y:40},data:{type:'scene',title:'场景 '+i}}));
 const project={graph:{nodes,edges:[]}} as unknown as CloudProject;
 const setViewport=vi.fn(),selected=vi.fn(),command=vi.fn(async()=>true);
 const render=async(revealId?:string)=>act(async()=>root.render(<StoryCanvas project={project} disabled={false} selectedIds={[]} onSelected={selected}
   viewport={{x:5,y:7,zoom:1}} onViewport={()=>{}} onCommand={command} onOpen={()=>{}} onAssets={()=>{}} revealId={revealId}/>));
 await render();
 await act(async()=>state.props.onInit({getZoom:()=>1,setViewport}));
 expect(setViewport).not.toHaveBeenCalled();
 expect(state.props.nodes).toHaveLength(2);
 await render('s2');
 expect(setViewport).toHaveBeenCalledOnce();expect(selected).toHaveBeenCalledWith(['s2']);
 expect(state.props.nodes.some((item:{id:string})=>item.id==='s2')).toBe(true);
 expect(state.props.nodes.some((item:{id:string})=>item.id==='s20')).toBe(false);
 await render('s3');
 expect(setViewport).toHaveBeenCalledOnce();
 const first=state.props.nodes[0];
 await act(async()=>first.data.actions.toggle(first.id));
 expect(state.props.nodes).toHaveLength(2);
 expect(command).not.toHaveBeenCalled();
 await act(async()=>root.unmount());container.remove();
});
