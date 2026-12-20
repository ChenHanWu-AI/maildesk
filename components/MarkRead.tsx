"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** 打开会话就算已读；只在真正挂载后调用，避免 Link 预取把红点误清 */
export default function MarkRead({ customerId }: { customerId: number }) {
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    fetch("/api/messages/read", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ customerId }),
    })
      .then((r) => r.json())
      .then((j) => {
        if (!cancelled && j.cleared > 0) router.refresh();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [customerId, router]);

  return null;
}
