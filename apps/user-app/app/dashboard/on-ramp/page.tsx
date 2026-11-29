"use client";

import { useState } from "react";
import { Wallet, ShieldCheck, ArrowRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { Amount, Button, PageHeader } from "@repo/ui";

export default function AddMoneyPage() {
  const router = useRouter();
  const [amount, setAmount] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);

  const quickAmounts = [100, 250, 500, 1000, 2000, 5000];

  const numericAmount = Number(amount) || 0;
  const processingFee = 0;
  const totalAmount = numericAmount + processingFee;

  const handleProceed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (numericAmount <= 0) return;

    setLoading(true);

    try {
      const response = await fetch("/api/onramp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          amount: numericAmount,
        }),
      });

      if (!response.ok) {
        throw new Error("Failed to initialize on-ramp transaction");
      }

      const data = await response.json();
      if (data.redirectUrl) {
        window.location.href = data.redirectUrl;
      } else {
        throw new Error(data.error || "Payment gateway redirect URL not received");
      }
    } catch (err) {
      console.error(err);
      alert("Something went wrong. Please try again.");
      setLoading(false);
    }
  };

  return (
    <div className="max-w-[1100px] w-full space-y-6 font-sans">
      <PageHeader
        title="Add Money"
        subtitle="Deposit funds via linked bank gateway into your wallet"
      />

      <div className="max-w-xl space-y-6">

        {/* Main Container Card */}
        <div className="bg-surface border border-border rounded-[10px] overflow-hidden shadow-xs">
          {/* Banner */}
          <div className="bg-surface-subtle border-b border-border p-4 sm:p-5 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-[8px] bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-text">On-ramp deposit</h2>
              <p className="text-xs text-text-muted mt-0.5">
                Select or type the amount to deposit from your linked bank account into your wallet.
              </p>
            </div>
          </div>

          {/* Form Content */}
          <form onSubmit={handleProceed} className="p-4 sm:p-6 space-y-5">
            {/* Amount Input Section */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-text-muted block">
                Deposit amount
              </label>
              <div className="relative flex items-center bg-surface border border-border rounded-[8px] px-4 py-3 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/10 transition-all shadow-xs">
                <span className="text-2xl font-mono text-text-muted mr-2 font-medium shrink-0">₹</span>
                <input
                  type="number"
                  min="1"
                  step="any"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "" || Number(val) >= 0) {
                      setAmount(val);
                    }
                  }}
                  className="w-full min-w-0 text-2xl font-semibold font-mono tabular-nums text-text bg-transparent outline-none placeholder-text-faint"
                  autoFocus
                  required
                />
              </div>
            </div>

            {/* Quick Amount Chips */}
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-text-muted block">
                Quick select
              </span>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {quickAmounts.map((val) => {
                  const isActive = numericAmount === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setAmount(val.toString())}
                      className={`min-h-[44px] sm:min-h-0 py-2 px-2 sm:px-3 rounded-[6px] text-xs font-mono font-medium transition-all cursor-pointer ${
                        isActive
                          ? "bg-primary text-primary-fg shadow-xs border border-primary"
                          : "bg-surface-subtle text-text border border-border hover:bg-surface"
                      }`}
                    >
                      ₹{val}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Payment Summary (Flat dividers, no card-in-card) */}
            <div className="pt-2 border-t border-border space-y-2 text-xs font-medium text-text-muted">
              <div className="flex justify-between items-center">
                <span>Amount to add</span>
                <span className="font-mono text-text">
                  <Amount value={numericAmount} size="sm" weight="semibold" />
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span>Processing fee</span>
                <span className="font-medium text-success">Free (₹0.00)</span>
              </div>
              <div className="flex justify-between items-center text-sm pt-2 border-t border-border">
                <span className="font-semibold text-text">Total payable</span>
                <span className="text-primary">
                  <Amount value={totalAmount} size="md" weight="semibold" />
                </span>
              </div>
            </div>

            {/* Simulated gateway note (simple borderless row) */}
            <div className="flex items-start gap-2.5 text-xs text-text-muted pt-1">
              <div className="w-5 h-5 rounded-[4px] bg-primary/10 text-primary flex items-center justify-center shrink-0 mt-0.5">
                <ShieldCheck className="w-3.5 h-3.5" />
              </div>
              <p className="text-[11px] leading-relaxed">
                Simulated NetBanking gateway: you will be redirected to the bank test portal to authorize this deposit.
              </p>
            </div>

            {/* Bottom Action Buttons */}
            <div className="pt-2 flex flex-col-reverse sm:flex-row gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => router.push("/dashboard")}
                className="w-full sm:w-auto"
              >
                Cancel
              </Button>

              <Button
                type="submit"
                variant="primary"
                disabled={numericAmount <= 0 || loading}
                loading={loading}
                className="w-full sm:flex-1"
              >
                <span>{loading ? "Initializing..." : "Proceed to Bank Gateway"}</span>
                <ArrowRight className="w-4 h-4 ml-1.5 shrink-0" />
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
