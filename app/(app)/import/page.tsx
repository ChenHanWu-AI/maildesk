import { redirect } from "next/navigation";

/** 旧地址兼容：/import → /customers/import */
export default function LegacyImportPage() {
  redirect("/customers/import");
}
