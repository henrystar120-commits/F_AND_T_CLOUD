'use strict';
require('dotenv').config({path:require('node:path').resolve(process.cwd(),'.env')});
const os=require('node:os'),crypto=require('node:crypto');
const CONTROLLER=(process.env.FNT_CONTROLLER_URL||'').replace(/\/+$/,''),ID=process.env.FNT_AGENT_ID||'',SECRET=process.env.FNT_AGENT_SECRET||'';
const INTERVAL=Math.max(15000,Math.min(60000,Number(process.env.FNT_AGENT_INTERVAL_MS)||30000));
if(!CONTROLLER||!ID||!SECRET){console.error('Configuration requise: FNT_CONTROLLER_URL, FNT_AGENT_ID, FNT_AGENT_SECRET');process.exit(2);}
const u=new URL(CONTROLLER);if(u.protocol!=='https:'&&!(u.hostname==='127.0.0.1'||u.hostname==='localhost')){console.error('HTTPS obligatoire hors machine locale.');process.exit(2);}
function snapshot(){return {id:ID,host:os.hostname(),os:`${os.type()} ${os.release()}`,platform:os.platform(),arch:os.arch(),cpuCount:os.cpus().length,totalMemoryBytes:os.totalmem(),freeMemoryBytes:os.freemem(),uptimeSeconds:Math.floor(os.uptime()),agentVersion:'1.1.0'};}
async function beat(){const body=JSON.stringify(snapshot()),ts=String(Date.now()),sig=crypto.createHmac('sha256',SECRET).update(ts+'.'+body).digest('hex');try{const r=await fetch(CONTROLLER+'/api/agents/heartbeat',{method:'POST',headers:{'content-type':'application/json','x-fnt-agent-id':ID,'x-fnt-timestamp':ts,'x-fnt-signature':sig},body,signal:AbortSignal.timeout(10000)});if(!r.ok)console.error(`[F&T AGENT] heartbeat refusé: HTTP ${r.status}`);else console.log(`[F&T AGENT] ${new Date().toISOString()} heartbeat accepté`);}catch(e){console.error('[F&T AGENT] contrôleur injoignable:',e.message);}}
console.log(`[F&T AGENT 1.1.0] ${os.hostname()} -> ${CONTROLLER}`);beat();setInterval(beat,INTERVAL);
