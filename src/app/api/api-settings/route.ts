import { NextResponse } from "next/server";
import { readApiSettingsFile, writeApiSettingsFile } from "@/lib/api-settings-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStoreHeaders = {
  "Cache-Control": "no-store, max-age=0",
};

export async function GET() {
  try {
    const result = await readApiSettingsFile();

    return NextResponse.json(
      {
        settings: result.settings,
        ...(result.diagnostic ? { diagnostic: result.diagnostic } : {}),
      },
      { headers: noStoreHeaders }
    );
  } catch {
    return NextResponse.json(
      { error: "Failed to read API settings." },
      { status: 500, headers: noStoreHeaders }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const settings = await writeApiSettingsFile(body.settings ?? body);

    return NextResponse.json({ settings }, { headers: noStoreHeaders });
  } catch {
    return NextResponse.json(
      { error: "Failed to save API settings." },
      { status: 400, headers: noStoreHeaders }
    );
  }
}
