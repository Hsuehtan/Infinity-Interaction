import {describe,it,expect} from 'vitest';
import {justifiedRows,requestedRatio} from '../../app/infinite/workshop-layout';
describe('complete proportional gallery layout',()=>{
 for(const width of [240,320,768,1024,1440])it(`fits mixed ratios at ${width}px without cropping or overflow`,()=>{
  const ratios=[5/4,3/4,16/9,9/16,1,12,.1,1,1];
  const rows=justifiedRows(ratios,width,width<600?160:220,width<600?8:12);
  expect(rows.flatMap(r=>r.indices)).toEqual(ratios.map((_,i)=>i));
  for(const row of rows){expect(row.widths.reduce((a,b)=>a+b,0)+(row.widths.length-1)*(width<600?8:12)).toBeLessThanOrEqual(width+.001);row.widths.forEach((w,i)=>expect(w/row.height).toBeCloseTo(ratios[row.indices[i]]));}
  expect(rows.at(-1)!.height).toBeLessThanOrEqual(width<600?160:220);
 });
 it('falls back safely for unknown ratios',()=>{expect(requestedRatio({parameters:{ratio:'16:9'}})).toBeCloseTo(16/9);expect(requestedRatio({ratio:'auto'})).toBe(1);expect(requestedRatio(null)).toBe(1);});
});
