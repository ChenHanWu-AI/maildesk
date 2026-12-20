import {randomBytes} from 'node:crypto';
import {writeFileSync} from 'node:fs';
const secret=()=>randomBytes(32).toString('hex');
const password=secret();
try {
  writeFileSync('.env', [
    'POSTGRES_PASSWORD='+password,
    'DATABASE_URL=postgresql://maildesk:'+password+'@127.0.0.1:55432/maildesk',
    'UNSUBSCRIBE_SECRET='+secret(),
    'MAIL_SEND_ENABLED=false','AI_AUTO_REPLY=false','SEND_DAILY_MAX=20',
    'SEND_MIN_INTERVAL_MS=5000','OFFER_CONTEXT=','UNSUBSCRIBE_BASE_URL=',''
  ].join('\n'),{flag:'wx',mode:0o600});
  console.log('Created .env with local credentials. Keep this file private.');
} catch(e) {
  if(e.code!=='EEXIST')throw e;
  console.log('Kept existing .env');
}
