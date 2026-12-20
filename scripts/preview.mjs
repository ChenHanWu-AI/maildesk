import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const catalog = JSON.parse(readFileSync(new URL('../lib/manual-offers.json', import.meta.url),'utf8'));
const order = ['quote','sample','followup','meeting','en','de','nl','nb'];
const templates = order.map(id => catalog[id]);
const output = resolve('dist/maildesk-preview.html');
mkdirSync('dist',{recursive:true});
writeFileSync(output, `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src 'self' about:; base-uri 'none'; form-action 'none'">
<title>MailDesk · Template studio</title>
<style>
*{box-sizing:border-box}body{background:#edf2f5;color:#102941;margin:0;font:15px/1.6 system-ui,sans-serif}
header{background:#102941;color:#fff;padding:22px 6%;display:flex;justify-content:space-between;align-items:center}
header b{font-size:23px;letter-spacing:-1px}header span{color:#a3e8dd;font-size:13px}
main{max-width:1120px;margin:40px auto;padding:0 20px;display:grid;grid-template-columns:310px 1fr;gap:24px}
section,aside{padding:26px;border:1px solid #dce4eb;border-radius:18px;background:white}aside{align-self:start}
h1{font-size:23px;margin:0 0 20px}label{display:block;font-weight:600;margin:16px 0 6px}
select,input,button{font:inherit;border:1px solid #ccd9e0;color:inherit;background:white;padding:10px;width:100%;border-radius:9px}
button{cursor:pointer;background:#08766c;border:0;color:white;margin-top:16px}button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #10b3a5}
small{display:block;color:#596f7f;margin-top:18px}iframe{display:block;margin:15px auto 0;width:100%;height:660px;border:0;max-width:100%}
#subject{font-size:19px;font-weight:600;overflow-wrap:anywhere}section small{margin:0 0 6px;letter-spacing:2px}
@media(max-width:790px){main{grid-template-columns:minmax(0,1fr);margin:18px auto;padding:0 12px}section,aside{padding:16px}}
</style>
<header><b>MailDesk</b><span>LOCAL PREVIEW &nbsp; / &nbsp; 离线预览</span></header>
<main><aside><h1>试写一封邮件</h1>
<label for="template">模板 / Template</label><select id="template"></select>
<label for="contact">称呼 / Name</label><input id="contact" value="Alex" maxlength="60">
<label for="company">公司 / Company</label><input id="company" value="Northwind Studio" maxlength="90">
<label for="signature">签名 / Signature</label><input id="signature" value="Robin Lee" maxlength="80">
<button type="button" id="size">切换手机宽度 / Mobile</button>
<small>只在当前页面预览，不发送、不保存。<br>Local only · No sending or storage.</small>
</aside><section><small>SUBJECT</small><div id="subject"></div><iframe sandbox="" title="Email preview"></iframe></section></main>
<script>
const templates=${JSON.stringify(templates).replaceAll('<','\\u003c')};
const byId=id=>document.getElementById(id);
const select=byId('template'),frame=document.querySelector('iframe');
templates.forEach((item,i)=>select.add(new Option(item.name,i)));
function render(){
 const vars={name:byId('contact').value,company:byId('company').value,signature:byId('signature').value};
 const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
 const current=templates[select.selectedIndex];
 const token=/{{(name|company|signature)}}/g;
 byId('subject').textContent=current.subject.replace(token,(_,key)=>vars[key]);
 frame.srcdoc='<meta charset="utf-8"><style>body{margin:0;overflow-wrap:anywhere}</style>'+current.html.replace(token,(_,key)=>escape(vars[key]));
}
document.addEventListener('input',render);
byId('size').onclick=()=>{const narrow=frame.style.width!=='350px';frame.style.width=narrow?'350px':'100%';byId('size').textContent=narrow?'恢复桌面宽度 / Desktop':'切换手机宽度 / Mobile'};
render();
</script></html>`);
console.log(pathToFileURL(output).href);
