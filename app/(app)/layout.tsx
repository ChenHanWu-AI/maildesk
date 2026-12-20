import Sidebar from "@/components/Sidebar";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="layout">
      <Sidebar />
      <main className="main">
        {process.env.MAIL_SEND_ENABLED !== "true" && <div role="status" style={{fontSize:12,color:"#176257",marginBottom:6}}>本机预览 · 已关闭真实发信。启用方法见 README.md。</div>}
        {children}
      </main>
    </div>
  );
}
