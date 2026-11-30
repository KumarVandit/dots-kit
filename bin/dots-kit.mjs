#!/usr/bin/env node
import { cp, mkdir, access } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const [command, destination] = process.argv.slice(2);
if (command !== 'assets' || !destination) {
  console.log('Usage: dots-kit assets <public-directory>');
  process.exitCode = command ? 1 : 0;
} else {
  const target=resolve(destination,'dots-kit');
  try { await access(target); throw new Error(`${target} already exists. Choose a new destination or remove the old assets first.`); }
  catch(error) { if(error.code !== 'ENOENT') throw error; }
  await mkdir(resolve(destination),{recursive:true});
  await cp(fileURLToPath(new URL('../public/dots-kit/',import.meta.url)),target,{recursive:true,errorOnExist:true,force:false});
  console.log(`Character assets copied to ${target}`);
}
