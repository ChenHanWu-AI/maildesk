"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** 每 30 秒静默刷新一次（服务端组件重新取数，输入框内容不会丢） */
export default function AutoRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter();

  useEffect(() => {
    const timer = setInterval(() => {
      // 页面在后台时不刷新，省流量
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);

  return null;
}
