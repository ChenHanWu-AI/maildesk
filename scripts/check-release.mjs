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
 const text=blobs.toString('utf8',offset,offset+Number(length));
 offset+=Number(length)+1;
 if(blocked.test(name)||text.includes('\0')||privateData.test(text))errors.push(name);
}
if(errors.length)throw Error('Review staged content: '+errors.join(', '));
console.log('Checked '+paths.length+' staged text files. Manual review still required.');
