import { createServer } from 'node:http';
import { verifyUnsubToken } from '../lib/unsub-token.ts';
import { applyUnsubscribe } from '../lib/unsubscribe.ts';

if ((process.env.UNSUBSCRIBE_SECRET?.length ?? 0)<32) throw Error('Set UNSUBSCRIBE_SECRET');
const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Type','text/html; charset=utf-8');
  const match=/^\/unsubscribe\/([1-9]\d{0,9})\/([0-9a-f]{32})$/.exec(req.url);
  if(!match || Number(match[1])>2147483647 || !verifyUnsubToken(Number(match[1]),match[2]))
    return res.writeHead(404).end('Link unavailable');
  if(req.method==='GET')return res.end('<meta name="viewport" content="width=device-width"><title>MailDesk</title><form method="post"><button name="List-Unsubscribe" value="One-Click">Unsubscribe / 取消订阅</button></form>');
  if(req.method!=='POST')return res.writeHead(405).end();
  try {
    const ok=await applyUnsubscribe(Number(match[1]));
    res.writeHead(ok?200:404).end(ok?'Unsubscribed / 已退订':'Link unavailable');
  } catch {res.writeHead(503).end('Please retry later');}
});
server.listen(3102,process.env.UNSUBSCRIBE_BIND || '127.0.0.1');
