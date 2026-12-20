import { NextResponse } from "next/server";
import { readSheet, suggestMapping, extractRows, validateRows } from "@/lib/import/parse";
import { existingEmails, suppressedEmails } from "@/lib/repo";

export const runtime = "nodejs";

const MAX_VALID = 5000;

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "没有收到文件" }, { status: 400 });
    }

    const buffer = await file.arrayBuffer();
    const { headers, rows } = readSheet(buffer);
    const mapping = suggestMapping(headers);
    const previewRows = extractRows(rows, mapping);

    if (!mapping.email && mapping.email !== 0) {
      return NextResponse.json(
        { error: "没找到「邮箱」列，请确认第一行是表头" },
        { status: 400 },
      );
    }

    const [existing, suppressed] = await Promise.all([existingEmails(), suppressedEmails()]);
    const result = validateRows(previewRows, { existing, suppressed });

    return NextResponse.json({
      fileName: file.name,
      headers,
      mapping,
      counts: {
        total: previewRows.length,
        success: result.valid.length,
        duplicate: result.duplicates.length,
        repeatedInFile: result.repeatedInFile.length,
        invalid: result.invalid.length,
        suppressed: result.suppressed.length,
      },
      preview: previewRows.slice(0, 20),
      valid: result.valid.slice(0, MAX_VALID),
      invalidRows: result.invalid.slice(0, 20),
      truncated: result.valid.length > MAX_VALID,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "解析失败" },
      { status: 500 },
    );
  }
}
