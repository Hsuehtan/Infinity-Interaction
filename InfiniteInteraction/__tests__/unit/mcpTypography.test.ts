import {describe,it,expect} from 'vitest';
import {getButtonLabelStyle,getButtonCueStyle,normalizeButtonStyleConfig,resolveButtonStyleConfig} from '../../app/_features/node-timeline/button-style';
import {targetStyleSchema} from '../../shared/interaction-appearance';
const interactionStylePatchSchema=targetStyleSchema.shape.normal.unwrap();

describe('MCP interaction typography',()=>{
  it('retains configured typography and colors across normalization',()=>{
    const style={fontSize:20,fontWeight:700,textAlign:'left' as const,lineHeight:1.5,textWrap:'wrap' as const,cueFontSize:12,cueColor:'#aabbcc',countdownColor:'#123456',countdownTrackColor:'#12345644'};
    expect(interactionStylePatchSchema.parse(style)).toEqual(style);
    const saved=normalizeButtonStyleConfig(style,'qte');
    expect(saved).toMatchObject(style);
    expect(normalizeButtonStyleConfig(saved,'qte')).toEqual(saved);
    expect(resolveButtonStyleConfig({style:saved,mode:'qte'})).toMatchObject(style);
    expect(getButtonLabelStyle({style:saved})).toMatchObject({fontSize:20,fontWeight:700,textAlign:'left',lineHeight:1.5,whiteSpace:'normal',overflowWrap:'anywhere'});
    expect(getButtonCueStyle({style:saved})).toMatchObject({fontSize:12,color:'#aabbcc',whiteSpace:'normal'});
  });
  it('distinguishes saved overrides from resolved defaults',()=>{
    expect(normalizeButtonStyleConfig({preset:'glass',fontSize:20})).toEqual({preset:'glass',fontSize:20});
    expect(normalizeButtonStyleConfig({fillColor:null})).toEqual({});
    const effective=resolveButtonStyleConfig({style:{preset:'glass'}});
    expect(effective.fillColor).toBe('#f97316');
    expect(effective.fontSize).toBe(12);
    expect(effective.preset).toBe('glass');
    expect(resolveButtonStyleConfig({style:{cueFontSize:17,cueColor:'#aabbcc'}})).toMatchObject({counterFontSize:17,counterColor:'#aabbcc'});
  });
  it('uses the same defaults after omitted, field-null and whole-style resets',()=>{
    for(const mode of ['normal','qte'] as const)for(const style of [undefined,{},normalizeButtonStyleConfig({fontSize:null,fontWeight:null,lineHeight:null},mode)]){
      const effective=resolveButtonStyleConfig({mode,style});
      expect(getButtonLabelStyle({mode,style})).toMatchObject({fontSize:effective.fontSize,fontWeight:effective.fontWeight,lineHeight:effective.lineHeight,textAlign:effective.textAlign});
    }
  });
  it('keeps legacy text rendering and rejects arbitrary background URLs',()=>{
    expect(getButtonLabelStyle({})).toMatchObject({fontSize:12,fontWeight:700,textAlign:'center',lineHeight:4/3,whiteSpace:'nowrap'});
    expect(getButtonLabelStyle({mode:'qte'})).toMatchObject({fontSize:12,fontWeight:700,lineHeight:1.25});
    expect(interactionStylePatchSchema.safeParse({backgroundImageSrc:'https://example.com/image.png'}).success).toBe(false);
    expect(interactionStylePatchSchema.safeParse({fontSize:500}).success).toBe(false);
    expect(targetStyleSchema.nullable().parse(null)).toBeNull();
  });
});
