// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { validateSvg } from '../../server/svg';
const svg=(body:string,attrs='')=>new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200" ${attrs}>${body}</svg>`);
describe('static achievement SVG validation',()=>{
  it('keeps vector gradients, clipping and converts safe style attributes',()=>{
    const result=validateSvg(svg('<defs><linearGradient id="g"><stop offset="0" stop-color="#ffffff"/></linearGradient><clipPath id="c"><rect width="400" height="200"/></clipPath></defs><rect style="fill:url(#g);opacity:0.5" clip-path="url(#c)" width="400" height="200"/>'));
    expect(result.metadata).toMatchObject({mime:'image/svg+xml',width:400,height:200});expect(new TextDecoder().decode(result.bytes)).toContain('fill="url(#g)"');
  });
  it('rejects executable, external, entity, malformed and oversized content',()=>{
    for(const bytes of [svg('<script>alert(1)</script>'),svg('<foreignObject/>'),svg('<rect onload="alert(1)"/>'),svg('<rect fill="url(https://evil/x)"/>'),svg('<animate/>'),svg('<style>@import "x"</style>'),svg('<image href="data:image/png;base64,eA=="/>'),new TextEncoder().encode('<!DOCTYPE svg [<!ENTITY x "test">]><svg/>'),svg('<g>'),new Uint8Array(2_000_001)])expect(()=>validateSvg(bytes)).toThrow();
  });
});
