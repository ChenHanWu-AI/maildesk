"use client";
import {useState} from "react";
import {useRouter} from "next/navigation";
import type {ContactRow} from "./ContactsTable";
import {renderOffer} from "@/lib/personal-offer";

function initial(r:ContactRow){
 return {id:r.id,token:"",type:"",review:"",pass:false,approved:false,dirty:false,correction:"",pages:[] as string[],skipped:0,
 evidence:[] as {url:string;quote:string}[],history:[] as {url:string;quote:string}[],website:r.website||"https://"+r.email.split("@").pop()+"/",profile:r.profile,needs:r.needs,grade:r.grade,keywords:[] as string[],quote:"",intro:"",closing:"",version:"",msg:"",saved:false,draft:false,
 greeting:"Hi "+(r.nameRaw?.trim()||(r.company?r.company+" Purchasing Team":"Procurement Team"))+",",
 subject:"A question for your team"};
}
type Item=ReturnType<typeof initial>;
async function post(path:string,data:unknown){
 const res=await fetch("/api/"+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)});
 const a=await res.json();if(!res.ok)throw Error(a.error||"操作失败");return a;
}
export default function Personal({rows,compact}:{rows:ContactRow[],compact?:boolean}){
 const [items,set]=useState<Item[]>([]);
 const [i,select]=useState(0),[busy,lock]=useState(false);
 const router=useRouter();
 const a=items[i],r=rows[i];
 function patch(p:Partial<Item>,index=i){set(prev=>prev.map((v,k)=>k===index?{...v,...p}:v))}
 async function run(fn:()=>Promise<void>){
 lock(true);try{await fn()}catch(e){patch({msg:String(e)})}finally{lock(false)}
 }
 async function analyze(k:number){
 patch({...initial(rows[k]),website:items[k].website,msg:"正在选页、核对引文、写信并独立审稿…"},k);
 try{
 const data=await post("customers/profile",{id:rows[k].id,website:items[k].website,action:"analyze"});
 patch({...data,msg:"请核对引用与客户身份",saved:false},k)
 }catch(e){patch({msg:String(e)},k)}
 }
 const html=a?renderOffer(a):"";
 const eligible=(t:Item,k:number)=>t.pass&&!t.dirty&&!t.draft&&t.grade!=="D"&&rows[k]?.id===t.id&&rows[k]?.stage===1;
 const ready=items.filter((t,k)=>eligible(t,k)&&t.approved);
 async function create(){
  if(!ready.length||!confirm("已核实库存和整批优惠？将创建 "+ready.length+" 份独立草稿，不会发信。"))return;
  const result=await post("customers/profile",{action:"drafts",confirmed:true,items:ready.map(({id,token})=>({id,token}))});
  ready.forEach((t,k)=>patch({draft:true,approved:false,msg:"已创建草稿 #"+result.ids[k]+"，未发送"},items.indexOf(t)));
 }
 const valid=a?.version&&[a.intro,a.closing,a.greeting,a.subject].every(s=>s.trim()&&!/[{}<>\r\n]/.test(s));
 function field(key:"website"|"profile"|"needs"|"subject"|"intro"|"closing"|"greeting",label:string,n=1){
 const props={value:a[key],disabled:busy||a.draft||(a.saved&&["profile","needs"].includes(key)),onChange:(e:{target:{value:string}})=>patch({...key==="website"?{...initial(r),msg:"请重新分析"}:{dirty:true,pass:false,approved:false,review:"内容已修改，请重新审稿"},[key]:e.target.value}),style:{display:"block",border:"1px solid #cad5e2",borderRadius:6,padding:8,width:"100%",fontSize:14,marginTop:4}};
 return <label style={{display:"block",marginBottom:10}}>{label}{n===1?<input {...props}/>:<textarea rows={n} {...props}/>}</label>
 }
 return <><button className="btn ghost" onClick={()=>{set(rows.map(initial));select(0);
 rows.forEach((v,k)=>{if(v.checkedAt)post("customers/profile",{action:"history",id:v.id}).then(h=>patch({history:h.evidence||[]},k)).catch(()=>{})})}}>{compact?"画像与定制":"批量定制"}</button>
 {a&&r&&<div style={{position:"fixed",inset:0,zIndex:300,background:"#10214577",display:"grid",placeItems:"center",whiteSpace:"normal",color:"#18304a",fontSize:14,fontWeight:400,textAlign:"left"}}>
 <section role="dialog" aria-label="客户画像与定制邮件" style={{background:"white",borderRadius:14,width:"min(1220px,96vw)",height:"94vh",padding:20,display:"flex",flexDirection:"column",gap:12}}>
 <header className="row" style={{gap:10,flexWrap:"wrap"}}>
 <strong>客户画像与定制邮件</strong>
 <select value={i} onChange={e=>select(+e.target.value)}>{rows.map((v,k)=><option key={v.id} value={k}>{k+1}. {v.company||v.email} {items[k]?.draft?"✓ 草稿":items[k]?.approved?"✓ 已选":items[k]?.pass?"已通过":items[k]?.version?"待人工":items[k]?.msg?"· 待检查":""}</option>)}</select>
 {rows.length>1&&<button className="btn ghost" disabled={busy} onClick={()=>run(async()=>{for(let k=0;k<items.length;k++)if(!items[k].version&&!items[k].draft)await analyze(k)})}>依次分析 {rows.length} 家</button>}
 <button className="btn ghost" style={{marginLeft:"auto"}} disabled={busy} onClick={()=>{if(items.some(t=>t.version&&!t.draft)&&!confirm("关闭会丢弃尚未创建草稿的邮件，继续吗？"))return;set([]);router.refresh()}}>关闭</button></header>
 {rows.length>1&&<div style={{display:"flex",gap:6,overflowX:"auto",paddingBottom:5,minHeight:48}}>{items.map((t,k)=><button key={t.id} disabled={false} style={{whiteSpace:"nowrap",padding:"6px 10px",borderRadius:7,background:k===i?"#e9f0ff":"white",border:"1px solid #c9d6ea",color:t.pass?"#116b52":"#485572"}} onClick={()=>select(k)}>{rows[k].company||rows[k].email} · {t.draft?"草稿":t.approved?"已勾选":t.pass?t.grade+" 通过":t.version?"待人工":t.msg?"处理中或未完成":"待分析"}</button>)}</div>}
 <div style={{display:"grid",gridTemplateColumns:"minmax(310px, 42%) 1fr",gap:18,minHeight:0,flex:1}}>
 <div style={{overflowY:"auto",paddingRight:10}}>
 <b>{r.email}</b> · {r.checkedAt?"上次核实 "+r.checkedAt.slice(0,10):"尚未核实"}
 {field("website","官网或采购页 · 默认按邮箱推测，请核对")}
 <button className="btn ghost" disabled={busy||a.draft} onClick={()=>run(()=>analyze(i))}>DeepSeek 分析并写信</button>
 <p role="status" style={{color:"#975418"}}>{a.msg}</p>
 {a.history.length>0&&<details><summary>已存官网证据</summary>{a.history.map((v,k)=><p key={k}><a href={v.url} target="_blank" rel="noreferrer">来源</a> · {v.quote}</p>)}</details>}
 {a.version&&<div style={{padding:12,background:"#eff5fc",borderRadius:8,overflowWrap:"anywhere"}}>
 <strong>{a.type} · 读取 {a.pages.length} 页 {a.skipped?"，另有 "+a.skipped+" 页未读取":""}</strong>
 <p style={{color:a.pass?"#09654b":"#97430d"}}>{a.pass?"审稿通过":"待人工"} · {a.review}</p>
 {a.correction&&<details><summary>自动纠错原因</summary>{a.correction}</details>}
 <details open><summary>核对官网原文</summary>{a.evidence.map((v,k)=><p key={k}><a href={v.url} target="_blank" rel="noreferrer">来源 {k+1}</a> · {v.quote}</p>)}</details>
 </div>}
 {a.version&&<details><summary>查看原有资料和人工备注</summary>{r.profile} {r.needs} {r.note}</details>}
 {field("profile","业务画像",3)}{field("needs","采购需求",3)}
 等级 <select disabled={busy||a.draft||a.saved} value={a.grade} onChange={e=>patch({grade:e.target.value,dirty:true,approved:false,pass:false,review:"等级已修改，请复审"})}><option value="">未评级</option>{["A","B","C","D"].map(g=><option key={g}>{g}</option>)}</select>
 {a.version&&<><p>新增标签 · 点击移除</p>{a.keywords.map((s,k)=><button className="btn ghost" key={k} disabled={busy||a.draft||a.saved} onClick={()=>patch({dirty:true,approved:false,pass:false,review:"标签已修改，请复审",keywords:a.keywords.filter((_,j)=>j!==k)})}>{s} ×</button>)}</>}
 <p><button className="btn ghost" disabled={!a.version||busy||a.saved||a.draft||a.dirty||!a.pass} onClick={()=>run(async()=>{if((r.needs||r.profile)&&!confirm("将更新原画像和采购需求，已核对人工信息？"))return;const result=await post("customers/profile",{...a,id:r.id,action:"save"});patch({token:result.token,history:a.evidence,saved:true,msg:"已更新画像，人工备注保留"})})}>{a.saved?"已保存":"保存客户画像"}</button></p>
 {a.version&&<>{field("subject","主题")}{field("greeting","称呼")}{field("intro","开场",3)}{field("closing","结尾",2)}</>}
 </div>
 <div style={{display:"flex",flexDirection:"column",gap:8,minHeight:0,background:"#f4f7fb",padding:12}}>
 <strong>{a.subject}</strong>
 {a.version?<iframe title="定制预览" sandbox="" srcDoc={html} style={{border:0,width:"100%",background:"white",flex:1}}/>:<p>分析后在此预览蓝橙版产品邮件。请先确认官网，优先使用采购业务页。</p>}
 <div style={{color:"#92500c"}}>请核实库存和整批优惠。发送时由原系统处理退订。</div>
 <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
 {a.version&&!a.draft&&<button className="btn ghost" disabled={!valid||busy} onClick={()=>run(async()=>{
 const result=await post("customers/profile",{...a,id:r.id,action:"review"});
 patch({...result,dirty:false,approved:false,msg:"已复审，请检查最终文案"})
 })}>重新审稿</button>}
 {eligible(a,i)?<label><input type="checkbox" checked={a.approved} disabled={busy} onChange={e=>patch({approved:e.target.checked})}/> 已核对本封</label>:<span>{a.draft?"已建草稿":r.stage!==1?"已联系或关闭 · 仅预览":"未通过或不匹配"}</span>}
 <button className="btn" disabled={busy||!ready.length} onClick={()=>run(create)}>创建 {ready.length} 份草稿 · 不发送</button>
 </div>
 </div></div></section></div>}</>
}
