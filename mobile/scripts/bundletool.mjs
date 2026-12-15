import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const version='1.18.3';
const checksum='a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29';
const path=fileURLToPath(new URL(`../../.scratch/bundletool/bundletool-all-${version}.jar`,import.meta.url));
if(!existsSync(path)){
 const res=await fetch(`https://github.com/google/bundletool/releases/download/${version}/bundletool-all-${version}.jar`,{signal:AbortSignal.timeout(120000)});
 if(!res.ok)throw new Error(`bundletool download: HTTP ${res.status}`);
 const bytes=Buffer.from(await res.arrayBuffer());
 if(createHash('sha256').update(bytes).digest('hex')!==checksum)throw new Error('bundletool checksum mismatch');
 mkdirSync(fileURLToPath(new URL('../../.scratch/bundletool',import.meta.url)),{recursive:true});writeFileSync(path,bytes);
}
if(createHash('sha256').update(readFileSync(path)).digest('hex')!==checksum)throw new Error('bundletool checksum mismatch');
console.log(path);
