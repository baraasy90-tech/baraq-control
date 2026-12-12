import { useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { Eye, LockKeyhole, MapPin, ShieldCheck } from "lucide-react";
import { Card } from "@/components/ui";

const publicSupabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

type SharedProjectView = {
  project: {
    name: string;
    managerName: string;
    location: string;
    area: string;
    unitsCount: string;
    projectType: string;
    status: string;
    themeColor: string;
    themeIcon: string;
  };
  budget: { planned: number; estimated: number; actual: number };
  progress: { completed: number; total: number };
  activities: Array<{
    id: string;
    parentId: string | null;
    name: string;
    durationDays: number;
    done: boolean;
    startDate: string | null;
    actualStartDate: string | null;
    actualEndDate: string | null;
    plannedAmount: number;
    estimatedAmount: number;
    actualAmount: number;
  }>;
  monthlyActuals: Array<{ month: string; amount: number }>;
  generatedAt: string;
};

async function hashPasscode(passcode: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(passcode));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function money(value: number): string {
  return new Intl.NumberFormat("ar-SA", { maximumFractionDigits: 0 }).format(value) + " ر.س";
}

function date(value: string | null): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("ar-SA", { year: "numeric", month: "short", day: "numeric" }).format(new Date(value));
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <div className="text-xs text-ink-soft font-semibold mb-2">{label}</div>
      <div className="text-lg sm:text-xl font-bold text-ink break-words">{value}</div>
    </Card>
  );
}

export function ProjectSharePage() {
  const [passcode, setPasscode] = useState("");
  const [view, setView] = useState<SharedProjectView | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const openProject = async (event: React.FormEvent) => {
    event.preventDefault();
    const normalized = passcode.trim().toUpperCase();
    if (normalized.length < 18) {
      setError("أدخل رمز المعاينة كاملاً.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const codeHash = await hashPasscode(normalized);
      const { data, error: rpcError } = await publicSupabase.rpc("get_public_project_view", {
        p_code_hash: codeHash,
      });
      if (rpcError) throw rpcError;
      if (!data) {
        setError("الرمز غير صحيح أو تم إيقاف المشاركة.");
        return;
      }
      setView(data as unknown as SharedProjectView);
    } catch {
      setError("تعذّر تحميل معاينة المشروع. تحقق من الرمز وحاول مرة أخرى.");
    } finally {
      setLoading(false);
    }
  };

  if (view) {
    const progressPercent = view.progress.total > 0 ? Math.round((view.progress.completed / view.progress.total) * 100) : 0;
    const remaining = view.budget.planned - view.budget.actual;
    const statusLabel = view.project.status === "completed" ? "مكتمل" : view.project.status === "active" ? "قائم" : "قيد التجهيز";

    return (
      <main className="min-h-screen bg-bg p-4 sm:p-7" dir="rtl">
        <div className="max-w-6xl mx-auto">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="inline-flex items-center gap-2 rounded-full bg-white border border-line px-3 py-1.5 text-xs font-semibold text-ink-soft">
              <Eye size={15} />
              معاينة للعرض فقط
            </div>
            <button
              type="button"
              onClick={() => { setView(null); setPasscode(""); }}
              className="text-xs font-semibold text-primary border-none bg-transparent cursor-pointer"
            >
              إدخال رمز آخر
            </button>
          </div>

          <section className="rounded-2xl p-5 sm:p-7 mb-5 text-white" style={{ background: view.project.themeColor || "#263546" }}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="text-sm opacity-80 mb-2">{view.project.projectType} · {statusLabel}</div>
                <h1 className="text-2xl sm:text-3xl font-bold">{view.project.themeIcon} {view.project.name}</h1>
                <div className="flex flex-wrap gap-x-4 gap-y-2 mt-4 text-sm opacity-90">
                  {view.project.location && <span className="inline-flex items-center gap-1"><MapPin size={15} />{view.project.location}</span>}
                  {view.project.area && <span>المساحة: {view.project.area} م²</span>}
                  {view.project.unitsCount && <span>الوحدات: {view.project.unitsCount}</span>}
                  {view.project.managerName && <span>مدير المشروع: {view.project.managerName}</span>}
                </div>
              </div>
              <div className="rounded-xl bg-white/15 px-4 py-3 text-sm">
                <ShieldCheck size={18} className="mb-2" />
                لا تتيح هذه الصفحة إدخال البيانات أو تعديلها
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
            <Metric label="الميزانية المخططة" value={money(view.budget.planned)} />
            <Metric label="الإنفاق المعتمد" value={money(view.budget.actual)} />
            <Metric label="المتبقي من الميزانية" value={money(remaining)} />
            <Metric label="إنجاز الأنشطة" value={progressPercent + "%"} />
          </div>

          {view.budget.estimated > 0 && (
            <Card className="mb-5">
              <div className="text-xs text-ink-soft font-semibold mb-2">التقديرات غير المعتمدة ضمن الميزانية</div>
              <div className="text-lg font-bold text-ink">{money(view.budget.estimated)}</div>
            </Card>
          )}

          <Card className="mb-5">
            <div className="flex items-center justify-between gap-3 mb-3">
              <div>
                <h2 className="text-sm font-bold text-ink">التقدم في الأنشطة</h2>
                <p className="text-xs text-ink-soft mt-1">{view.progress.completed} من {view.progress.total} نشاطاً مكتمل</p>
              </div>
              <span className="text-sm font-bold text-primary">{progressPercent}%</span>
            </div>
            <div className="h-2 rounded-full bg-bg overflow-hidden mb-4">
              <div className="h-full rounded-full bg-primary" style={{ width: progressPercent + "%" }} />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[650px] text-sm">
                <thead>
                  <tr className="text-right text-xs text-ink-soft border-b border-line">
                    <th className="py-2 px-2">النشاط</th>
                    <th className="py-2 px-2">البداية المخططة</th>
                    <th className="py-2 px-2">المدة</th>
                    <th className="py-2 px-2">الميزانية</th>
                    <th className="py-2 px-2">المنصرف</th>
                    <th className="py-2 px-2">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {view.activities.map((activity) => (
                    <tr key={activity.id} className="border-b border-line/60">
                      <td className="py-2.5 px-2 font-medium text-ink">{activity.name}</td>
                      <td className="py-2.5 px-2 text-ink-soft">{date(activity.startDate)}</td>
                      <td className="py-2.5 px-2 text-ink-soft">{activity.durationDays || "—"} يوم</td>
                      <td className="py-2.5 px-2 text-ink-soft">{activity.plannedAmount ? money(activity.plannedAmount) : "—"}</td>
                      <td className="py-2.5 px-2 text-ink-soft">{activity.actualAmount ? money(activity.actualAmount) : "—"}</td>
                      <td className="py-2.5 px-2">
                        <span className={activity.done ? "text-success font-semibold" : "text-ink-soft"}>
                          {activity.done ? "مكتمل" : "جارٍ / لم يبدأ"}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {view.activities.length === 0 && (
                    <tr><td colSpan={6} className="py-6 text-center text-ink-soft">لا توجد أنشطة مسجلة.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          {view.monthlyActuals.length > 0 && (
            <Card>
              <h2 className="text-sm font-bold text-ink mb-3">الإنفاق المعتمد حسب الشهر</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {view.monthlyActuals.map((item) => (
                  <div key={item.month} className="flex justify-between gap-2 rounded-lg bg-bg px-3 py-2 text-sm">
                    <span className="text-ink-soft">{item.month}</span>
                    <span className="font-semibold text-ink">{money(item.amount)}</span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <p className="text-center text-[11px] text-ink-soft mt-5">
            آخر تحديث للبيانات: {date(view.generatedAt)}
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-bg flex items-center justify-center p-4" dir="rtl">
      <Card className="w-full max-w-md p-6 sm:p-8">
        <div className="w-12 h-12 rounded-xl bg-primary-bg text-primary flex items-center justify-center mb-4">
          <LockKeyhole size={22} />
        </div>
        <div className="text-xs font-semibold text-primary mb-1">رابط مشاركة آمن</div>
        <h1 className="text-xl font-bold text-ink mb-2">معاينة معلومات المشروع</h1>
        <p className="text-sm text-ink-soft mb-5">
          أدخل رمز المعاينة الذي استلمته لعرض ملخص المشروع والميزانية والتقدم.
        </p>
        <form onSubmit={openProject} className="flex flex-col gap-3">
          <input
            value={passcode}
            onChange={(event) => setPasscode(event.target.value.toUpperCase())}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={18}
            placeholder="أدخل رمز المعاينة"
            aria-label="رمز المعاينة"
            dir="ltr"
            className="w-full box-border rounded-lg border border-line bg-white px-3 py-3 text-center font-mono text-lg tracking-[0.14em] text-ink outline-none focus:border-primary"
          />
          {error && <p className="text-sm text-critical" role="alert">{error}</p>}
          <button
            type="submit"
            disabled={loading || passcode.trim().length < 18}
            className="w-full rounded-lg border-none bg-primary px-4 py-3 text-sm font-bold text-white cursor-pointer disabled:opacity-50"
          >
            {loading ? "جارٍ تحميل المعاينة..." : "عرض المشروع"}
          </button>
        </form>
      </Card>
    </main>
  );
}
