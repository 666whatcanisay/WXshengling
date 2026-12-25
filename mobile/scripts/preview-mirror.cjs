const http=require('http'),fs=require('fs'),path=require('path');
const root=path.resolve(process.env.FOREST_PREVIEW_DIST || path.join(__dirname,'../dist'));
const art=path.resolve(__dirname,'../../assets/pet-portraits-v1');
fs.cpSync(art,path.join(root,'pet-art/portrait/art'),{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
http.createServer((q,r)=>{const name=decodeURIComponent(q.url.split('?')[0]);const file=path.join(root,name==='/'?'index.html':name);if(!file.startsWith(root+path.sep)&&file!==root){r.writeHead(403);return r.end();}fs.readFile(file,(e,b)=>{if(e){r.writeHead(404);r.end('Not found');return;}r.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');r.end(b);});}).listen(5173,'127.0.0.1',()=>console.log('Mirror at http://127.0.0.1:5173'));
