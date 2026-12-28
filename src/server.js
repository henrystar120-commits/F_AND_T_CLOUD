'use strict';
require('dotenv').config({path:require('node:path').resolve(process.cwd(),'.env')});
const http=require('node:http'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const storage=require('./modules/storage'),database=require('./modules/database'),compute=require('./modules/compute'),network=require('./modules/network'),backup=require('./modules/backup'),host=require('./modules/server'),security=require('./modules/security'),agents=require('./modules/agents'),audit=require('./modules/audit');
const HOST=process.env.FNT_HOST||'0.0.0.0',PORT=Number.parseInt(process.env.PORT||process.env.FNT_PORT||'8097',10),ROOT=path.resolve(__dirname,'..'),DASH=path.join(ROOT,'public','index.html');
function send(res,code,obj){const b=JSON.stringify(obj);res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(b),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer'});res.end(b);}
function admin(req,res){if(!security.authorized(req)){send(res,401,{ok:false,error:'Authentification administrateur requise.'});return false;}return true;}
function body(req,limit=8192){return new Promise((resolve,reject)=>{let s='',n=0;req.on('data',c=>{n+=c.length;if(n>limit){reject(new Error('Payload trop volumineux'));req.destroy();}else s+=c;});req.on('end',()=>{try{resolve({raw:s,value:s?JSON.parse(s):{}})}catch{reject(new Error('JSON invalide'))}});req.on('error',reject);});}
async function serviceList(){const [s,d,c,n,a,bk]=await Promise.all([storage.status(),database.status(),compute.status(),network.status(),agents.list(),backup.status()]);return [
{id:'core',name:'F&T CLOUD CORE',status:'online',details:{version:'1.3.1',host:HOST,port:PORT}},
{id:'storage',name:'F&T STORAGE',status:s.status,details:s},{id:'database',name:'F&T DATABASE',status:d.status,details:d},
{id:'compute',name:'F&T COMPUTE',status:c.status,details:c},{id:'network',name:'F&T NETWORK',status:n.status,details:n},
{id:'monitor',name:'F&T MONITOR',status:'online',details:{mode:'local host/process metrics'}},
{id:'backup',name:'F&T BACKUP',status:bk.status,details:bk},
{id:'server',name:'F&T SERVER',status:'online',details:host.status()},
{id:'security',name:'F&T SECURITY',status:security.tokenConfigured()?'online':'degraded',details:{adminTokenConfigured:security.tokenConfigured(),adminActionsProtected:true}},
{id:'agents',name:'F&T AGENT HUB',status:'online',details:{registered:a.length,online:a.filter(x=>x.online).length,revoked:a.filter(x=>x.revokedAt).length,remoteExecution:false}}];}
const srv=http.createServer(async(req,res)=>{const u=new URL(req.url,'http://localhost');try{
 if(req.method==='GET'&&u.pathname==='/api/health')return send(res,200,{ok:true,service:'F&T CLOUD',version:'1.3.1'});
 if(req.method==='GET'&&u.pathname==='/api/services'){if(!admin(req,res))return;return send(res,200,{ok:true,checkedAt:new Date().toISOString(),services:await serviceList()});}
 if(req.method==='GET'&&u.pathname==='/api/metrics'){if(!admin(req,res))return;const m=process.memoryUsage();return send(res,200,{ok:true,process:{node:process.version,uptimeSeconds:Math.floor(process.uptime()),memory:m},host:{platform:os.platform(),architecture:os.arch(),cpuCount:os.cpus().length,totalMemoryBytes:os.totalmem(),freeMemoryBytes:os.freemem()}});}
 if(req.method==='GET'&&u.pathname==='/api/agents/heartbeat')return send(res,405,{ok:false,error:'POST requis'});
 if(req.method==='POST'&&u.pathname==='/api/agents/heartbeat'){const b=await body(req,4096);const ok=await agents.heartbeat(b.raw,req.headers['x-fnt-timestamp'],req.headers['x-fnt-agent-id'],req.headers['x-fnt-signature']);return send(res,ok?200:401,{ok});}
 if(req.method==='GET'&&u.pathname==='/api/agents'){if(!admin(req,res))return;return send(res,200,{ok:true,agents:await agents.list()});}
 if(req.method==='POST'&&u.pathname==='/api/agents/enroll'){if(!admin(req,res))return;const b=await body(req);const a=await agents.create(b.value);await audit.record('agent.enrolled',{id:a.id,name:a.name});return send(res,201,{ok:true,agent:a,note:'Secret affiché une seule fois. Transmets-le par canal privé.'});}
 if(req.method==='POST'&&u.pathname==='/api/agents/rotate'){if(!admin(req,res))return;const b=await body(req);if(!b.value.id)return send(res,400,{ok:false,error:'ID requis'});const a=await agents.rotate(String(b.value.id));if(!a)return send(res,404,{ok:false,error:'Agent introuvable'});await audit.record('agent.secret_rotated',{id:a.id});return send(res,200,{ok:true,agent:a,note:'Secret affiche une seule fois.'});}
 if(req.method==='POST'&&u.pathname==='/api/agents/revoke'){if(!admin(req,res))return;const b=await body(req);if(!b.value.id)return send(res,400,{ok:false,error:'ID requis'});const ok=await agents.revoke(String(b.value.id));if(ok)await audit.record('agent.revoked',{id:String(b.value.id)});return send(res,ok?200:404,{ok,error:ok?undefined:'Agent introuvable'});}
 if(req.method==='GET'&&u.pathname==='/api/audit'){if(!admin(req,res))return;return send(res,200,{ok:true,events:await audit.list(Number(u.searchParams.get('limit'))||100)});}
 if(req.method==='GET'&&u.pathname==='/api/backup/list'){if(!admin(req,res))return;return send(res,200,{ok:true,backups:await backup.listSnapshots()});}
 if(req.method==='POST'&&u.pathname==='/api/backup/create'){if(!admin(req,res))return;const b=await backup.createSnapshot();await audit.record('backup.created',{name:b.name,status:b.status,summary:b.summary||null});return send(res,b.status==='failed'?500:201,{ok:b.status!=='failed',backup:b});}
 if(req.method==='GET'&&u.pathname==='/api/server'){if(!admin(req,res))return;return send(res,200,{ok:true,server:host.status()});}
 if(req.method==='GET'&&u.pathname==='/api/compute'){if(!admin(req,res))return;return send(res,200,{ok:true,compute:await compute.status()});}
 if(req.method==='GET'&&u.pathname==='/api/platform'){if(!admin(req,res))return;return send(res,200,{ok:true,name:'F&T CLOUD',version:'1.3.1',platform:'cross-platform',agentProtocol:'HMAC-SHA256 monotonic timestamp heartbeat',remoteExecution:false,supportedAgentOS:['Linux','Windows','macOS']});}
 if(req.method==='GET'&&u.pathname==='/'){const b=await fs.readFile(DASH);res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY'});return res.end(b);}
 return send(res,404,{ok:false,error:'Not found'});
 }catch(e){const message=String(e.message||'Request failed').slice(0,160);const clientError=/JSON invalide|Payload trop volumineux|ID requis|Agent ID invalide/.test(message);return send(res,clientError?400:500,{ok:false,error:message});}});
srv.listen(PORT,HOST,()=>console.log(`[F&T CLOUD 1.3.1] http://${HOST}:${PORT}`));
function stop(){srv.close(()=>process.exit(0));setTimeout(()=>process.exit(1),5000).unref();}process.on('SIGINT',stop);process.on('SIGTERM',stop);
