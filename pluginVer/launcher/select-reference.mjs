// Read-only selection manifest. Never sends files or mutates the author's reference order.
// node launcher/select-reference.mjs <project> <referenceId> <purpose> [assetId ...]
import {rootOf,state,fail} from './files.mjs';
import {assetUses} from '../core/references.mjs';

try {
  const [directory,referenceId,purpose,...requested]=process.argv.slice(2);
  if(!directory||!referenceId||!purpose?.trim()||purpose.length>500)
    fail('请指定工程目录、设定 ID 和用途，可在之后依次列出要用的素材 ID');
  const {project,revision,media}=state(rootOf(directory));
  const ref=project.references.find(r=>r.id===referenceId);
  if(!ref)fail('工程中找不到设定');
  const ids=requested.length?requested:[ref.assetIds[0]];
  if(new Set(ids).size!==ids.length)fail('同一文件只需选一次');
  const uses=assetUses(project),digests=new Set();
  const selection=ids.map(id=>{
    if(!ref.assetIds.includes(id))fail('所选素材不属于该设定');
    const file=media[id];
    if(!file)fail('请先恢复缺失或不可读的文件 '+id);
    if(digests.has(file.digest))fail('所选文件中有重复内容，请只保留一份');
    digests.add(file.digest);
    const {relativePath}=project.assets.find(a=>a.id===id);
    return {id,relativePath,sha256:file.digest,size:file.size,mime:file.mime,
      uses:uses.get(id)??[]};
  });
  console.log(JSON.stringify({revision,referenceId,purpose:purpose.trim(),selection}));
} catch(e) {
  console.error(JSON.stringify({error:e.status?e.message:'无法读取本地设定，请核对工程目录'}));
  process.exitCode=1;
}
