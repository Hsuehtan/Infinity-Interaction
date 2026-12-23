import {randomUUID} from 'node:crypto';
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate';
import {provisionUser,type Actor} from '../../server/auth';
import {database} from '../../server/db';
import {commitProjectImport,previewProjectImport,readImportBackup} from '../../server/project-import';
import {deleteMedia} from '../../server/storage';
import {exportProjectArchive} from '../../server/project-export';
import {getProject} from '../../server/projects';
import {projectArchiveDownloadName,projectArchiveFormat,projectArchiveManifest,projectArchiveVersion} from '../../shared/project-archive';

let owner:Actor,stranger:Actor;const importedIds:string[]=[];
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="64" height="36"><rect width="64" height="36" fill="#123456"/></svg>';
const manifest=(assetPath='assets/frame.svg',nodeType='start')=>({
  format:projectArchiveFormat,schemaVersion:projectArchiveVersion,id:'fixture',title:'工程备份',
  graphData:{
    nodes:[
      {id:'start',type:nodeType,position:{x:0,y:0},data:{type:nodeType,title:'开场',bodyText:'保留正文',timeline:{version:2,duration:2,bookmarks:[],tracks:[{id:'visual',type:'media',name:'画面',clips:[{id:'clip',type:'image',name:'画面',startTime:0,duration:2,src:assetPath,assetId:'old-asset',enabled:true}]}]}}},
      {id:'end',type:'end',position:{x:300,y:0},data:{type:'end',title:'结局',bodyText:''}},
    ],
    edges:[{id:'edge',source:'start',sourceHandle:'node:default',target:'end'}],
  },
  assets:[{id:'old-asset',type:'image',name:'frame.svg',path:assetPath,metadata:{width:64,height:36}}],
  metadata:{references:[{id:'hero',category:'person',name:'主角',description:'旧设定',assetIds:['old-asset']}]},
});
const archive=(value:unknown=manifest())=>zipSync({[projectArchiveManifest]:strToU8(JSON.stringify(value)),'assets/frame.svg':strToU8(svg)});
const projectCount=async()=>Number((await database().query('SELECT count(*) n FROM projects WHERE owner_id=$1',[owner.id])).rows[0].n);

beforeAll(async()=>{owner=await provisionUser(`import-${randomUUID()}`,`Password-${randomUUID()}`);stranger=await provisionUser(`import-${randomUUID()}`,`Password-${randomUUID()}`);});
afterAll(async()=>{for(const id of importedIds){const rows=(await database().query('SELECT storage_key FROM assets WHERE project_id=$1',[id])).rows;await Promise.all(rows.map(row=>deleteMedia(row.storage_key)));await database().query('DELETE FROM assets WHERE project_id=$1',[id]);await database().query('DELETE FROM projects WHERE id=$1',[id]);}for(const actor of [owner,stranger].filter(Boolean))await database().query('DELETE FROM users WHERE id=$1',[actor.id]);await database().end();});

describe('Infinite Interaction 工程备份恢复',()=>{
  it('previews and imports a zip into a new project with remapped ready media and an owner-only original backup',async()=>{
    const source=archive(),report=previewProjectImport(source,'backup.zip');
    expect(report).toMatchObject({title:'工程备份',format:'zip',archiveFormat:projectArchiveFormat,scenes:2,edges:1,assets:1,canImport:true,issues:[]});
    const commandId=randomUUID(),first=await commitProjectImport(owner,source,'backup.zip',commandId);importedIds.push(first.id);
    expect(first).toMatchObject({title:'工程备份',revision:0,hasImportBackup:true});expect(first.assets).toHaveLength(1);expect(first.assets[0]).toMatchObject({type:'image',name:'frame.png',metadata:{width:64,height:36,mime:'image/png'}});
    expect(first.references).toEqual([{id:'hero',category:'person',name:'主角',description:'旧设定',assetIds:[first.assets[0].id]}]);
    expect(first.graph.nodes[0].data.timeline?.tracks[0].clips[0]).toMatchObject({assetId:first.assets[0].id,src:`/api/projects/${first.id}/assets/${first.assets[0].id}/content`});
    expect(await commitProjectImport(owner,source,'backup.zip',commandId)).toMatchObject({id:first.id});
    expect(await getProject(owner,first.id)).toMatchObject({hasImportBackup:true});
    expect(await readImportBackup(owner,first.id)).toMatchObject({name:projectArchiveDownloadName});expect((await readImportBackup(owner,first.id)).bytes.equals(Buffer.from(source))).toBe(true);
    await expect(readImportBackup(stranger,first.id)).rejects.toMatchObject({status:404});
  });
  it('rejects unsupported gameplay and restores missing media supplied by the owner',async()=>{
    const before=await projectCount();
    const unsupportedSource=archive(manifest('assets/frame.svg','combat'));
    const unsupported=previewProjectImport(unsupportedSource,'unsupported.zip');
    expect(unsupported.canImport).toBe(false);
    expect(unsupported.issues).toContainEqual(expect.objectContaining({severity:'error',code:'UNSUPPORTED_NODE',location:'graphData.nodes[0]'}));
    await expect(commitProjectImport(owner,unsupportedSource,'unsupported.zip',randomUUID())).rejects.toMatchObject({code:'IMPORT_BLOCKED'});
    const missing=structuredClone(manifest());missing.assets=[];
    const missingSource=archive(missing),missingReport=previewProjectImport(missingSource,'missing.zip');
    expect(missingReport.issues).toContainEqual(expect.objectContaining({code:'MISSING_ASSET'}));
    expect(missingReport.relinks).toEqual([expect.objectContaining({assetId:'old-asset',type:'image'})]);
    const relinked=await commitProjectImport(owner,missingSource,'missing.zip',randomUUID(),new Map([['old-asset',{name:'replacement.svg',bytes:strToU8(svg)}]]));importedIds.push(relinked.id);
    expect(relinked.assets).toHaveLength(1);expect(relinked.graph.nodes[0].data.timeline?.tracks[0].clips[0]).toMatchObject({assetId:relinked.assets[0].id});
    expect(await projectCount()).toBe(before+1);
  });
  it('rejects the retired formats at both entry points and leaves existing projects intact',async()=>{
    const legacyManifest=Object.fromEntries(Object.entries(manifest()).filter(([key])=>key!=='format'));
    const json=strToU8(JSON.stringify(legacyManifest));
    const existing=await commitProjectImport(owner,archive(),'backup.zip',randomUUID());importedIds.push(existing.id);
    await database().query("UPDATE project_imports SET report='{}',source_bytes=$1,source_name='project.openfmv.json' WHERE project_id=$2",[Buffer.from(json),existing.id]);
    const before=await projectCount();
    for(const source of [json,zipSync({'project.openfmv.json':json}),zipSync({'folder/browser-import.openfmv.json':json}),zipSync({[projectArchiveManifest]:json})]){
      expect(()=>previewProjectImport(source,'backup.zip')).toThrowError(expect.objectContaining({code:'UNSUPPORTED_PROJECT_ARCHIVE'}));
      await expect(commitProjectImport(owner,source,'backup.zip',randomUUID())).rejects.toMatchObject({code:'UNSUPPORTED_PROJECT_ARCHIVE'});
    }
    expect(await projectCount()).toBe(before);
    const persisted=await getProject(owner,existing.id);
    expect(persisted.graph).toEqual(existing.graph);
    expect(persisted).not.toHaveProperty('hasImportBackup');
    await expect(readImportBackup(owner,existing.id)).rejects.toMatchObject({status:404});
    expect((await database().query('SELECT source_bytes FROM project_imports WHERE project_id=$1',[existing.id])).rows[0].source_bytes).toEqual(Buffer.from(json));
    expect(()=>previewProjectImport(archive({...manifest(),schemaVersion:2}),'backup.zip')).toThrowError(expect.objectContaining({code:'UNSUPPORTED_PROJECT_ARCHIVE_VERSION'}));
  });
  it('rejects archive traversal and rolls back when an archive asset is absent',async()=>{
    expect(()=>previewProjectImport(zipSync({['../'+projectArchiveManifest]:strToU8(JSON.stringify(manifest()))}),'unsafe.zip')).toThrowError(expect.objectContaining({code:'UNSAFE_ARCHIVE_PATH'}));
    const oversized=archive(),signature=Buffer.from([0x50,0x4b,0x01,0x02]),central=Buffer.from(oversized).indexOf(signature);expect(central).toBeGreaterThan(0);new DataView(oversized.buffer,oversized.byteOffset+central).setUint32(24,101*1024*1024,true);
    expect(()=>previewProjectImport(oversized,'oversized.zip')).toThrowError(expect.objectContaining({code:'ARCHIVE_ENTRY_TOO_LARGE'}));
    const source=zipSync({[projectArchiveManifest]:strToU8(JSON.stringify(manifest()))});
    const before=await projectCount();
    await expect(commitProjectImport(owner,source,'missing.zip',randomUUID())).rejects.toMatchObject({code:'IMPORT_BLOCKED'});
    expect(await projectCount()).toBe(before);
  });
  it('remaps versioned prop references and preserves historical other without silently dropping files',async()=>{
    const sourceManifest=manifest();
    sourceManifest.metadata.references=[
      {schemaVersion:2,id:'prop-one',category:'prop',name:'道具',description:'旧地图',assetIds:['old-asset'],details:{}},
      {id:'legacy-other',category:'other',name:'旧备注',description:'',assetIds:['old-asset']},
    ] as typeof sourceManifest.metadata.references;
    const withRelations={...sourceManifest,metadata:{...sourceManifest.metadata,referenceRelations:[{endpointLow:'legacy-other',endpointHigh:'prop-one'}]}};
    const source=archive(withRelations),imported=await commitProjectImport(owner,source,'references.zip',randomUUID());importedIds.push(imported.id);
    expect(imported.references).toEqual([
      {schemaVersion:2,id:'prop-one',category:'prop',name:'道具',description:'旧地图',assetIds:[imported.assets[0].id],details:{}},
      {id:'legacy-other',category:'other',name:'旧备注',description:'',assetIds:[imported.assets[0].id]},
    ]);
    await expect(exportProjectArchive(stranger,imported.id)).rejects.toMatchObject({status:404});
    const backup=await exportProjectArchive(owner,imported.id);
    const restoredManifest=JSON.parse(strFromU8(unzipSync(backup)[projectArchiveManifest]));
    expect(restoredManifest).toMatchObject({format:projectArchiveFormat,schemaVersion:projectArchiveVersion});
    expect(restoredManifest.metadata).not.toHaveProperty('referenceRelations');
    const again=await commitProjectImport(owner,backup,'roundtrip.zip',randomUUID());importedIds.push(again.id);
    expect(again.references.map(reference=>({...reference,assetIds:reference.assetIds.map(id=>id===again.assets[0].id?'mapped':id)}))).toEqual(imported.references.map(reference=>({...reference,assetIds:reference.assetIds.map(id=>id===imported.assets[0].id?'mapped':id)})));
    const broken=structuredClone(sourceManifest);broken.metadata.references[0].assetIds=['missing-reference-file'];
    expect(previewProjectImport(archive(broken),'broken-reference.zip').issues).toContainEqual(expect.objectContaining({code:'MISSING_REFERENCE_ASSET',location:'metadata.references[0]'}));
  });
});
