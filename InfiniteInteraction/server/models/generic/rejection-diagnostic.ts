/** Return finite labels only: provider response text, URLs and credentials never leave this function. */
export function rejectionDiagnostic(status:number,body:Uint8Array){
 const raw=Buffer.from(body).toString('utf8');
 let text='';
 try { const value=JSON.parse(raw); text=[value?.error?.message,value?.message,value?.base_resp?.status_msg].filter(v=>typeof v==='string').join(' ').toLowerCase(); } catch { text=raw.toLowerCase(); }
 const category=/insufficient|balance|credit|quota|余额|额度不足/.test(text)?'balance_or_quota':
  /dimension|aspect.ratio|same.size|resolution|宽高|尺寸|分辨率/.test(text)?'image_dimensions':
  /too.large|size.limit|payload|过大|大小限制/.test(text)?'payload_size':
  /rate.limit|too.many|限流|频率/.test(text)?'rate_limit':
  /unauthori|invalid\s+(?:api\s+)?key|authentication|鉴权|无效.{0,8}密钥/.test(text)?'authentication':
  /moderation|safety|content.policy|审核|违规/.test(text)?'content_policy':'unclassified';
 return {httpStatus:status,category};
}
