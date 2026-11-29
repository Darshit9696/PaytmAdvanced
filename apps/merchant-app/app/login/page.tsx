"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Mail, Lock, ArrowRight, ShieldCheck, Building2, Check } from "lucide-react";
import { Button } from "@repo/ui/button";
import { Input } from "@repo/ui/input";
import { Field } from "@repo/ui/field";
import { Alert } from "@repo/ui/toast";
import { ThemeToggle } from "@repo/ui";

export default function MerchantLoginPage() {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const userAppUrl =
    process.env.NEXT_PUBLIC_USER_APP_URL ||
    (process.env.NODE_ENV !== "production" ? "http://localhost:3000" : "");
  const personalLoginUrl = userAppUrl
    ? `${userAppUrl.replace(/\/+$/, "")}/login`
    : "#";

  const handleLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setLoading(true);
    setError("");

    const result = await signIn("credentials", {
      email,
      password,
      redirect: false,
    });

    setLoading(false);

    if (result?.error) {
      setError("Invalid merchant email address or password. Please verify credentials.");
      return;
    }

    router.push("/dashboard");
    router.refresh();
  };

  return (
    <div className="min-h-dvh bg-bg flex items-center justify-center p-3 sm:p-6 lg:p-8 font-sans relative">
      <div className="absolute top-4 right-4 z-20">
        <ThemeToggle variant="icon" />
      </div>
      <div className="w-full max-w-4xl bg-surface border border-border rounded-lg shadow-soft overflow-hidden grid lg:grid-cols-12 lg:min-h-[560px]">
        
        {/* Left Side: Calm Ink-Green Brand Panel */}
        <div className="lg:col-span-5 bg-[#0F3D33] text-white p-5 sm:p-8 lg:p-10 flex flex-col justify-between relative overflow-hidden">
          <div
            className="absolute inset-0 opacity-10 pointer-events-none"
            style={{
              backgroundImage:
                "linear-gradient(to right, #FFFFFF 1px, transparent 1px), linear-gradient(to bottom, #FFFFFF 1px, transparent 1px)",
              backgroundSize: "28px 28px",
            }}
          />

          <div className="relative z-10 space-y-4 lg:space-y-6">
            <Link href="/" className="inline-flex items-center gap-2.5 group pr-10 lg:pr-0">
              <div className="w-8 h-8 rounded-sm bg-accent text-accent-fg flex items-center justify-center font-bold text-sm tracking-tight shadow-xs select-none">
                P
              </div>
              <span className="text-base font-bold tracking-tight text-white flex items-center gap-1.5">
                PayPulse <span className="text-accent text-[11px] font-semibold px-1.5 py-0.2 rounded-xs bg-white/15">Merchant</span>
              </span>
            </Link>

            <div className="space-y-1.5 lg:space-y-2 pt-2 lg:pt-8">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-white/10 text-accent text-[11px] font-medium border border-white/15">
                <Building2 className="w-3.5 h-3.5" />
                <span>Commercial Portal</span>
              </div>
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold tracking-tight text-white leading-snug">
                Clear settlements. Honest commerce.
              </h1>
              <p className="text-xs text-white/70 leading-relaxed pt-0.5 lg:pt-1">
                Real-time merchant revenue tracking, dynamic QR checkouts, and seamless bank payouts.
              </p>
            </div>
          </div>

          <div className="hidden lg:block relative z-10 pt-8 border-t border-white/10 space-y-2 text-xs text-white/80">
            <div className="flex items-center gap-2">
              <Check className="w-3.5 h-3.5 text-accent" />
              <span>Real-time customer checkout QR codes</span>
            </div>
            <div className="flex items-center gap-2">
              <Check className="w-3.5 h-3.5 text-accent" />
              <span>Direct-to-bank settlement engine</span>
            </div>
            <div className="flex items-center gap-2 text-accent/90">
              <Check className="w-3.5 h-3.5 text-accent" />
              <span>Simulation environment • No real money</span>
            </div>
          </div>
        </div>

        {/* Right Side: Clean Merchant Authentication Form */}
        <div className="lg:col-span-7 p-5 sm:p-10 lg:p-12 flex flex-col justify-center bg-surface">
          <div className="max-w-sm w-full mx-auto space-y-5 sm:space-y-6">
            
            <div>
              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/25 text-[10px] font-semibold text-amber-700 dark:text-amber-300 uppercase tracking-wider mb-2">
                <span>Simulator • No Real Money</span>
              </div>
              <h2 className="text-xl font-bold tracking-tight text-text">Merchant sign in</h2>
              <p className="text-xs text-text-muted mt-1">
                Access your commercial dashboard, or click a demo merchant below.
              </p>
            </div>

            {/* Quick Demo Merchant Credentials Card */}
            <div className="p-3 bg-surface-subtle border border-border rounded-md text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="font-semibold text-text text-[11px] uppercase tracking-wider">Demo Merchants (Instant Fill)</span>
                <span className="text-[10px] text-text-faint">No signup needed</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEmail("merchant@paypulse.demo");
                    setPassword("demo123");
                  }}
                  className="min-h-[44px] p-2.5 sm:p-2 text-left bg-surface hover:bg-primary-tint border border-border hover:border-primary/40 rounded transition-all cursor-pointer group"
                >
                  <p className="font-medium text-text group-hover:text-primary text-[11px] truncate">Apex Electronics</p>
                  <p className="text-[10px] text-text-muted truncate">merchant@paypulse.demo</p>
                  <p className="text-[9px] text-primary font-mono mt-0.5">Password: demo123</p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEmail("cafe@paypulse.demo");
                    setPassword("demo123");
                  }}
                  className="min-h-[44px] p-2.5 sm:p-2 text-left bg-surface hover:bg-primary-tint border border-border hover:border-primary/40 rounded transition-all cursor-pointer group"
                >
                  <p className="font-medium text-text group-hover:text-primary text-[11px] truncate">Campus Cafe</p>
                  <p className="text-[10px] text-text-muted truncate">cafe@paypulse.demo</p>
                  <p className="text-[9px] text-primary font-mono mt-0.5">Password: demo123</p>
                </button>
              </div>
            </div>

            {error && (
              <Alert variant="danger" onDismiss={() => setError("")}>
                {error}
              </Alert>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              <Field label="Business Email" required htmlFor="email">
                <Input
                  id="email"
                  type="email"
                  placeholder="merchant@business.com"
                  leftIcon={<Mail className="w-4 h-4" />}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoFocus
                />
              </Field>

              <Field label="Password" required htmlFor="password">
                <Input
                  id="password"
                  type="password"
                  placeholder="••••••••"
                  leftIcon={<Lock className="w-4 h-4" />}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </Field>

              <div className="pt-2">
                <Button
                  type="submit"
                  variant="primary"
                  loading={loading}
                  className="w-full"
                  iconRight={<ArrowRight className="w-4 h-4" />}
                >
                  Sign in to portal
                </Button>
              </div>

              <div className="pt-4 border-t border-border flex flex-col gap-2 text-center text-xs text-text-muted">
                <p>
                  Need a business account?{" "}
                  <Link href="/signup" className="text-primary font-semibold hover:underline">
                    Register merchant
                  </Link>
                </p>

                <p className="text-[11px] text-text-faint">
                  Looking for personal wallet?{" "}
                  <a
                    href={personalLoginUrl}
                    className="text-text-muted hover:text-text font-medium underline"
                  >
                    Personal app login
                  </a>
                </p>
              </div>
            </form>

          </div>
        </div>

      </div>
    </div>
  );
}
