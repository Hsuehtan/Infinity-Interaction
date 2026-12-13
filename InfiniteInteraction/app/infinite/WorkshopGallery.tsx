'use client';
import {useEffect,useRef,useState} from 'react';
import {Film,ImageIcon,Loader2,AlertCircle,Clock,XCircle} from 'lucide-react';
import {justifiedRows} from './workshop-layout';
export type GalleryItem={id:string;kind:'image'|'video';status:string;label:string;prompt:string;assetId?:string|null;ratio:number;duration?:number|null;createdAt:string;legacy?:boolean};
function VideoThumbnail({src,onSize}:{src:string;onSize:(width:number,height:number)=>void}){
 const ref=useRef<HTMLVideoElement>(null),[visible,setVisible]=useState(false);
 useEffect(()=>{const el=ref.current;if(!el)return;if(typeof IntersectionObserver==='undefined'){setVisible(true);return;}const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:'200px'});observer.observe(el);return()=>observer.disconnect();},[]);
 return <video ref={ref} preload={visible?'metadata':'none'} src={src} muted playsInline aria-label="生成视频" onLoadedMetadata={e=>{const video=e.currentTarget;onSize(video.videoWidth,video.videoHeight);video.currentTime=Math.min(.01,video.duration||0);}}/>;
}
export default function WorkshopGallery({items,projectId,onOpen,focusId,onSize}:{items:GalleryItem[];projectId:string;onOpen:(id:string,element:HTMLButtonElement)=>void;focusId?:string;onSize:(assetId:string,width:number,height:number)=>void}){
 const root=useRef<HTMLDivElement>(null),sentinel=useRef<HTMLDivElement>(null);
 const [width,setWidth]=useState(900),[limit,setLimit]=useState(60);
 useEffect(()=>{const el=root.current;if(!el)return;const resize=()=>setWidth(el.clientWidth||900);resize();const observer=new ResizeObserver(resize);observer.observe(el);return()=>observer.disconnect();},[]);
 useEffect(()=>{const el=sentinel.current;if(!el||typeof IntersectionObserver==='undefined')return;const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))setLimit(n=>Math.min(items.length,n+60));},{root:root.current?.parentElement,rootMargin:'300px'});observer.observe(el);return()=>observer.disconnect();},[items.length,limit]);
 useEffect(()=>{if(focusId){const i=items.findIndex(item=>item.id===focusId);if(i>=0)setLimit(n=>Math.max(n,i+1));}},[focusId,items]);
 const visible=items.slice(0,limit),gap=width<600?8:12;
 const rows=justifiedRows(visible.map(i=>i.ratio),width,width<600?160:220,gap);
 return <div ref={root} className="workshop-gallery" aria-label="生成结果">{rows.map((row)=><div className="workshop-gallery-row" key={visible[row.indices[0]].id} style={{gap,height:row.height}}>{row.indices.map((index,c)=>{const item=visible[index],src=item.assetId?`/api/projects/${projectId}/assets/${item.assetId}/content`:undefined;const Icon=item.status==='failed'?AlertCircle:item.status==='cancelled'?XCircle:['running','ingesting','submitting'].includes(item.status)?Loader2:item.kind==='image'?ImageIcon:Clock;return <button key={item.id} type="button" className="workshop-tile" style={{width:row.widths[c]}} data-history-job={item.id} aria-label={`${item.legacy?'历史请求':item.kind==='image'?'图片':'视频'} · ${item.label} · ${item.prompt.slice(0,80)||item.id}`} onClick={e=>onOpen(item.id,e.currentTarget)}>{src?item.kind==='image'?<img loading="lazy" src={src} alt="生成图片" onLoad={e=>onSize(item.assetId!,e.currentTarget.naturalWidth,e.currentTarget.naturalHeight)}/>:<VideoThumbnail src={src} onSize={(w,h)=>onSize(item.assetId!,w,h)}/>:<span className="workshop-tile-placeholder"><Icon size={24}/><span>{item.legacy?'历史请求 · ':''}{item.label}</span></span>}{src&&<span className="workshop-tile-caption">{item.kind==='video'?<Film size={14}/>:<ImageIcon size={14}/>} {item.duration?`${item.duration.toFixed(1)} 秒`:item.label}</span>}</button>;})}</div>)}{!items.length&&<div className="workshop-wall-empty"><ImageIcon size={32}/><h2>从一个想法开始</h2><p>生成的图片、视频与任务会展示在这里。</p></div>}<div ref={sentinel}>{limit<items.length&&<button type="button" onClick={()=>setLimit(n=>n+60)}>加载更多记录</button>}</div></div>;
}
