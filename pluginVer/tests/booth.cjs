// Test fixture generator only. Silent vector plates, local H.264 encoder.
const {chromium}=require('playwright-core'),fs=require('node:fs'),cp=require('node:child_process');
(async()=>{
 const b=await chromium.launch({channel:'chrome'}),p=await b.newPage();
 for(const scene of 'ABCD'){
  const png=await p.evaluate(s=>{
   const c=document.createElement('canvas');c.width=1280;c.height=720;
   const g=c.getContext('2d'),ink='#0a161c',brass='#fbd392',rust='#ba6541',metal='#36535a';
   function box(x,y,w,h,col,r=0){g.fillStyle=col;g.beginPath();g.roundRect(x,y,w,h,r);g.fill()}
   function dot(x,y,r,col){g.fillStyle=col;g.beginPath();g.arc(x,y,r,0,2*Math.PI);g.fill()}
   function text(x,y,z,t,col=brass){g.fillStyle=col;g.font='bold '+z+'px Menlo, sans-serif';g.fillText(t,x,y)}
   function light(x,y,r,col){let a=g.createRadialGradient(x,y,1,x,y,r);a.addColorStop(0,col);a.addColorStop(1,'transparent');return a}
   box(0,0,1280,720,ink);box(0,0,1280,720,light(760,360,745,'#487077'));
   if(s==='A'||s==='D'){
    for(let i=0;i<41;i++)box(i*32,0,4,720,'#04101822');
    box(604,118,544,318,'#0a1216',10);box(628,142,496,270,s==='D'?brass:'#29444b',4);
    for(let i=0;i<10;i++)for(let j=0;j<2;j++)box(641+i*48,344+j*32,42,60,'#18272c',16);
    box(0,520,1280,210,'#111d24');box(0,520,1280,5,rust);
    box(242,266,265,254,'#111d24',16);box(258,282,231,191,metal,10);
    for(let i=0;i<7;i++)box(295,346+i*10,103,4,ink);
    box(470,322,91,72,ink);box(553,312,31,90,rust,4);dot(450,401,13,brass);
    for(let x of [259,474]){
     dot(x,196,109,ink);dot(x,196,102,rust);dot(x,196,98,metal);dot(x,196,22,ink);dot(x,196,10,brass);
     for(let i=0;i<6;i++)dot(x+64*Math.cos(i*1.047),196+64*Math.sin(i*1.047),28,'#0d2026');
    }
    if(s==='D'){
     g.fillStyle='#ffdf8b70';g.beginPath();g.moveTo(584,330);g.lineTo(1124,143);g.lineTo(1124,406);g.lineTo(584,388);g.fill();
     box(0,0,1280,720,light(851,279,430,'#fff0bb'));text(704,300,44,'放 映 中',ink);
    }else{text(698,258,22,'MIDNIGHT   /   01');text(698,322,51,'夜班放映员','#fff0cb')}
   }else if(s==='B'){
    box(0,145,1280,430,brass);box(0,155,1280,410,ink);for(let i=0;i<30;i++)for(let y of [174,509])box(i*50-10,y,32,38,brass,4);
    box(232,235,816,250,rust,5);box(239,242,802,236,'#241b18',4);text(320,330,30,'ARCHIVE  /  EAST HALL');text(315,438,106,'N° 07-241');
    for(let i=0;i<12;i++)box(900+i*8,280,i%3+2,147,brass);
   }else{
    box(360,115,560,476,ink,22);box(376,131,528,444,metal,15);
    for(let x of [396,884])for(let y of [156,552])dot(x,y,7,ink);
    text(493,229,30,'PROJECTOR   01');box(420,265,440,211,ink,24);box(434,279,412,183,rust,19);box(438,283,404,11,brass,4);
    for(let i=0;i<12;i++)box(504+23*i,508,15,8,i<3?brass:ink);
   }
   box(0,0,1280,720,light(200,90,365,'#df985228'));
   const a=g.getImageData(0,0,1280,720);let seed=817;
   for(let i=0;i<a.data.length;i+=4){seed=seed*16807%2147483647;const n=seed%12-6;for(let k=0;k<3;k++)a.data[i+k]+=n}
   g.putImageData(a,0,0);return c.toDataURL().split(',')[1];
  },scene);
  const name='.local/p1/'+scene;
  fs.writeFileSync(name+'.png',Buffer.from(png,'base64'));
  cp.execFileSync(process.env.FFMPEG||'.local/p1/ffmpeg',['-loglevel','error','-y','-loop','1','-i',name+'.png','-vf',"eq=brightness='0.025*sin(2*t)':eval=frame",'-t','6','-an','-pix_fmt','yuv420p','-c:v','libx264','-movflags','+faststart',name+'.mp4']);
 }
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
