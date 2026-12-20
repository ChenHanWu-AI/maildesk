import { getKb } from "@/lib/kb";
import KbEditor from "@/components/KbEditor";

export const dynamic = "force-dynamic";

export default async function KbPage() {
  const doc = await getKb();
  return (
    <>
      <h1>知识库</h1>
      <p className="sub">
        一段文本就是 AI 的全部依据。写进去的它会答，没写的它会转人工。
      </p>
      <KbEditor initial={doc} />
    </>
  );
}
