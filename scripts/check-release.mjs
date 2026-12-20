import {execFileSync} from 'node:child_process';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:8*1024*1024});
const entries=git('ls-files','--stage','-z').split('\0').filter(Boolean);
const paths=entries.map(entry=>entry.slice(entry.indexOf('\t')+1));
if(!paths.length) throw Error('Stage the release files first.');
const blocked=/(^|\/)(?:\.env(?!\.example$)|\.next\/|node_modules\/|logs\/|data\/|run\/|uploads\/|backups\/|config(?:\.local)?\.enc\.json)|\.(?:key|pem|eml|sql\.gz|log|csv|xlsx|zip|dump|sqlite|bak)$/i;
const privateData=/-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----|\bsk-[0-9a-zA-Z_-]{25,}|postgresql:\/\/[^@/\s]+:[a-zA-Z0-9]{12,}@|[a-z]:[\\/]Users[\\/][^\\/]+[\\/]|(?:SMTP_PASS|IMAP_PASS|UNSUBSCRIBE_SECRET|AI_API_KEY)\s*=\s*["']?[a-z0-9_-]{22,}/i;
const errors=[];
const ids=entries.map(entry=>entry.split(' ')[1]);
const blobs=execFileSync('git',['cat-file','--batch'], {
 input:ids.join('\n')+'\n',maxBuffer:32*1024*1024
});
let offset=0;
for(const [i,name] of paths.entries()){
 const end=blobs.indexOf(10,offset);
 const [id,type,length]=blobs.toString('ascii',offset,end).split(' ');
 if(id!==ids[i] || type!=='blob' || !/^100(644|755) /.test(entries[i]))throw Error('Unexpected file: '+name);
 offset=end+1;
 const data=blobs.subarray(offset,offset+Number(length));
 offset+=Number(length)+1;
 if(/^docs\/(cover|templates|inbox|campaigns)\.png$/.test(name)){
   if(data.length>2_000_000 || !data.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))errors.push(name);
   let pos=8;
   while(pos+12<=data.length){
     const type=data.toString('ascii',pos+4,pos+8);
     if(!['IHDR','IDAT','IEND','sRGB','gAMA','pHYs','cHRM','sBIT'].includes(type))errors.push(name);
     pos+=12+data.readUInt32BE(pos);
     if(type==='IEND')break;
   }
   if(pos!==data.length || data.toString('ascii',pos-8,pos-4)!=='IEND')errors.push(name);
   continue;
 }
 const text=data.toString('utf8');
 if(blocked.test(name)||text.includes('\0')||privateData.test(text))errors.push(name);
}
if(errors.length)throw Error('Review staged content: '+errors.join(', '));
console.log('Checked '+paths.length+' staged files. Manually review all screenshots and content before publishing.');
