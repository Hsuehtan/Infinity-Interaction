// Generate the Node-only validator from the same code that reads untrusted packages in the browser.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
await build({absWorkingDir:fileURLToPath(new URL('.', import.meta.url)),entryPoints:['gameplay-validation.ts'],bundle:true,
    outfile:'../launcher/validate-web.mjs',platform:'node',format:'esm',minify:true,charset:'utf8',legalComments:'eof'});
