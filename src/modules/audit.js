'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const FILE=path.resolve(__dirname,'..','..','data','audit.jsonl');
async function record(event,details={}){await fs.mkdir(path.dirname(FILE),{recursive:true});const row={at:new Date().toISOString(),event:String(event).slice(0,80),details};await fs.appendFile(FILE,JSON.stringify(row)+'\n',{mode:0o600});}
async function list(limit=100){let s;try{s=await fs.readFile(FILE,'utf8')}catch(e){if(e.code==='ENOENT')return [];throw e;}return s.trim().split('\n').filter(Boolean).slice(-Math.max(1,Math.min(200,limit))).reverse().map(x=>{try{return JSON.parse(x)}catch{return null}}).filter(Boolean);}
module.exports={record,list};
