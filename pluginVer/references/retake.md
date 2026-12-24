# 跨会话接手示例

委托为「保留我改的路线，只把 C 幕开关的长按改为 0.6 秒」。不使用聊天记忆中的旧图。先读 WORK 下现有工程和 --check 的完整结果，确认工程身份、素材与包没有意外变化。只在目标唯一且可用时写完整候选。以下以[夜班放映员](../examples/night/project.json)中的稳定 ID 为例，候选路径为 WORK 下全新普通文件，不覆盖原稿。用已安装 KIT 的 bin/node 执行。

```sh
"$KIT/bin/node" --input-type=module - "$WORK" "$KIT" "$CANDIDATE" <<'JS'
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const [work,kit,file]=process.argv.slice(2);
const check=()=>JSON.parse(execFileSync(path.join(kit,'open.command'),[work,'--check'],{maxBuffer:32*1024*1024}));
const before=check();
assert.equal(before.project.id,'night-projection');
const next=structuredClone(before.project);
const unique=(xs,id)=>{const matches=xs.filter(x=>x.id===id);assert.equal(matches.length,1);return matches[0]};
const tracks=unique(next.graph.nodes,'C').data.timeline.tracks;
const clip=unique(tracks.flatMap(t=>t.clips),'switch-hold');
assert.equal(clip.activity.kind,'native');
const target=unique(clip.activity.targets,'hold');
assert.equal(target.action,'hold');
assert.equal(target.trigger,'threshold');
assert.ok(.6 < (target.window ? target.window[1]-target.window[0] : clip.duration));
const previous=target.holdSec;
assert.notEqual(previous,.6);
target.holdSec=.6;
assert.deepEqual(next.graph.edges,before.project.graph.edges);
assert.equal(check().revision,before.revision);
fs.writeFileSync(file,JSON.stringify(next,null,2),{flag:'wx',mode:0o600});
console.log(JSON.stringify({digest:before.digest,previous,holdSec:.6}));
JS
```

读取打印的 digest，核对差异后按[安全保存](edit.md)提交。重新读盘比对候选与已保存工程，确认连线、B 的资源、成就和其他轨道未变化。注意 C 的字幕若仍写着「一秒」，严格只改时长时告知作者；若委托包括同步文案，才把同幕 line-C 改成「按住开关，让光穿过胶片。」等准确提示。以当前实际入口实玩成功和超时。若作者改线导致 C 不可达，保留改线、从 C 单幕试玩并报告，不擅自改回。
