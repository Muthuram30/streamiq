import {readdir,readFile,mkdir,writeFile} from 'node:fs/promises';
const types = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript',
  '.jpg':'image/jpeg','.mp4':'video/mp4','.m4s':'video/iso.segment','.m3u8':'application/vnd.apple.mpegurl','.json':'application/json'};
const assets = {};
for (const dir of ['web','media']) {
  for (const file of await readdir(dir)) {
    const ext = file.slice(file.lastIndexOf('.'));
    const binary = ['.jpg','.mp4','.m4s'].includes(ext);
    const path = file === 'index.html' ? '/' : (dir === 'media' ? '/media/' : '/') + file;
    assets[path] = [types[ext], await readFile(dir+'/'+file,binary ? 'base64' : 'utf8'),binary];
  }
}
await mkdir('dist/server',{recursive:true});
const worker = await Promise.all(['auth.js', 'worker.js'].map(file => readFile(file, 'utf8')));
await writeFile('dist/server/index.js','const assets = '+JSON.stringify(assets)+';\n'+worker.join('\n'));
