import { prisma } from "../db.ts";
import { STAGE } from "../stage.ts";
import type { InboundInput } from "../inbound.ts";

export async function recordBounce(input: InboundInput) {
  const b = input.bounce!;
  const email = b.email.trim().toLowerCase();
  const hard = b.permanent === true;
  const note = [(hard ? "硬退" : "待核查"), b.status, b.reason].filter(Boolean).join(" · ").slice(0,300);
  return prisma.$transaction(async tx => {
    const key = "dsn:" + input.messageId + ":" + email;
    const customer = await tx.customer.findUnique({where:{email}});
    const result = {kind:"bounce" as const,customerId:customer?.id,note};
    if (!customer) return result;
    const at = new Date(Math.min(Date.now(), input.date.getTime()+120000));
    const outbound = await tx.message.findMany({
      where:{customerId:customer.id,direction:"out",status:"sent",toAddr:email,createdAt:{lte:at}},
      select:{campaignId:true,threadId:true,messageId:true,createdAt:true},orderBy:{createdAt:"desc"},take:2
    });
    const exact = b.originalId ? await tx.message.findFirst({where:{messageId:b.originalId,
      customerId:customer.id,direction:"out",status:"sent",toAddr:email}}) : null;
    const sent = exact ?? (outbound.length === 1 ? outbound[0] : null);
    if (!outbound.length && !exact) return result;
    const inserted = await tx.setting.createMany({data:[{key,value:{email,note,at:input.date.toISOString(),campaignId:sent?.campaignId??null}}],skipDuplicates:true});
    if (!inserted.count) return result;
    if (sent?.campaignId) {
      const id = sent.campaignId;
      const updated = await tx.campaignRecipient.updateMany({
        where:{campaignId:id,customerId:customer.id,status:"sent"},
        data:{status:"bounced",error:note}
      });
      if (updated.count) {
        await tx.campaign.update({where:{id},data:{bounced:{increment:0}}});
        const total = await tx.campaignRecipient.count({where:{campaignId:id,status:"bounced"}});
        await tx.campaign.update({where:{id},data:{bounced:total}});
      }
    }
    if (sent && await tx.message.findFirst({where:{customerId:customer.id,createdAt:{gt:sent.createdAt},OR:[{direction:"in"},{direction:"out",status:"sent"}]}})) return result;
    if (hard) await tx.suppression.upsert({where:{email},update:{},
      create:{email,reason:"hard_bounce",source:"dsn",sourceMessageId:input.messageId}});
    if (customer.deletedAt || customer.stage >= 5) return result;
    const stage = hard ? STAGE.CLOSED : STAGE.HUMAN;
    const activity = customer.lastActivityAt && customer.lastActivityAt > input.date ? customer.lastActivityAt : input.date;
    await tx.thread.updateMany({where:{customerId:customer.id,closedAt:null,...(sent?.threadId?{id:sent.threadId}:{})},
      data:{stage,aiNote:"退信未送达 · "+note,waitingOn:hard?"none":"us",handler:"human",
        ...(hard?{closedAt:new Date()}:{})}});
    await tx.customer.update({where:{id:customer.id},data:{stage,lastActivityAt:activity,...(hard?{closeReason:"hard_bounce"}:{})}});
    if (customer.stage !== stage) await tx.stageHistory.create({data:{customerId:customer.id,fromStage:customer.stage,toStage:stage,actor:"system",reason:"bounce:"+note}});
    return result;
  });
}
