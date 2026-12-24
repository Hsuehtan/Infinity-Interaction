import type {ComponentPackage} from './component';
export function canonical(value:unknown):string{
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}';
 return JSON.stringify(value);
}
export function packageText(pkg:ComponentPackage){
 return canonical({manifest:pkg.manifest,files:[...pkg.files].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0)});
}
