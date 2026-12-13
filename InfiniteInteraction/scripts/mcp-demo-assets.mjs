import sharp from 'sharp';
import {mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';

const directory=resolve(process.argv[2]||'/private/tmp/ii-fogharbor-demo');
const scenes=[
 {key:'arrival',title:'最后一班渡轮',chapter:'00 / 雾港信号',lines:['23:47，暴风雨切断了港口的灯光。','最后一班渡轮载着十二名乘客，正在驶向暗礁。','你是今夜唯一的守塔人。先去哪里？'],hint:'操作提示：点击画面下方的选项。选择会改变航线与结局。',kind:'start',color:'#78e9df'},
 {key:'radio',title:'噪声里的求救',chapter:'01 / 灯塔无线电室',lines:['旧无线电只剩最后一格电。','桌上便笺写着：三短、三长、三短。','你可以呼叫渡轮，也可以相信旧航标。'],hint:'仔细辨认求救信号，再选择下一步。',kind:'scene',color:'#8ac7ff'},
 {key:'pier',title:'抓住那根缆绳',chapter:'02 / 暴雨码头',lines:['巨浪掀翻了登船梯，救生艇正在漂离码头。','一根橙色缆绳从你面前甩过。','看准时机，拉住它！'],hint:'限时操作：按钮出现后，8 秒内点击「抓住缆绳」。',kind:'scene',color:'#ffb66f'},
 {key:'engine',title:'让心脏重新跳动',chapter:'03 / 应急机房',lines:['渡轮收到消息，却仍然看不见安全航道。','备用发电机的手摇柄锈住了。','连续推动它五次，把电送回灯塔。'],hint:'连点挑战：10 秒内点击按钮 5 次。',kind:'scene',color:'#ffce7b'},
 {key:'beacon',title:'把光送进迷雾',chapter:'04 / 灯塔透镜',lines:['电流回来了，灯塔的透镜却偏离航道。','向右上方那盏金色灯光伸出手。','只要校准光束，渡轮就能避开暗礁。'],hint:'区域挑战：10 秒内点击右上方的金色透镜区域。',kind:'scene',color:'#ffe9a8'},
 {key:'decision',title:'最后一道舱门',chapter:'05 / 渡轮甲板',lines:['灯光指引渡轮抵达浅水区。','后舱还有乘客；驾驶室里藏着事故航海日志。','海水正在上涨。你决定把最后的时间留给谁？'],hint:'最终选择：两条路线都有独立结局，可以重新开始体验。',kind:'scene',color:'#82ecc6'},
 {key:'lost',title:'结局 / 无声的航标',chapter:'ENDING 01 / 迷航',lines:['你选择相信一张过期的海图。','旧航标在风暴中早已熄灭，渡轮错过了港口。','第二天，人们只找到一段没有发出的求救录音。'],hint:'复盘线索：无线电室里的便笺，写着真正的求救信号。',kind:'end',color:'#aaadc8'},
 {key:'drift',title:'结局 / 错过的缆绳',chapter:'ENDING 02 / 漂流',lines:['缆绳从指尖滑过。','救生艇消失在雾里，你被困在断裂的码头。','天亮后救援队找到你，但渡轮已经驶入外海。'],hint:'复盘线索：看到限时按钮后立即点击，别等倒计时结束。',kind:'end',color:'#a3bed7'},
 {key:'blackout',title:'结局 / 黎明之前',chapter:'ENDING 03 / 灯灭',lines:['最后一点电光没能穿过浓雾。','渡轮在远处抛锚，乘客们等待一场迟来的救援。','你守在灯塔里，直到雨停。'],hint:'复盘线索：快速启动发电机，再点亮右上方的透镜。',kind:'end',color:'#b5a3d8'},
 {key:'rescue',title:'结局 / 十二盏灯',chapter:'ENDING 04 / 全员归港',lines:['你打开后舱，让十二名乘客依次踏上甲板。','渡轮沿着你点亮的光束，缓缓驶入港口。','天亮时，十二扇窗都亮起了灯。今夜，无人缺席。'],hint:'最佳结局达成。谢谢你，雾港最后的守塔人。',kind:'end',color:'#9ff0c0'},
 {key:'witness',title:'结局 / 留下证词的人',chapter:'ENDING 05 / 证人',lines:['你带着航海日志登上救援艇。','日志证明了旧航标失修的真相，港口终于被调查。','你留下了证词，却永远记得那道没有打开的舱门。'],hint:'另一种结局。重新开始，看看你能否带所有人一起回家。',kind:'end',color:'#f1c18a'},
];
const escape=value=>value.replace(/[<>&"]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]));
await mkdir(directory,{recursive:true});
const manifest=[];
for(const [index,scene] of scenes.entries()){
 const stars=Array.from({length:45},(_,n)=>`<circle cx="${(n*197+71)%1600}" cy="${(n*83+21)%450}" r="${n%3+1}" fill="#d9eefa" opacity="${.1+(n%4)*.06}"/>`).join('');
 const rain=Array.from({length:28},(_,n)=>`<path d="M${n*63-100} 80l-110 620" stroke="#b1dbed" stroke-opacity=".065" stroke-width="2"/>`).join('');
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#0a1427"/><stop offset="1" stop-color="#243c50"/></linearGradient><linearGradient id="sea" x2="0" y2="1"><stop stop-color="#183a4c"/><stop offset="1" stop-color="#080e1d"/></linearGradient><linearGradient id="beam"><stop stop-color="${scene.color}" stop-opacity=".45"/><stop offset="1" stop-color="${scene.color}" stop-opacity="0"/></linearGradient></defs>
 <rect width="1600" height="900" fill="url(#sky)"/>${stars}${rain}<circle cx="1390" cy="160" r="64" fill="#d3e1e9" opacity=".08"/>
 <path d="M0 600Q180 570 360 605T750 590T1130 610T1600 585V900H0Z" fill="url(#sea)"/>
 <path d="M980 740l105-130 95 30 110-60 310 170v150H920Z" fill="#0a1621"/>
 <path d="M1220 650l28-345h70l35 345Z" fill="#a9b3b2"/><path d="M1220 650l12-140h110l11 140Z" fill="#6d777d"/><path d="M1240 423h84l8 56h-97Z" fill="#d6c9ad"/>
 <path d="M1230 305h99v-43h-99Z" fill="#131e2a"/><path d="M1220 262l62-47 58 47Z" fill="#506473"/><rect x="1248" y="272" width="65" height="29" rx="3" fill="${scene.color}"/>
 <path d="M1280 285L1580 160V425Z" fill="url(#beam)"/><circle cx="1280" cy="286" r="43" fill="${scene.color}" opacity=".12"/>
 <path d="M1000 655h145l-25 28h-100Z" fill="#1a2632"/><path d="M1045 651v-23h48v23" fill="#a6c3cc" opacity=".5"/><rect x="1062" y="610" width="4" height="25" fill="#b6d1dd"/>
 ${Array.from({length:7},(_,n)=>`<path d="M${940+n*80} ${720+n*17}h100" stroke="${scene.color}" opacity=".13" stroke-width="2"/>`).join('')}
 <path d="M0 0H980V900H0Z" fill="#081221" opacity=".60"/><rect x="72" y="74" width="44" height="4" fill="${scene.color}"/>
 <text x="136" y="86" fill="${scene.color}" font-size="20" font-family="PingFang SC, sans-serif" letter-spacing="4">${escape(scene.chapter)}</text>
 <text x="72" y="205" fill="#f0f4f6" font-size="58" font-weight="700" font-family="PingFang SC, sans-serif">${escape(scene.title)}</text>
 ${scene.lines.map((line,n)=>`<text x="76" y="${294+n*63}" fill="#d5e0e8" font-size="29" font-family="PingFang SC, sans-serif">${escape(line)}</text>`).join('')}
 <rect x="72" y="527" width="830" height="86" rx="12" fill="${scene.color}" opacity=".06"/><text x="94" y="578" fill="${scene.color}" font-size="22" font-family="PingFang SC, sans-serif">${escape(scene.hint)}</text>
 <text x="76" y="846" fill="#768d9f" font-size="16" font-family="PingFang SC, sans-serif" letter-spacing="3">FOG HARBOR / MCP ACCEPTANCE / ${String(index+1).padStart(2,'0')} OF 11</text>
 </svg>`;
 const bytes=await sharp(Buffer.from(svg)).png().toBuffer();const path=resolve(directory,`${scene.key}.png`);await writeFile(path,bytes);
 manifest.push({...scene,path,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),mime:'image/png'});
}
await writeFile(resolve(directory,'manifest.json'),JSON.stringify(manifest,null,2));
console.log(JSON.stringify({directory,manifest:resolve(directory,'manifest.json'),count:manifest.length}));
