import Link from "next/link";
import { listContacts, countries } from "@/lib/repo";
import ContactsTable from "@/components/ContactsTable";
import { STAGE_LABEL } from "@/lib/stage";

export const dynamic = "force-dynamic";

const STAGES = [1, 2, 4, 6] as const;

export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    stage?: string;
    country?: string;
    page?: string;
    trash?: string;
  }>;
}) {
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const stage = sp.stage ? Number(sp.stage) : undefined;
  const country = sp.country || undefined;
  const page = sp.page ? Number(sp.page) : 1;
  const trash = sp.trash === "1";

  const [data, countriesList] = await Promise.all([
    listContacts({ q, stage, country, page, trash }),
    countries(),
  ]);

  const base = (patch: Record<string, string | undefined>) => {
    const usp = new URLSearchParams();
    const merged = {
      q: q || undefined,
      stage: stage ? String(stage) : undefined,
      country,
      trash: trash ? "1" : undefined,
      page: undefined,
      ...patch,
    } as Record<string, string | undefined>;
    for (const [k, v] of Object.entries(merged)) if (v) usp.set(k, v);
    const s = usp.toString();
    return s ? `/customers?${s}` : "/customers";
  };

  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h1>{trash ? "回收站" : "通讯录"}</h1>
          <p className="sub" style={{ marginBottom: 14 }}>
            {trash ? "删除的客户在这里，可恢复。" : `共 ${data.total} 个客户。删掉的会进回收站，不会真删。`}
          </p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <Link className="btn ghost" href={trash ? "/customers" : "/customers?trash=1"}>
            {trash ? "返回通讯录" : "回收站"}
          </Link>
          {!trash ? (
            <Link className="btn" href="/customers/import">
              导入 Excel
            </Link>
          ) : null}
        </div>
      </div>

      <form className="row" action="/customers" method="get" style={{ marginBottom: 14 }}>
        {trash ? <input type="hidden" name="trash" value="1" /> : null}
        <input
          name="q"
          defaultValue={q}
          placeholder="多词搜索，如 采购 + 分销"
          className="conv-input"
          style={{ maxWidth: 300 }}
        />
        <select name="stage" defaultValue={stage ? String(stage) : ""} className="select">
          <option value="">全部状态</option>
          {STAGES.map((s) => (
            <option key={s} value={s}>
              {STAGE_LABEL[s]}
            </option>
          ))}
        </select>
        <select name="country" defaultValue={country ?? ""} className="select">
          <option value="">全部国家</option>
          {countriesList.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <button className="btn ghost" type="submit">
          筛选
        </button>
        {q || stage || country ? (
          <Link className="link" href={trash ? "/customers?trash=1" : "/customers"} style={{ fontSize: 12 }}>
            清除
          </Link>
        ) : null}
      </form>

      <ContactsTable rows={data.rows} trash={trash} />

      {data.totalPages > 1 ? (
        <div className="row" style={{ justifyContent: "center", marginTop: 16, gap: 10 }}>
          {data.page > 1 ? (
            <Link className="btn ghost" href={base({ page: String(data.page - 1) })}>
              上一页
            </Link>
          ) : null}
          <span className="muted" style={{ fontSize: 12 }}>
            {data.page} / {data.totalPages}
          </span>
          {data.page < data.totalPages ? (
            <Link className="btn ghost" href={base({ page: String(data.page + 1) })}>
              下一页
            </Link>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
