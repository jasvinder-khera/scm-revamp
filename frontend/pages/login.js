import { useState, useEffect, useRef, useCallback, useId } from "react";
import { useRouter } from "next/router";
import Head from "next/head";
import Link from "next/link";
import {
  startLoginApi,
  sendOtpApi,
  verifyOtpApi,
} from "../lib/apiEndpoints";
import { isAuthenticated, setToken } from "../lib/auth";
import { requestHandler } from "../lib/requestHandler";
import Loader from "../components/Loader/Loader";

const OTP_LENGTH = 6;
const OTP_TTL_SECONDS = 300; // 5 minutes

export default function LoginPage() {
  const router = useRouter();

  // --- State ---
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [otp, setOtp] = useState(Array(OTP_LENGTH).fill(""));
  const [loading, setLoading] = useState(false);
  const [otpLoading, setOtpLoading] = useState(false);
  const [error, setError] = useState("");
  const [stampKey, setStampKey] = useState(0); // nonce to retrigger CSS animation
  const [timer, setTimer] = useState(OTP_TTL_SECONDS);
  const [canResend, setCanResend] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);

  const submittingRef = useRef(false);
  const otpRefs = useRef([]);
  const focusTimeoutRef = useRef(null);
  const abortRef = useRef(null);
  const passwordId = useId();

  // --- Abort in-flight requests on unmount ---
  useEffect(() => {
    abortRef.current = new AbortController();
    return () => {
      abortRef.current?.abort();
      if (focusTimeoutRef.current) clearTimeout(focusTimeoutRef.current);
    };
  }, []);

  // --- Auth gate ---
  useEffect(() => {
    if (!router.isReady) return;
    if (isAuthenticated()) {
      router.replace("/dashboard");
      return;
    }
    setAuthChecked(true);
  }, [router, router.isReady]);

  // --- Resend countdown ---
  useEffect(() => {
    if (step !== 2) return;
    if (timer <= 0) {
      setCanResend(true);
      return;
    }
    const id = setInterval(() => {
      setTimer((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [step, timer]);

  // --- Clear stale errors whenever inputs change ---
  const clearError = useCallback(() => {
    setError((e) => (e ? "" : e));
  }, []);

  // --- Helpers ---
  const formatTime = (seconds) => {
    const s = Math.max(0, seconds);
    const m = Math.floor(s / 60);
    const r = String(s % 60).padStart(2, "0");
    return `${m}:${r}`;
  };

  const focusOtpInput = (index) => {
    if (focusTimeoutRef.current) clearTimeout(focusTimeoutRef.current);
    focusTimeoutRef.current = setTimeout(() => {
      otpRefs.current[index]?.focus();
    }, 50);
  };

  const restartCountdown = () => {
    setTimer(OTP_TTL_SECONDS);
    setCanResend(false);
    setStampKey((k) => k + 1);
  };

  const resetToStepOne = (message) => {
    setStep(1);
    setPassword("");
    setOtp(Array(OTP_LENGTH).fill(""));
    setError(message || "");
    if (focusTimeoutRef.current) clearTimeout(focusTimeoutRef.current);
  };

  // --- Step 1: email + password ---
  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setError("");
    setLoading(true);

    try {
      const { ok, error } = await requestHandler(
        () => startLoginApi(email.trim(), password),
        {
          setLoading,
          signal: abortRef.current?.signal,
          apiName: "Login",
          timeout: 15000,
          retries: 1,
        }
      );

      if (ok) {
        setStep(2);
        restartCountdown();
        focusOtpInput(0);
      } else {
        setError(error?.message || "Sign-in failed. Please try again.");
      }
    } finally {
      setLoading(false);
      submittingRef.current = false;
    }
  };

  // --- Step 2: OTP verify ---
  const handleVerifyOtp = async (e) => {
    e?.preventDefault();
    if (submittingRef.current) return;

    const code = otp.join("");
    if (code.length !== OTP_LENGTH) {
      setError(`Enter all ${OTP_LENGTH} digits of the OTP.`);
      return;
    }

    submittingRef.current = true;
    setError("");
    setOtpLoading(true);

    try {
      const { ok, data, error } = await requestHandler(
        () => verifyOtpApi(email.trim(), code),
        {
          setLoading: setOtpLoading,
          signal: abortRef.current?.signal,
          apiName: "OTP verification",
          timeout: 15000,
        }
      );

      if (ok) {
        if (!data?.access_token) {
          setError("OTP verified, but no access token was returned. Contact support.");
          return;
        }
        setToken(data.access_token, { persistent: remember });
        router.replace("/dashboard");
      } else if (error?.code === "AUTH" || error?.status === 401) {
        // OTP expired / already used → send user back to step 1
        resetToStepOne("Your code expired or was already used. Please sign in again.");
      } else if (error?.status === 429) {
        setError("Too many attempts. Please wait a moment and try again.");
      } else {
        setError(error?.message || "OTP verification failed.");
        setOtp(Array(OTP_LENGTH).fill(""));
        focusOtpInput(0);
      }
    } finally {
      setOtpLoading(false);
      submittingRef.current = false;
    }
  };

  // --- Resend OTP ---
  const handleResend = async () => {
    if (submittingRef.current || !canResend) return;
    submittingRef.current = true;
    setError("");
    setCanResend(false);
    setLoading(true);

    try {
      const { ok, error } = await requestHandler(
        () => sendOtpApi(email.trim()),
        {
          setLoading,
          signal: abortRef.current?.signal,
          apiName: "Resend OTP",
          timeout: 15000,
        }
      );

      if (ok) {
        restartCountdown();
        setOtp(Array(OTP_LENGTH).fill(""));
        focusOtpInput(0);
      } else if (error?.status === 429) {
        setError("Please wait before requesting another code.");
        setCanResend(true); // let them retry
      } else {
        setError(error?.message || "We could not resend the OTP. Please try again.");
        setCanResend(true); // re-enable so they aren't stuck
      }
    } finally {
      setLoading(false);
      submittingRef.current = false;
    }
  };

  // --- OTP input handlers ---
  const handleOtpChange = (index, raw) => {
    const digits = raw.replace(/\D/g, "");
    if (!digits) {
      // Allow deletion
      const next = [...otp];
      next[index] = "";
      setOtp(next);
      return;
    }

    // Handle paste-into-one-box (e.g. autofill of full code)
    if (digits.length > 1) {
      const next = [...otp];
      const chars = digits.slice(0, OTP_LENGTH - index).split("");
      chars.forEach((d, i) => {
        next[index + i] = d;
      });
      setOtp(next);
      const nextEmpty = next.findIndex((v) => !v);
      focusOtpInput(nextEmpty === -1 ? OTP_LENGTH - 1 : nextEmpty);
      return;
    }

    const next = [...otp];
    next[index] = digits;
    setOtp(next);
    if (index < OTP_LENGTH - 1) focusOtpInput(index + 1);
  };

  const handleOtpKeyDown = (index, e) => {
    if (e.key === "Backspace" && !otp[index] && index > 0) {
      focusOtpInput(index - 1);
    }
    if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      focusOtpInput(index - 1);
    }
    if (e.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      e.preventDefault();
      focusOtpInput(index + 1);
    }
  };

  const handleOtpPaste = (e) => {
    e.preventDefault();
    const pasted = e.clipboardData
      .getData("text")
      .replace(/\D/g, "")
      .slice(0, OTP_LENGTH)
      .split("");
    if (!pasted.length) return;
    const next = Array(OTP_LENGTH).fill("");
    pasted.forEach((d, i) => {
      next[i] = d;
    });
    setOtp(next);
    const nextEmpty = next.findIndex((v) => !v);
    focusOtpInput(nextEmpty === -1 ? OTP_LENGTH - 1 : nextEmpty);
  };

  // --- Render guard ---
  if (!authChecked) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#f6f3ec]">
        <Loader />
      </div>
    );
  }

  return (
    <>
      <Head>
        <title>Sign in · HORIBA Care Purchasing Portal</title>
        <meta name="robots" content="noindex,nofollow" />
      </Head>

      <div className="grid grid-cols-1 md:grid-cols-2 min-h-screen font-['IBM_Plex_Sans',sans-serif] text-[#16304f] bg-[#f6f3ec]">
        {/* ================= LEFT: BRAND PANEL ================= */}
        <div
          className="hidden md:flex flex-col justify-between p-14 relative overflow-hidden bg-[#0d1b2f] text-[#f6f3ec]"
          style={{
            backgroundImage: `linear-gradient(180deg, rgba(13,27,47,0.2), #0d1b2f 70%), repeating-linear-gradient(0deg, rgba(255,255,255,0.035) 0px, rgba(255,255,255,0.035) 1px, transparent 1px, transparent 48px), repeating-linear-gradient(90deg, rgba(255,255,255,0.035) 0px, rgba(255,255,255,0.035) 1px, transparent 1px, transparent 48px)`,
          }}
        >
          <div className="flex items-center gap-4">
            <img
              src="/images/scm-logo.png"
              alt="HORIBA Care"
              width={150}
              height={100}
              className="w-[150px] h-[100px] rounded-md bg-white p-1"
            />
            <span className="font-['Zilla_Slab',serif] font-semibold text-lg tracking-wide">
              HORIBA &nbsp;Care
            </span>
          </div>

          <div className="max-w-[420px]">
            <p className="font-['IBM_Plex_Mono',monospace] text-xs tracking-[0.18em] uppercase text-[#c98a3f] mb-4">
              Supply Chain Management
            </p>
            <h1 className="font-['Zilla_Slab',serif] font-bold text-4xl leading-tight mb-5">
              Purchasing&nbsp;Portal
            </h1>
            <p className="text-[15px] leading-relaxed text-[#c3cddc]">
              Access purchase orders, vendor records, and approvals through
              two-step verification — your password, followed by a one-time
              OTP sent to your official email.
            </p>
          </div>

          <div className="flex justify-between text-[11px] text-[#6f84a0] border-t border-white/10 pt-4 mt-12">
            <span>© {new Date().getFullYear()} horibacare.in</span>
            <span>Authorised access only</span>
          </div>
        </div>

        {/* ================= RIGHT: FORM PANEL ================= */}
        <div className="flex items-center justify-center p-8 bg-[#f6f3ec]">
          <div className="w-full max-w-[380px]">
            {/* Error Banner */}
            {error && (
              <div
                role="alert"
                aria-live="assertive"
                className="bg-[#fbeeeb] text-[#ac4638] border border-[#f0d4cd] rounded p-3 text-sm mb-5"
              >
                {error}
              </div>
            )}

            {/* STEP 1: Email & Password */}
            {step === 1 && (
              <div>
                <p className="font-['IBM_Plex_Mono',monospace] text-[11px] tracking-[0.16em] uppercase text-[#a86f2c] mb-2 flex items-center gap-2 before:content-[''] before:w-4 before:h-[1px] before:bg-[#a86f2c]">
                  Step 01 · Sign in
                </p>
                <h2 className="font-['Zilla_Slab',serif] text-3xl font-semibold text-[#0d1b2f] mb-2">
                  Sign in to your account
                </h2>
                <p className="text-sm text-[#5c6b7d] mb-8 leading-relaxed">
                  Enter your official email and password. Once verified, we'll
                  send a 6-digit OTP to confirm it's you.
                </p>

                <form onSubmit={handleLoginSubmit} className="space-y-5" noValidate>
                  <div>
                    <label
                      htmlFor="email"
                      className="block text-xs font-semibold text-[#16304f] mb-2"
                    >
                      Official email address
                    </label>
                    <input
                      id="email"
                      name="email"
                      type="email"
                      autoComplete="username"
                      inputMode="email"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        clearError();
                      }}
                      required
                      placeholder="you@horiba.com"
                      className="w-full px-4 py-3 border border-[#d5cfbe] rounded bg-white text-sm text-[#16304f] outline-none focus:border-[#c98a3f] focus:ring-2 focus:ring-[#c98a3f]/20 transition-all"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={passwordId}
                      className="block text-xs font-semibold text-[#16304f] mb-2"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id={passwordId}
                        name="password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          clearError();
                        }}
                        required
                        placeholder="Enter your password"
                        className="w-full px-4 py-3 pr-12 border border-[#d5cfbe] rounded bg-white text-sm text-[#16304f] outline-none focus:border-[#c98a3f] focus:ring-2 focus:ring-[#c98a3f]/20 transition-all"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        aria-pressed={showPassword}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#5c6b7d] hover:text-[#16304f]"
                      >
                        {showPassword ? "Hide" : "Show"}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    aria-busy={loading}
                    className="w-full py-3 bg-[#0d1b2f] text-[#f6f3ec] rounded font-semibold text-sm hover:bg-[#16304f] transition-colors flex justify-center items-center gap-2 disabled:opacity-60"
                  >
                    {loading && (
                      <span
                        aria-hidden="true"
                        className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"
                      />
                    )}
                    {loading ? "Verifying…" : "Continue"}
                  </button>
                </form>
              </div>
            )}

            {/* STEP 2: OTP */}
            {step === 2 && (
              <div className="relative">
                {otpLoading && (
                  <div
                    className="fixed inset-0 z-50 bg-white/70 backdrop-blur-sm flex items-center justify-center"
                    role="status"
                    aria-live="polite"
                  >
                    <Loader />
                    <span className="sr-only">Verifying your code…</span>
                  </div>
                )}
                <p className="font-['IBM_Plex_Mono',monospace] text-[11px] tracking-[0.16em] uppercase text-[#a86f2c] mb-2 flex items-center gap-2 before:content-[''] before:w-4 before:h-[1px] before:bg-[#a86f2c]">
                  Step 02 · Verify
                </p>
                <h2 className="font-['Zilla_Slab',serif] text-3xl font-semibold text-[#0d1b2f] mb-2">
                  Enter your OTP
                </h2>
                <p className="text-sm text-[#5c6b7d] mb-6 leading-relaxed">
                  We&apos;ve sent a 6-digit code to{" "}
                  <strong className="text-[#0d1b2f]">{email}</strong>. It
                  expires in {formatTime(timer)}.
                </p>

                {/* Confirmation stamp — keyed on stampKey to replay the animation */}
                <div
                  key={stampKey}
                  className="flex items-center gap-3 bg-[#f1f7f3] border border-[#cfe3d5] text-[#3f7a5c] rounded p-3 text-sm mb-6 animate-[fadeIn_300ms_ease-out]"
                >
                  <span
                    aria-hidden="true"
                    className="flex-none w-8 h-8 border-2 border-[#3f7a5c] rounded-full flex items-center justify-center -rotate-6"
                  >
                    ✓
                  </span>
                  <span>OTP sent — check your email inbox.</span>
                </div>

                <form onSubmit={handleVerifyOtp} className="space-y-5" noValidate>
                  <fieldset>
                    <legend className="block text-xs font-semibold text-[#16304f] mb-2">
                      6-digit OTP
                    </legend>
                    <div className="flex gap-2">
                      {otp.map((digit, index) => (
                        <input
                          key={index}
                          ref={(el) => (otpRefs.current[index] = el)}
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={OTP_LENGTH}
                          autoComplete={index === 0 ? "one-time-code" : "off"}
                          aria-label={`OTP digit ${index + 1} of ${OTP_LENGTH}`}
                          value={digit}
                          onChange={(e) => handleOtpChange(index, e.target.value)}
                          onKeyDown={(e) => handleOtpKeyDown(index, e)}
                          onPaste={handleOtpPaste}
                          className="w-full aspect-square text-center font-['IBM_Plex_Mono',monospace] text-xl font-semibold text-[#0d1b2f] bg-white border border-[#d5cfbe] rounded outline-none focus:border-[#c98a3f] focus:ring-2 focus:ring-[#c98a3f]/20"
                        />
                      ))}
                    </div>
                  </fieldset>

                  <div className="flex items-center justify-between text-xs mb-6">
                    <span className="text-[#5c6b7d]" aria-live="polite">
                      {timer > 0
                        ? `Resend available in ${formatTime(timer)}`
                        : "You can resend now"}
                    </span>
                    <button
                      type="button"
                      onClick={handleResend}
                      disabled={!canResend || loading || otpLoading}
                      className="text-[#a86f2c] font-semibold hover:underline disabled:text-[#5c6b7d] disabled:no-underline disabled:cursor-default"
                    >
                      Resend OTP
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={otpLoading}
                    aria-busy={otpLoading}
                    className="w-full py-3 bg-[#0d1b2f] text-[#f6f3ec] rounded font-semibold text-sm hover:bg-[#16304f] transition-colors flex justify-center items-center gap-2 disabled:opacity-60"
                  >
                    {otpLoading && (
                      <span
                        aria-hidden="true"
                        className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"
                      />
                    )}
                    {otpLoading ? "Verifying…" : "Verify & sign in"}
                  </button>
                </form>

                <div className="text-center mt-4 text-xs text-[#5c6b7d]">
                  Wrong account?{" "}
                  <button
                    type="button"
                    onClick={() => resetToStepOne("")}
                    className="text-[#16304f] font-semibold underline hover:text-[#c98a3f]"
                  >
                    Sign in again
                  </button>
                </div>
              </div>
            )}

            <p className="text-center mt-8 text-sm">
              <Link
                href="/reset-password"
                className="text-[#16304f] hover:text-[#c98a3f] underline"
              >
                Forgot password?
              </Link>
            </p>

            <p className="text-center text-[11px] text-[#5c6b7d] mt-8">
              © {new Date().getFullYear()} horibacare.in
            </p>
          </div>
        </div>
      </div>

      {/* Minimal keyframe for the stamp replay; move to globals.css if preferred */}
      <style jsx global>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: scale(0.95); }
          to   { opacity: 1; transform: scale(1); }
        }
      `}</style>
    </>
  );
}