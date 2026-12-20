import { unsubToken, unsubscribeMailto } from './unsub-token.ts';

export function withUnsubscribe(customer,from,html,plain){
  const base=process.env.UNSUBSCRIBE_BASE_URL?.trim();
  const mail=unsubscribeMailto(customer.id,from);
  const lang=html.match(/<div lang="([a-zA-Z-]+)"/i)?.[1];
  const label=({en:'Unsubscribe',de:'Abmelden',nl:'Afmelden',nb:'Meld deg av',pl:'Wypisz się','zh-Hant':'取消訂閱',th:'ยกเลิกการรับอีเมล',ko:'수신 거부',ja:'配信停止',cs:'Odhlásit odběr',vi:'Hủy đăng ký',fr:'Se désabonner',da:'Afmeld','pt-BR':'Cancelar inscrição',tr:'Abonelikten çık',sv:'Avregistrera',es:'Cancelar suscripción',ro:'Dezabonare'})[lang]||'Unsubscribe / 退订';
  const headers={};
  let url=mail;
  if(base){
    const origin=new URL(base);
    if(origin.protocol!=='https:' || origin.origin!==base.replace(/\/$/,'') || !unsubToken(customer.id))
      throw Error('Expected HTTPS origin and UNSUBSCRIBE_SECRET');
    url=origin.origin+'/unsubscribe/'+customer.id+'/'+unsubToken(customer.id);
    headers['List-Unsubscribe-Post']='List-Unsubscribe=One-Click';
  }
  if(!url)throw Error('Missing unsubscribe configuration');
  headers['List-Unsubscribe']=[...new Set([url,mail].filter(Boolean))].map(x=>'<'+x+'>').join(', ');
  return {html:html+'<p><a href="'+url+'">'+label+'</a></p>',text:plain+'\n\n'+label+': '+url,headers};
}
