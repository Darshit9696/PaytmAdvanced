"use client";

import { useState } from "react";
import { ArrowDownLeft, ShieldCheck, ArrowRight, Building2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { Amount, Button, PageHeader } from "@repo/ui";

export default function WithdrawMoneyPage() {
  const router = useRouter();
  const [amount, setAmount] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);

  const quickAmounts = [100, 500, 1000, 2000, 5000, 10000];

  const numericAmount = Number(amount) || 0;
  const processingFee = 0;
  const totalDeduction = numericAmount + processingFee;

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (numericAmount <= 0) return;

    setLoading(true);

    try {
      const response = await fetch("/api/off-ramp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          amount: numericAmount,
        }),
      });

      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || errData.message || "Failed to initialize withdrawal");
      }

      const data = await response.json();
      if (data.redirectUrl) {
        window.location.href = data.redirectUrl;
      } else {
        throw new Error(data.error || "Payout gateway redirect URL not received");
      }
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Something went wrong. Please try again.");
      setLoading(false);
    }
  };

  return (
    <div className="max-w-[1100px] w-full space-y-6 font-sans">
      <PageHeader
        title="Withdraw Funds"
        subtitle="Off-ramp wallet payout to your linked bank account"
      />

      <div className="max-w-xl space-y-6">

        {/* Main Container Card */}
        <div className="bg-surface border border-border rounded-[10px] overflow-hidden shadow-xs">
          {/* Header Banner */}
          <div className="bg-surface-subtle border-b border-border p-4 sm:p-5 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-[8px] bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
              <ArrowDownLeft className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-text">Bank account payout</h2>
              <p className="text-xs text-text-muted mt-0.5">
                Transfer funds from your digital wallet balance to your linked bank account.
              </p>
            </div>
          </div>

          {/* Form Content */}
          <form onSubmit={handleWithdraw} className="p-4 sm:p-6 space-y-5">
            {/* Amount Input Section */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-text-muted block">
                Withdrawal amount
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

            {/* Destination Account Info (Flat row, no card-in-card) */}
            <div className="pt-2 border-t border-border flex items-center justify-between">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-[6px] bg-primary/10 text-primary flex items-center justify-center border border-primary/20 shrink-0">
                  <Building2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-text">Destination account</p>
                  <p className="text-xs text-text-muted font-mono mt-0.5 break-words">
                    HDFC Bank ••••• 4092 (IFSC: HDFC0001234)
                  </p>
                </div>
              </div>
            </div>

            {/* Summary (Flat dividers, no card-in-card) */}
            <div className="pt-2 border-t border-border space-y-2 text-xs font-medium text-text-muted">
              <div className="flex justify-between items-center">
                <span>Amount deducted</span>
                <span className="font-mono text-text">
                  <Amount value={numericAmount} size="sm" weight="semibold" />
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span>Transfer surcharge</span>
                <span className="font-medium text-success">Free (₹0.00)</span>
              </div>
              <div className="flex justify-between items-center text-sm pt-2 border-t border-border">
                <span className="font-semibold text-text">Net credited to bank</span>
                <span className="text-primary">
                  <Amount value={totalDeduction} size="md" weight="semibold" />
                </span>
              </div>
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
                <span>{loading ? "Processing..." : "Initiate Bank Payout"}</span>
                <ArrowRight className="w-4 h-4 ml-1.5 shrink-0" />
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
