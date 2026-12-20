import {prisma} from "@/lib/db";
import {isLocalRequest} from "@/lib/local-guard";
import {randomUUID} from "node:crypto";
import {z} from "zod";
import {research,BuyerError,copy,audit} from "@/lib/ai/buyer";
import {renderOffer} from "@/lib/personal-offer";
import {sanitizeEmailHtml} from "@/lib/markdown";

type Snapshot=Awaited<ReturnType<typeof research>>&{id:number;version:string;email:string;time:number};
// Session previews expire without changing the customer or creating a campaign.
const previews=new Map<string,Snapshot>();
function issue(a:Snapshot){
 const token=randomUUID();
 previews.set(token,a);
 return {...a,token};
}
function get(token:string,id:number){
 const a=previews.get(token);
 if(!a||a.id!==id)throw new BuyerError("预览已过期，请重新分析");
 return a;
}
const key=(id:number)=>"customer-evidence:"+id;
const ref=z.object({id:z.number().int().positive(),token:z.string().uuid()});

async function drafts(b:unknown){
 const {items}=z.object({items:z.array(ref).min(1).max(50),confirmed:z.literal(true)}).parse(b);
 const list=items.map(v=>get(v.token,v.id));
 if(new Set(list.map(v=>v.id)).size!==list.length)throw new BuyerError("名单重复");
 return prisma.$transaction(async tx=>{
  const ids:number[]=[];
  for(const a of list){
   const row=await tx.customer.findFirst({where:{id:a.id,deletedAt:null,stage:1,lastSentAt:null,email:a.email,updatedAt:new Date(a.version)}});
   if(!row||!a.pass||a.grade==="D"||await tx.suppression.findFirst({where:{email:a.email}})||
     await tx.message.findFirst({where:{customerId:a.id,direction:"out",status:"sent"}})||
     await tx.campaignRecipient.findFirst({where:{customerId:a.id,campaign:{status:{in:["draft","scheduled","sending","paused"]}}}}))
    throw new BuyerError("整批未创建，请检查资料变化、重复草稿、联系状态或审稿结果");
   const campaign=await tx.campaign.create({data:{name:("定制 | "+(row.company||row.email)).slice(0,120),subject:a.subject,
    bodyHtml:sanitizeEmailHtml(renderOffer(a)),status:"draft",total:1,recipients:{create:{customerId:a.id,stageAtEnqueue:1}}}});
   ids.push(campaign.id);
  }
  return {ids};
 },{isolationLevel:"Serializable",timeout:20000});
}
export async function POST(req:Request){
 const fail=(error:string)=>Response.json({error},{status:400});
 if(!isLocalRequest(req))return fail("仅限本机");
 try{
 for(const [k,v] of previews)if(Date.now()-v.time>4*3600000)previews.delete(k);
 const b=await req.json();
 if(b.action==="drafts")return Response.json(await drafts(b));
 const id=ref.shape.id.parse(b.id);
 const row=await prisma.customer.findFirst({where:{id,deletedAt:null}});
 if(!row)return fail("客户不存在");
 if(b.action==="history")return Response.json((await prisma.setting.findUnique({where:{key:key(id)}}))?.value??{});
 if(b.action==="analyze"){
  const website=z.string().url().max(800).parse(b.website);
  const u=new URL(website);
  if(u.protocol!=="https:"||u.username||u.password||u.port||u.search||u.hash||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname))return fail("请填写无参数的企业官网 HTTPS 地址");
  const data=await research(website,row.company||"",{
   subject:"A question for your team",
   greeting:"Hi "+(row.name?.trim()||(row.company?row.company+" Purchasing Team":"Procurement Team"))+","});
  return Response.json(issue({...data,id,email:row.email,version:row.updatedAt.toISOString(),time:Date.now()}));
 }
 const a=get(b.token,id);
 if(row.updatedAt.toISOString()!==a.version)return fail("客户资料已有更新，请刷新后重试");
 if(b.action==="review"){
  const {type,evidence}=a;
  const {profile,needs,grade,keywords}=z.object({profile:z.string().min(1).max(900),needs:z.string().min(1).max(900),grade:z.enum(["A","B","C","D"]),keywords:z.array(z.string().max(30)).max(8)}).parse(b);
  const checked=await audit({type,profile,needs,grade,keywords,evidence},copy.parse(b),row.company||"");
  return Response.json(issue({...a,profile,needs,grade,keywords,correction:"",...checked}));
 }
 if(b.action==="save"){
  if(!a.pass)return fail("请先完成审稿");
  const {website,profile,needs,grade,keywords,evidence,pages,type,review,pass}=a;
  const value={evidence,pages,type,review,pass,at:new Date(a.time).toISOString()};
  const updated=await prisma.$transaction(async tx=>{
   const saved=await tx.customer.update({where:{id,updatedAt:row.updatedAt,deletedAt:null},data:{
    website,profile,needs,grade,tags:[...new Set([...row.tags,...keywords])],checkedAt:new Date(a.time)}});
   await tx.setting.upsert({where:{key:key(id)},create:{key:key(id),value},update:{value}});
   return saved;
  });
  return Response.json({token:issue({...a,version:updated.updatedAt.toISOString()}).token});
 }
 return fail("操作无效");
 }catch(e){return fail(e instanceof BuyerError?e.message:"未完成，请检查官网地址、模型返回或客户状态后重试")}
}
