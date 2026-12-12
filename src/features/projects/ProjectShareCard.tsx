import { useEffect, useState } from "react";
import { Copy, Eye, Link2, RefreshCw, ShieldCheck, X } from "lucide-react";
import { Card, ErrorText, PrimaryButton, SecondaryButton } from "@/components/ui";
import { supabase } from "@/lib/supabase/client";
import { useCompany } from "@/features/company/useCompany";
import type { Project } from "@/types/domain";

type RpcClient = {
  rpc: (name: string, args: Record<string, string>) => Promise<{ data: unknown; error: { message: string } | null }>;
};

const rpc = (supabase as unknown as RpcClient).rpc.bind(supabase);
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function createPasscode(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => ALPHABET[byte & 31]).join("");
}

async function hashPasscode(passcode: string): Promise<string> {
  const bytes = new TextEncoder().encode(passcode);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function ProjectShareCard({ project }: { project: Project }) {
  const { company, profile } = useCompany();
  const isOwner = company.createdBy === profile.id;
  const [enabled, setEnabled] = useState(false);
  const [passcode, setPasscode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOwner) return;
    let cancelled = false;
    rpc("get_project_share_status", { p_project_id: project.id })
      .then(({ data, error: rpcError }) => {
        if (cancelled) return;
        if (rpcError) setError("تعذّر قراءة حالة المشاركة.");
        else setEnabled(data === true);
      })
      .catch(() => {
        if (!cancelled) setError("تعذّر قراءة حالة المشاركة.");
      });
    return () => {
      cancelled = true;
    };
  }, [isOwner, project.id]);

  if (!isOwner) return null;

  const createShareCode = async () => {
    setBusy(true);
    setError("");
    setPasscode("");
    try {
      const nextCode = createPasscode();
      const codeHash = await hashPasscode(nextCode);
      const { error: rpcError } = await rpc("create_project_share_code", {
        p_project_id: project.id,
        p_code_hash: codeHash,
      });
      if (rpcError) throw rpcError;
      setPasscode(nextCode);
      setEnabled(true);
    } catch {
      setError("تعذّر إنشاء الرمز. أعد المحاولة.");
    } finally {
      setBusy(false);
    }
  };

  const revokeShareCode = async () => {
    setBusy(true);
    setError("");
    try {
      const { error: rpcError } = await rpc("revoke_project_share_code", { p_project_id: project.id });
      if (rpcError) throw rpcError;
      setPasscode("");
      setEnabled(false);
    } catch {
      setError("تعذّر إيقاف رمز المعاينة.");
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin + "/share");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("تعذّر نسخ الرابط. انسخه من شريط العنوان.");
    }
  };

  return (
    <Card className="mb-4">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-primary-bg text-primary flex items-center justify-center shrink-0">
          <Eye size={19} />
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-sm font-bold text-ink">معاينة المشروع للجهات المعنية</h2>
          <p className="text-xs text-ink-soft mt-1">
            أنشئ رمزاً لمشاهدة ملخص المشروع والميزانية والتقدم. صفحة المعاينة لا تعرض أدوات التعديل.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mt-4">
        <PrimaryButton onClick={createShareCode} disabled={busy} className="w-auto px-4 py-2 text-sm">
          <span className="inline-flex items-center gap-2">
            {busy ? "جارٍ الحفظ..." : enabled ? "تغيير رمز المعاينة" : "إنشاء رمز معاينة"}
            <RefreshCw size={15} />
          </span>
        </PrimaryButton>
        {enabled && (
          <SecondaryButton onClick={revokeShareCode} disabled={busy} className="w-auto px-4 py-2 text-sm">
            <span className="inline-flex items-center gap-2">
              إيقاف الرمز
              <X size={15} />
            </span>
          </SecondaryButton>
        )}
        <SecondaryButton onClick={copyLink} className="w-auto px-4 py-2 text-sm">
          <span className="inline-flex items-center gap-2">
            {copied ? "تم نسخ الرابط" : "نسخ رابط المعاينة"}
            {copied ? <Copy size={15} /> : <Link2 size={15} />}
          </span>
        </SecondaryButton>
      </div>

      {passcode && (
        <div className="mt-4 rounded-xl border border-line bg-bg p-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-ink mb-2">
            <ShieldCheck size={15} className="text-primary" />
            انسخ الرمز وأرسله للمعنيين؛ لن يظهر مرة أخرى بعد مغادرة هذه الصفحة
          </div>
          <div dir="ltr" className="flex items-center justify-between gap-3 rounded-lg bg-white border border-line px-3 py-2">
            <code className="font-mono text-base font-bold tracking-[0.18em] text-ink break-all">{passcode}</code>
            <button
              type="button"
              onClick={() => navigator.clipboard.writeText(passcode)}
              aria-label="نسخ رمز المعاينة"
              className="shrink-0 border-none bg-transparent text-primary cursor-pointer p-1"
            >
              <Copy size={17} />
            </button>
          </div>
        </div>
      )}

      {enabled && !passcode && (
        <p className="mt-3 text-xs text-ink-soft">
          رمز المعاينة مفعّل. لتغييره أنشئ رمزاً جديداً؛ سيُلغى الرمز السابق تلقائياً.
        </p>
      )}

      <ErrorText>{error}</ErrorText>
    </Card>
  );
}
