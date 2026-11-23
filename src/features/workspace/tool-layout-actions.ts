"use server";

import { z } from "zod";

import { getAuthUser } from "@/lib/auth";
import { fail, internalError, type Result } from "@/lib/result";
import { createServerSupabase } from "@/lib/supabase/server";

import { normalizeLayout } from "./tool-layout";

const Id = z.string().max(40).regex(/^[a-z0-9:-]+$/);
const LayoutSchema = z.object({
  toolbar: z.array(Id).max(120),
  rail: z.array(Id).max(120),
  hidden: z.array(Id).max(120),
});

/**
 * Stores the signed-in user's toolbar and rail layout on their profile
 * (customizable tools, founder 2026-11-24). The user comes from the session;
 * the value is validated and normalized here (unknown ids dropped), and the
 * write goes through RLS (own row) and the column grant.
 */
export async function setToolLayout(input: unknown): Promise<Result<null>> {
  const user = await getAuthUser();
  if (!user) return fail("UNAUTHENTICATED");
  const parsed = LayoutSchema.safeParse(input);
  if (!parsed.success) return fail("INVALID_INPUT", "The tool layout could not be read.");
  const layout = normalizeLayout(parsed.data);
  try {
    const supabase = await createServerSupabase();
    const { data, error } = await supabase.from("profiles").update({ tool_layout: { ...layout } }).eq("id", user.id).select("id");
    if (error) return internalError("workspace.set_tool_layout_failed", new Error(`profiles update failed: ${error.code ?? "unknown"}`));
    if (!data || data.length !== 1) return fail("NOT_FOUND");
    return { ok: true, data: null };
  } catch (error) {
    return internalError("workspace.set_tool_layout_failed", error);
  }
}
