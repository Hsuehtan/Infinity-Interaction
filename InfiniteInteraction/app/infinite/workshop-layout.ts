/** Fit complete media into justified rows; the final row never grows beyond target. */
export function justifiedRows(ratios: number[], width: number, target = 220, gap = 12) {
  if (!(width > 0)) return [];
  const rows: Array<{indices:number[];height:number;widths:number[]}> = [];
  let indices:number[]=[];
  const ratio=(i:number)=>Number.isFinite(ratios[i])&&ratios[i]>0?ratios[i]:1;
  const flush=(last=false)=>{
    if(!indices.length)return;
    const sum=indices.reduce((n,i)=>n+ratio(i),0);
    const fit=Math.max(1,(width-gap*(indices.length-1))/sum);
    const height=last?Math.min(target,fit):fit;
    rows.push({indices,height,widths:indices.map(i=>ratio(i)*height)});indices=[];
  };
  ratios.forEach((_,i)=>{
    if(ratio(i)>4||ratio(i)<.25){flush(true);indices=[i];flush(true);return;}
    indices.push(i);
    if(indices.reduce((n,j)=>n+ratio(j)*target,0)+gap*(indices.length-1)>=width)flush();
  });
  flush(true);return rows;
}
export function requestedRatio(input:unknown):number {
  if(!input||typeof input!=='object')return 1;
  const value=input as {ratio?:unknown;parameters?:Record<string,unknown>};
  const raw=value.parameters?.ratio??value.parameters?.aspect_ratio??value.ratio;
  if(typeof raw!=='string')return 1;
  const [w,h]=raw.split(/[:/]/).map(Number);
  return w>0&&h>0?w/h:1;
}
