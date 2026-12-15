import { build } from 'esbuild';
import { readFile, writeFile, readdir, mkdir, rm } from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
await mkdir('dist',{recursive:true});
// Vercel can run the package prepare hook again while copying the studio.
// Clear SDK outputs without deleting an already-built website underneath it.
for(const entry of await readdir('dist'))if(entry!=='studio')await rm(`dist/${entry}`,{recursive:true,force:true});
await promisify(execFile)(process.execPath,[require.resolve('typescript/bin/tsc'),'-p','tsconfig.build.json']);
await mkdir('dist', {recursive:true});
await build({entryPoints:['src/index.ts','src/react.tsx','src/editor.ts'],bundle:true,format:'esm',platform:'browser',target:'es2022',outdir:'dist',external:['react','react-dom','react/jsx-runtime'],splitting:true,jsx:'automatic'});

async function cleanDeclarations(directory) {
 for(const entry of await readdir(directory,{withFileTypes:true})) {
  const path=`${directory}/${entry.name}`;
  if(entry.isDirectory()) {if(entry.name!=='studio')await cleanDeclarations(path);}
  else if(path.endsWith('.d.ts'))await writeFile(path,(await readFile(path,'utf8')).replace(/^import ['"][^'"]+\.css['"];?\s*$/gm,''));
 }
}
await cleanDeclarations('dist');
