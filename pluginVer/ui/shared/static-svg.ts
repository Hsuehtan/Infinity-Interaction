import { DOMParser, XMLSerializer, type Element } from '@xmldom/xmldom';
class AppError extends Error { constructor(public status:number,public code:string,message:string){super(message);} }
function requireCondition(ok:unknown,status:number,code:string,message:string):asserts ok { if(!ok)throw new AppError(status,code,message); }
const tags=new Set(['svg','g','defs','path','rect','circle','ellipse','line','polyline','polygon','linearGradient','radialGradient','stop','clipPath','mask','text','tspan','title','desc']);
const attributes=new Set(['id','viewBox','width','height','x','y','x1','x2','y1','y2','cx','cy','r','rx','ry','d','points','transform','fill','fill-opacity','fill-rule','stroke','stroke-width','stroke-opacity','stroke-linecap','stroke-linejoin','stroke-miterlimit','stroke-dasharray','stroke-dashoffset','opacity','clip-path','clip-rule','mask','maskUnits','maskContentUnits','gradientUnits','gradientTransform','spreadMethod','offset','stop-color','stop-opacity','fx','fy','fr','font-family','font-size','font-weight','font-style','text-anchor','dominant-baseline','letter-spacing','dx','dy','preserveAspectRatio','vector-effect','color','display','visibility','xmlns','xmlns:xlink','href','xlink:href']);
const styleProperties=new Set(['fill','fill-opacity','fill-rule','stroke','stroke-width','stroke-opacity','stroke-linecap','stroke-linejoin','opacity','font-family','font-size','font-weight','font-style','text-anchor','letter-spacing','stop-color','stop-opacity','display','visibility']);
export function validateSvg(bytes:Uint8Array){
  requireCondition(bytes.length>0&&bytes.length<=2_000_000,413,'SVG_TOO_LARGE','SVG 最大为 2 MB。');
  let source:string;try{source=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw new AppError(415,'UNSAFE_SVG','SVG 必须使用 UTF-8 编码。');}
  requireCondition(!/<!DOCTYPE|<!ENTITY/i.test(source),415,'UNSAFE_SVG','SVG 不支持实体或文档类型声明。');
  let bad=false;
  const document=(()=>{
    try { return new DOMParser({onError:()=>{bad=true;}}).parseFromString(source,'image/svg+xml'); }
    catch { throw new AppError(415,'INVALID_SVG','SVG 结构不完整。'); }
  })();
  const root=document.documentElement;
  requireCondition(!bad&&root?.tagName==='svg'&&root.namespaceURI==='http://www.w3.org/2000/svg',415,'INVALID_SVG','请选择完整、有效的静态 SVG 文件。');
  let count=0;const ids=new Set<string>(),references:string[]=[];
  const visit=(element:Element,depth:number)=>{
    requireCondition(++count<=5000&&depth<=32&&tags.has(element.tagName)&&element.namespaceURI===root.namespaceURI,415,'UNSAFE_SVG','SVG 只支持静态图形、文字、渐变与裁剪，不能包含脚本、动画或嵌入内容。');
    if(element.hasAttribute('style')){
      const style=element.getAttribute('style')!;element.removeAttribute('style');
      for(const declaration of style.split(';').filter(value=>value.trim())){
        const colon=declaration.indexOf(':'),key=declaration.slice(0,colon).trim(),value=declaration.slice(colon+1).trim();
        requireCondition(colon>0&&styleProperties.has(key),415,'UNSAFE_SVG','SVG 样式不受支持，请导出静态呈现属性。');element.setAttribute(key,value);
      }
    }
    requireCondition(element.attributes.length<=48,415,'UNSAFE_SVG','SVG 图形属性过多。');
    for(let i=0;i<element.attributes.length;i++){
      const attribute=element.attributes.item(i)!;const value=attribute.value;
      requireCondition(attributes.has(attribute.name)&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value),415,'UNSAFE_SVG',`SVG 包含不受支持的属性 ${attribute.name}。`);
      if(attribute.name==='xmlns')requireCondition(value==='http://www.w3.org/2000/svg',415,'UNSAFE_SVG','SVG 命名空间无效。');
      if(attribute.name==='xmlns:xlink')requireCondition(value==='http://www.w3.org/1999/xlink',415,'UNSAFE_SVG','SVG 命名空间无效。');
      if(attribute.name==='xmlns'||attribute.name==='xmlns:xlink')continue;
      const clean=value.replace(/url\(\s*#([A-Za-z_][\w:.-]*)\s*\)/g,(_match,id)=>{references.push(id);return '';});
      requireCondition(!/url\s*\(|javascript:|data:|https?:|@import|expression\s*\(/i.test(clean),415,'UNSAFE_SVG','SVG 不能包含外部资源或可执行内容。');
      if(attribute.name==='href'||attribute.name==='xlink:href'){
        requireCondition(/^#[A-Za-z_][\w:.-]*$/.test(value)&&['linearGradient','radialGradient'].includes(element.tagName),415,'UNSAFE_SVG','SVG 引用只支持内部渐变。');references.push(value.slice(1));
      }
      if(attribute.name==='id'){requireCondition(/^[A-Za-z_][\w:.-]*$/.test(value)&&!ids.has(value),415,'INVALID_SVG','SVG 图形身份无效或重复。');ids.add(value);}
    }
    for(let node=element.firstChild;node;node=node.nextSibling){
      if(node.nodeType===1)visit(node as Element,depth+1);
      else requireCondition(node.nodeType===3||node.nodeType===4||node.nodeType===8,415,'UNSAFE_SVG','SVG 包含不受支持的节点。');
    }
  };
  visit(root,0);requireCondition(references.every(id=>ids.has(id)),415,'INVALID_SVG','SVG 内部图形引用不存在。');
  for(let node=document.firstChild;node;node=node.nextSibling)requireCondition(node===root||node.nodeType===8||node.nodeType===3||node.nodeType===7&&node.nodeName==='xml',415,'UNSAFE_SVG','SVG 包含额外文档内容。');
  const box=(root.getAttribute('viewBox')||'').trim().split(/[\s,]+/).map(Number);
  const dimension=(name:string,fallback:number)=>{const raw=root.getAttribute(name);return raw&&/^\d+(?:\.\d+)?(?:px)?$/.test(raw)?Number(raw.replace(/px$/,'')):fallback;};
  const width=dimension('width',box.length===4?box[2]:NaN),height=dimension('height',box.length===4?box[3]:NaN);
  requireCondition(Number.isFinite(width)&&Number.isFinite(height)&&width>0&&height>0&&width<=8192&&height<=8192&&width*height<=33554432,415,'INVALID_DIMENSIONS','SVG 需提供有效的尺寸或 viewBox，尺寸不得超过 8192。');
  const normalized=new TextEncoder().encode(new XMLSerializer().serializeToString(root));
  return {bytes:normalized,metadata:{size:normalized.length,mime:'image/svg+xml',width,height,hasAudio:false,svgProfile:1,verifiedAt:new Date().toISOString()}};
}
