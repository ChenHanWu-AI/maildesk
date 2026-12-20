"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items: Array<{ href: string; label: string; disabled?: boolean }> = [
  { href: "/", label: "会话" },
  { href: "/inbox", label: "收信箱" },
  { href: "/campaigns", label: "群发" },
  { href: "/customers", label: "通讯录" },
  { href: "/suppressions", label: "退订名单" },
  { href: "/kb", label: "知识库" },
  { href: "/setup", label: "配置向导" },
  { href: "/settings", label: "设置" },
];

export default function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="sidebar">
      <div className="brand">
        Mail<span>Desk</span>
      </div>
      <div className="brand-sub">外贸邮件工作台 · Community</div>
      <nav className="nav">
        {items.map((it) => {
          const active =
            it.href === "/"
              ? pathname === "/"
              : pathname === it.href || pathname.startsWith(`${it.href}/`);
          const cls = [active ? "active" : "", it.disabled ? "disabled" : ""]
            .filter(Boolean)
            .join(" ");
          return (
            <Link key={it.href} href={it.href} className={cls}>
              <span className="dot" />
              {it.label}
              {it.disabled ? <span style={{ marginLeft: "auto", fontSize: 10 }}>待做</span> : null}
            </Link>
          );
        })}
      </nav>
      <div className="sidebar-foot">
        数据层：PostgreSQL + Prisma
        <br />
        状态：会话标签，不是看板
      </div>
    </aside>
  );
}
