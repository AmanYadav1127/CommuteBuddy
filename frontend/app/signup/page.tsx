"use client";

import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Bus,
  Car,
  CheckCircle2,
  KeyRound,
  Loader2,
  MailCheck,
  PlusCircle,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AreaAutocomplete } from "@/components/area-autocomplete";
import { useAuth } from "@/components/auth-provider";
import { CollegeAutocomplete } from "@/components/college-autocomplete";
import { CollegePinPicker } from "@/components/college-pin-picker";
import { DlVerificationModal } from "@/components/dl-verification-modal";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  evaluatePassword,
  PasswordInput,
  PasswordStrength,
} from "@/components/ui/password-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import type {
  Area,
  CollegeItem,
  DlVerifyResponse,
  OtpResponse,
  ParsedEmailInfo,
} from "@/lib/types";

const BRANCHES = ["CS", "IS", "EC", "AI", "EE", "ME", "CV", "DS"];

export default function SignupPage() {
  const { signup, user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [areas, setAreas] = useState<Area[]>([]);
  const [colleges, setColleges] = useState<CollegeItem[]>([]);
  const [addCollegeMode, setAddCollegeMode] = useState(false);

  const [loading, setLoading] = useState(false);
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedEmailInfo | null>(null);
  const [hasVehicle, setHasVehicle] = useState<boolean>(false);
  const [dlModalOpen, setDlModalOpen] = useState<boolean>(false);
  const [dlResult, setDlResult] = useState<DlVerifyResponse | null>(null);

  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    otp_code: "",
    college_id: "",
    branch: "CS",
    semester: "1",
    home_area: "",
    usual_departure: "08:15",
    preferred_gender: "any",
    phone: "",
    emergency_contact: "",
  });

  const [newCollege, setNewCollege] = useState({
    name: "",
    short_name: "",
    city: "Bengaluru",
    area: "",
    lat: 12.9716,
    lng: 77.5946,
    email_domain: "",
  });

  useEffect(() => {
    if (!authLoading && user) router.replace("/dashboard");
  }, [authLoading, user, router]);

  useEffect(() => {
    api
      .get<Area[]>("/api/areas")
      .then((list) => setAreas(list.filter((a) => !a.name.startsWith("Sir MVIT"))))
      .catch(() => toast.error("Could not load areas. Is the backend running?"));
    api
      .get<CollegeItem[]>("/api/colleges")
      .then((cols) => {
        setColleges(cols);
        if (cols.length > 0) {
          setForm((f) => ({ ...f, college_id: f.college_id || String(cols[0].id) }));
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const trimmed = form.email.trim();
    if (!trimmed.includes("@")) {
      setParsed(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const info = await api.get<ParsedEmailInfo>(
          `/api/auth/parse-email?email=${encodeURIComponent(trimmed)}`
        );
        setParsed(info);
        if (info.is_college_email && info.college_id) {
          setAddCollegeMode(false);
          setForm((prev) => ({
            ...prev,
            college_id: String(info.college_id),
            branch: info.branch && BRANCHES.includes(info.branch) ? info.branch : prev.branch,
            semester: info.estimated_semester ? String(info.estimated_semester) : prev.semester,
          }));
        }
      } catch {
        // ignore intermediate typing
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [form.email]);

  function update(field: string, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function sendOtp() {
    if (!form.email.includes("@")) {
      toast.error("Enter a valid email address first");
      return;
    }
    setOtpLoading(true);
    setFormError(null);
    try {
      const res = await api.post<OtpResponse>("/api/auth/request-otp", {
        email: form.email,
      });
      setOtpSent(true);
      setParsed(res.parsed);
      toast.success("OTP generated — check your backend terminal console.");
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Failed to send OTP";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setOtpLoading(false);
    }
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    const pwCheck = evaluatePassword(form.password, form.email);
    if (!pwCheck.valid) {
      const msg =
        "Password must be at least 10 characters, not equal to your email, and not a common password.";
      setFormError(msg);
      toast.error(msg);
      return;
    }
    if (!form.home_area) {
      setFormError("Please choose your home area");
      toast.error("Please choose your home area");
      return;
    }
    if (!otpSent || !form.otp_code.trim()) {
      setFormError("Please request and enter the 6-digit email OTP first");
      toast.error("Please request and enter the 6-digit email OTP first");
      return;
    }
    if (addCollegeMode && !newCollege.name.trim()) {
      setFormError("Enter your college name or pick an existing college");
      toast.error("Enter your college name or pick an existing college");
      return;
    }
    setLoading(true);
    try {
      const created = await signup({
        name: form.name,
        email: form.email,
        password: form.password,
        otp_code: form.otp_code.trim(),
        college_id:
          parsed?.is_college_email || addCollegeMode
            ? undefined
            : Number(form.college_id),
        new_college: addCollegeMode ? newCollege : undefined,
        branch: form.branch,
        semester: Number(form.semester),
        home_area: form.home_area,
        usual_departure: form.usual_departure,
        preferred_gender: form.preferred_gender,
        phone: form.phone || undefined,
        emergency_contact: form.emergency_contact || undefined,
        has_vehicle: hasVehicle,
        dl_verification_token:
          hasVehicle && dlResult?.verified
            ? dlResult.verification_token ?? undefined
            : undefined,
        dl_pending_review_token:
          hasVehicle && dlResult?.status === "pending_review"
            ? dlResult.pending_review_token ?? undefined
            : undefined,
      });
      toast.success(
        created.verified
          ? `Verified ${created.college_short_name || created.college} account created!`
          : addCollegeMode
          ? "Account created! Your college is pending admin approval."
          : "Account created (marked Unverified)."
      );
      router.push("/dashboard");
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Signup failed";
      setFormError(msg);
      toast.error(msg);
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -top-40 left-1/2 h-[420px] w-[620px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--lime)_14%,transparent),transparent)] blur-3xl" />
      </div>

      <div className="absolute left-4 top-4">
        <Button variant="ghost" size="sm" asChild className="rounded-full">
          <Link href="/">
            <ArrowLeft className="size-4" aria-hidden="true" /> Home
          </Link>
        </Button>
      </div>
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>

      <GlassCard highlighted className="w-full max-w-2xl p-6 sm:p-8">
        <div className="mb-6 text-center">
          <span className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-[var(--lime)] text-[var(--lime-ink)]">
            <Bus className="size-6" aria-hidden="true" />
          </span>
          <p className="eyebrow">Multi-college onboarding</p>
          <h1 className="font-display mt-1 text-2xl uppercase tracking-tight">
            Create your account
          </h1>
          <p className="mt-1.5 text-xs text-muted-foreground">
            College email auto-detects your campus &amp; USN (e.g.{" "}
            <code>1MV24IS013@mvit.com</code>, <code>1RV23CS045@rvce.edu.in</code>).
            Personal emails work too with an Unverified badge.
          </p>
        </div>
        <div>
          {formError && (
            <div
              role="alert"
              className="mb-4 rounded-2xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
            >
              {formError}
            </div>
          )}
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="space-y-2 rounded-xl border bg-muted/30 p-3">
              <div className="grid gap-3 sm:grid-cols-3 sm:items-end">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="email">Email (College or Personal)</Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="1rv23cs045@rvce.edu.in or name@gmail.com"
                    value={form.email}
                    onChange={(e) => {
                      update("email", e.target.value);
                      setOtpSent(false);
                    }}
                    required
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={sendOtp}
                  disabled={otpLoading || !form.email.includes("@")}
                >
                  {otpLoading ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <MailCheck className="size-4" />
                  )}
                  {otpSent ? "Resend OTP" : "Send OTP"}
                </Button>
              </div>

              {parsed && (
                <div
                  className={`flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-xs ${
                    parsed.is_college_email
                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : "bg-amber-500/10 text-amber-800 dark:text-amber-300"
                  }`}
                >
                  {parsed.is_college_email ? (
                    <>
                      <BadgeCheck className="size-4 shrink-0" />
                      <span>
                        Detected college: <strong>{parsed.college}</strong>!
                        {parsed.usn && (
                          <>
                            {" "}
                            USN <strong>{parsed.usn}</strong> (Adm{" "}
                            {parsed.admission_year}, Branch {parsed.branch}, Est.
                            Sem {parsed.estimated_semester}).
                          </>
                        )}
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="size-4 shrink-0" />
                      <span>
                        Unknown/personal email domain — pick your college below or
                        add a new one (marked <strong>Unverified</strong>).
                      </span>
                    </>
                  )}
                </div>
              )}

              {otpSent && (
                <div className="space-y-1.5 pt-1">
                  <Label htmlFor="otp">
                    Enter 6-digit Email OTP (printed in backend console in dev)
                  </Label>
                  <div className="flex items-center gap-2">
                    <KeyRound className="size-4 text-muted-foreground" aria-hidden="true" />
                    <Input
                      id="otp"
                      placeholder="123456"
                      className="tabular-nums"
                      value={form.otp_code}
                      onChange={(e) => update("otp_code", e.target.value)}
                      required
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="name">Full name</Label>
                <Input
                  id="name"
                  placeholder="Aarav Sharma"
                  value={form.name}
                  onChange={(e) => update("name", e.target.value)}
                  required
                  minLength={2}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="password">Password (min 10 chars)</Label>
                <PasswordInput
                  id="password"
                  placeholder="••••••••••"
                  value={form.password}
                  onChange={(e) => update("password", e.target.value)}
                  required
                  minLength={10}
                />
                <PasswordStrength password={form.password} email={form.email} />
              </div>

              {parsed?.is_college_email ? (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Detected college</Label>
                  <Input value={parsed.college ?? ""} disabled />
                </div>
              ) : (
                <div className="space-y-2 sm:col-span-2 rounded-xl border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label>Select your college</Label>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary" className="text-[10px]">
                        Unverified
                      </Badge>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => setAddCollegeMode((m) => !m)}
                      >
                        <PlusCircle className="size-3.5" />
                        {addCollegeMode ? "Pick from list" : "Add my college"}
                      </Button>
                    </div>
                  </div>

                  {!addCollegeMode ? (
                    <CollegeAutocomplete
                      colleges={colleges}
                      value={form.college_id}
                      onChange={(v) => update("college_id", v)}
                    />
                  ) : (
                    <div className="space-y-3 pt-1">
                      <p className="text-xs text-muted-foreground">
                        Saved pending admin approval; you can start using the app
                        right away as <strong>Unverified, college pending</strong>.
                      </p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <Input
                          placeholder="College full name"
                          value={newCollege.name}
                          onChange={(e) =>
                            setNewCollege((c) => ({ ...c, name: e.target.value }))
                          }
                          required={addCollegeMode}
                        />
                        <Input
                          placeholder="Short name (e.g. NMIT)"
                          value={newCollege.short_name}
                          onChange={(e) =>
                            setNewCollege((c) => ({
                              ...c,
                              short_name: e.target.value,
                            }))
                          }
                        />
                        <Input
                          placeholder="City (Bengaluru)"
                          value={newCollege.city}
                          onChange={(e) =>
                            setNewCollege((c) => ({ ...c, city: e.target.value }))
                          }
                        />
                        <Input
                          placeholder="Official email domain (e.g. nmit.ac.in)"
                          value={newCollege.email_domain}
                          onChange={(e) =>
                            setNewCollege((c) => ({
                              ...c,
                              email_domain: e.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">
                          Click map to pin campus ({newCollege.lat},{" "}
                          {newCollege.lng})
                        </Label>
                        <CollegePinPicker
                          lat={newCollege.lat}
                          lng={newCollege.lng}
                          onChange={(lat, lng) =>
                            setNewCollege((c) => ({ ...c, lat, lng }))
                          }
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <Label>Branch</Label>
                <Select
                  value={form.branch}
                  onValueChange={(v) => update("branch", v)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BRANCHES.map((branch) => (
                      <SelectItem key={branch} value={branch}>
                        {branch}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>Semester</Label>
                <Select
                  value={form.semester}
                  onValueChange={(v) => update("semester", v)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 8 }, (_, i) => String(i + 1)).map(
                      (sem) => (
                        <SelectItem key={sem} value={sem}>
                          Semester {sem}
                        </SelectItem>
                      )
                    )}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="home-area">Home area / City / Bus stop / Pin code</Label>
                <AreaAutocomplete
                  id="home-area"
                  areas={areas}
                  value={form.home_area}
                  onChange={(v) => update("home_area", v)}
                  placeholder="Type city, bus stop, short name, or pin code..."
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="departure">Usual departure time</Label>
                <Input
                  id="departure"
                  type="time"
                  value={form.usual_departure}
                  onChange={(e) => update("usual_departure", e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label>Preferred co-rider gender</Label>
                <Select
                  value={form.preferred_gender}
                  onValueChange={(v) => update("preferred_gender", v)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">Any</SelectItem>
                    <SelectItem value="female">Female</SelectItem>
                    <SelectItem value="male">Male</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="phone">Phone (hidden until request accepted)</Label>
                <Input
                  id="phone"
                  placeholder="9876543210"
                  value={form.phone}
                  onChange={(e) => update("phone", e.target.value)}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="emergency">Emergency contact (private safety field)</Label>
                <Input
                  id="emergency"
                  placeholder="Parent / guardian phone number"
                  value={form.emergency_contact}
                  onChange={(e) => update("emergency_contact", e.target.value)}
                />
              </div>

              <div className="space-y-2.5 rounded-2xl border border-border/70 bg-muted/20 p-4 sm:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <Label className="flex items-center gap-2 text-sm font-semibold">
                    <Car className="size-4 text-[var(--lime)]" aria-hidden="true" />
                    Do you own a vehicle?
                  </Label>
                  {hasVehicle && dlResult?.verified && (
                    <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30">
                      <CheckCircle2 className="mr-1 size-3" aria-hidden="true" />
                      DL Verified
                    </Badge>
                  )}
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      setHasVehicle(true);
                      if (!dlResult?.verified) setDlModalOpen(true);
                    }}
                    className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs font-medium transition-colors ${
                      hasVehicle
                        ? "border-[var(--lime)] bg-[var(--lime)]/10 text-foreground"
                        : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <span>Yes, I have a vehicle.</span>
                    <span
                      className={`size-3.5 rounded-full border ${
                        hasVehicle
                          ? "border-[var(--lime)] bg-[var(--lime)]"
                          : "border-muted-foreground/40"
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHasVehicle(false);
                      setDlModalOpen(false);
                    }}
                    className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs font-medium transition-colors ${
                      !hasVehicle
                        ? "border-[var(--lime)] bg-[var(--lime)]/10 text-foreground"
                        : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <span>No, I don&apos;t have a vehicle.</span>
                    <span
                      className={`size-3.5 rounded-full border ${
                        !hasVehicle
                          ? "border-[var(--lime)] bg-[var(--lime)]"
                          : "border-muted-foreground/40"
                      }`}
                    />
                  </button>
                </div>

                {hasVehicle ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <span className="text-muted-foreground">
                      {dlResult?.verified
                        ? `Driving Licence verified (${dlResult.dl_masked || "valid"}). You can publish rides.`
                        : dlResult?.status === "pending_review"
                        ? `DL image submitted (${dlResult.dl_masked || "pending"}). Admin approval unlocks ride publishing.`
                        : "Driving Licence image upload is required to publish rides. You can still register and join rides."}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setDlModalOpen(true)}
                      className="h-8 rounded-full text-xs"
                    >
                      <ShieldCheck className="size-3.5" aria-hidden="true" />
                      {dlResult?.verified ? "Reverify DL" : "Verify Driving Licence"}
                    </Button>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Passenger-only account: you can browse and join rides without Driving Licence verification.
                  </p>
                )}
              </div>
            </div>

            <Button
              type="submit"
              className="h-10 w-full rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)] hover:bg-[color-mix(in_oklab,var(--lime)_88%,#fff)]"
              disabled={loading}
            >
              {loading ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <UserPlus className="size-4" aria-hidden="true" />
              )}
              Create account
            </Button>
          </form>

          <p className="mt-5 text-center text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link
              href="/login"
              className="font-semibold lime-accent-text hover:underline"
            >
              Log in
            </Link>
          </p>
        </div>
      </GlassCard>

      <DlVerificationModal
        open={dlModalOpen}
        onOpenChange={setDlModalOpen}
        onVerified={(res) => setDlResult(res)}
        onSubmitted={(res) => setDlResult(res)}
        onFailed={(res) => setDlResult(res)}
      />
    </div>
  );
}
