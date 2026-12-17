import { z } from 'zod';
import { validPolygon } from './hit.mjs';
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const tint=z.string().regex(/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/);
const stateStyle = z.strictObject({
  fontWeight:z.number().min(1).max(1000).optional(),
  textAlign:z.enum(['left','right','center']).optional(),
  lineHeight:z.number().positive().max(10).optional(),
  textWrap:z.enum(['nowrap','wrap']).optional(),
  borderOpacity:z.number().min(0).max(1).optional(),
  cueFontSize:z.number().positive().max(256).optional(),
  counterFontSize:z.number().positive().max(256).optional(),
  counterColor:tint.optional(),cueColor:tint.optional(),
  countdownColor:tint.optional(),countdownTrackColor:tint.optional(),
  fill: hex.optional(),
  opacity: z.number().min(0).max(1).optional(),
  stroke: hex.optional(),
  strokeWidth: z.number().min(0).max(12).optional(),
  color: hex.optional(),
  fontSize: z.number().min(10).max(96).optional(),
  radius: z.number().min(0).max(100).optional(),
  showLabel: z.boolean().optional(),
});
export const targetStyleSchema = z.strictObject({
  normal: stateStyle.optional(),
  hover: stateStyle.optional(),
  pressed: stateStyle.optional(),
  done: stateStyle.optional(),
  disabled: stateStyle.optional(),
  focus: stateStyle.optional(),
});
export const hitSchema = z.union([
  z.strictObject({ type: z.literal('rect') }),
  z.strictObject({ type: z.literal('ellipse') }),
  z.strictObject({
    type: z.literal('polygon'),
    points: z
      .array(z.strictObject({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }))
      .min(3)
      .max(64)
      .refine(validPolygon, '轮廓不能自交、折返或退化'),
  }),
]);
