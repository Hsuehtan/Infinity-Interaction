import {build} from 'esbuild';
for(const [entry,outfile] of [['shared/track-validation.ts','../core/tracks.mjs'],['shared/static-svg.ts','../launcher/svg.mjs']]) {
  await build({entryPoints:[entry],outfile,bundle:true,minify:true,format:'esm',platform:'node',target:'node20',legalComments:'inline'});
}
