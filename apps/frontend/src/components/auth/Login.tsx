"use client";

import Link from "next/link";
import Image from "next/image";
import { Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import Illustration from "@/components/auth/ui/Illustration";
import { useGlobalAuthenticationStore } from "@/core/store/data";
import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import {
  signInWithEmailAndPassword,
  getMultiFactorResolver,
  TotpMultiFactorGenerator,
  type MultiFactorResolver,
  type MultiFactorError,
} from "firebase/auth";
import { FirebaseError } from "firebase/app";
import { auth } from "@/lib/firebase";
import { useMultiWallet } from "./wallet/hooks/multi-wallet.hook";
import { MainWalletSelectionModal } from "./wallet/components/MainWalletSelectionModal";
import { WalletSelectionModal } from "./wallet/components/WalletSelectionModal";
import { MetaMaskWalletModal } from "./wallet/components/MetaMaskWalletModal";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import LanguageSwitcher from "@/components/language/LanguageSwitcher";
import { ThemeToggle } from "@/components/ui/ThemeToggle";

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:4000";

export default function LoginPage() {
  const { t } = useTranslation();
  const { address, token } = useGlobalAuthenticationStore();
  const {
    handleConnect,
    isMainModalOpen,
    isStellarModalOpen,
    isMetaMaskModalOpen,
    closeMainModal,
    closeStellarModal,
    closeMetaMaskModal,
    handleWalletTypeSelected,
    handleStellarWalletSelected,
    handleMetaMaskSelected,
  } = useMultiWallet();

  const router = useRouter();
  const pathname = usePathname();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const [mfaResolver, setMfaResolver] = useState<MultiFactorResolver | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaError, setMfaError] = useState("");
  const [isMfaLoading, setIsMfaLoading] = useState(false);
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);

  const getErrorMessage = (code: string) => {
    switch (code) {
      case "auth/invalid-credential":
      case "auth/wrong-password":
        return t("auth.invalidCredential");
      case "auth/user-not-found":
        return t("auth.userNotFound");
      case "auth/too-many-requests":
        return t("auth.tooManyRequests");
      case "auth/invalid-email":
        return t("auth.invalidEmail");
      default:
        return t("auth.unexpectedError");
    }
  };

  // Resolve the post-login destination: honour `?next=` when it points
  // at a /dashboard/* path; fall back to the default dashboard (#176).
  const searchParams =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search)
      : null;
  const nextParam = searchParams?.get("next") ?? "";
  const postLoginPath =
    nextParam.startsWith("/dashboard") ? nextParam : "/dashboard/escrow-dashboard";

  useEffect(() => {
    if ((address || token) && pathname === "/login") {
      router.push(postLoginPath);
    }
  }, [address, token, router, pathname, postLoginPath]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");

    try {
      const credential = await signInWithEmailAndPassword(auth, email, password);
      const idToken = await credential.user.getIdToken();

      // setToken handles cookie sync internally via data.ts
      useGlobalAuthenticationStore.getState().setToken(idToken);

      // Write the session cookie so middleware (#175) can verify auth
      // server-side before any protected page renders.
      // HttpOnly is not settable from JS — the token presence is used as a
      // lightweight gate; server-side API routes still verify the full JWT.
      document.cookie = `__truestamp_session=${idToken}; path=/; SameSite=Strict`;

      // Extract the `role` custom claim from the JWT payload (middle segment)
      // and store it in a readable cookie so the middleware can enforce
      // role-based access (#177) without a Node.js crypto dependency.
      try {
        const payload = JSON.parse(atob(idToken.split(".")[1]));
        const role: string = payload?.role ?? payload?.["https://hasura.io/jwt/claims"]?.["x-hasura-role"] ?? "";
        if (role) {
          document.cookie = `__truestamp_role=${role}; path=/; SameSite=Strict`;
        }
      } catch {
        // Non-fatal — role cookie simply won't be set; middleware falls back
        // to denying role-gated routes for this session.
      }

      toast.success(t("auth.loginSuccess"), {
        description: t("auth.redirectingDashboard"),
      });
      router.push(postLoginPath);
    } catch (err: unknown) {
      if (err instanceof FirebaseError && err.code === "auth/multi-factor-auth-required") {
        setMfaResolver(getMultiFactorResolver(auth, err as MultiFactorError));
      } else if (err instanceof FirebaseError) {
        const msg = getErrorMessage(err.code);
        toast.error(msg, { duration: 4000 });
        setError(msg);
      } else {
        toast.error(t("auth.unexpectedError"), { duration: 4000 });
        setError(t("auth.loginFailed"));
      }
    } finally {
      setIsLoading(false);
    }
  };

  // #266 — redeem a recovery code: the backend removes the lost 2FA factor,
  // then we sign in again with the email/password already entered.
  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsMfaLoading(true);
    setMfaError("");

    try {
      const response = await fetch(`${BACKEND_URL}/api/auth/recovery-codes/redeem`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code: mfaCode }),
      });
      if (!response.ok) {
        setMfaError(t("auth.twoFactor.recoveryCodeInvalid"));
        return;
      }

      toast.success(t("auth.twoFactor.recoveryCodeSuccess"));
      setMfaResolver(null);
      setUseRecoveryCode(false);
      setMfaCode("");
      await handleLogin(e);
    } catch {
      setMfaError(t("auth.twoFactor.genericError"));
    } finally {
      setIsMfaLoading(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaResolver) return;
    if (useRecoveryCode) return handleRecoverySubmit(e);

    setIsMfaLoading(true);
    setMfaError("");

    try {
      const hint = mfaResolver.hints.find(
        (h) => h.factorId === TotpMultiFactorGenerator.FACTOR_ID,
      );
      if (!hint) {
        throw new Error("No TOTP factor available for this account");
      }

      const assertion = TotpMultiFactorGenerator.assertionForSignIn(hint.uid, mfaCode);
      const credential = await mfaResolver.resolveSignIn(assertion);
      const idToken = await credential.user.getIdToken();

      useGlobalAuthenticationStore.getState().setToken(idToken);

      // Write session + role cookies for middleware (#175, #177)
      document.cookie = `__truestamp_session=${idToken}; path=/; SameSite=Strict`;
      try {
        const payload = JSON.parse(atob(idToken.split(".")[1]));
        const role: string = payload?.role ?? payload?.["https://hasura.io/jwt/claims"]?.["x-hasura-role"] ?? "";
        if (role) {
          document.cookie = `__truestamp_role=${role}; path=/; SameSite=Strict`;
        }
      } catch {
        // non-fatal
      }

      toast.success(t("auth.loginSuccess"), {
        description: t("auth.redirectingDashboard"),
      });
      router.push(postLoginPath);
    } catch (err: unknown) {
      if (err instanceof FirebaseError && err.code === "auth/invalid-verification-code") {
        setMfaError(t("auth.twoFactor.invalidCode"));
      } else {
        setMfaError(t("auth.twoFactor.genericError"));
      }
    } finally {
      setIsMfaLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen">
      <div className="flex w-full flex-col items-center justify-center px-4 md:w-1/2">
        <div className="w-full max-w-sm space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <Image src="/img/logo.png" alt="TrueStub" width={32} height={32} />
              <h1 className="text-2xl font-bold">TrueStub</h1>
            </div>
            <div className="flex items-center space-x-2">
              <LanguageSwitcher />
              <ThemeToggle />
            </div>
          </div>

          {mfaResolver ? (
            <form className="space-y-4" onSubmit={handleMfaSubmit}>
              <div className="space-y-1">
                <h2 className="text-lg font-semibold">{t("auth.twoFactor.mfaPromptTitle")}</h2>
                <p className="text-sm text-muted-foreground">
                  {t("auth.twoFactor.mfaPromptDescription")}
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="mfa-code">
                  {useRecoveryCode
                    ? t("auth.twoFactor.recoveryCodeLabel")
                    : t("auth.twoFactor.codeLabel")}
                </Label>
                <Input
                  id="mfa-code"
                  inputMode={useRecoveryCode ? "text" : "numeric"}
                  aria-invalid={mfaError ? true : undefined}
                  aria-describedby={mfaError ? "mfa-error" : undefined}
                  autoComplete="one-time-code"
                  placeholder={
                    useRecoveryCode ? "xxxxx-xxxxx" : t("auth.twoFactor.codePlaceholder")
                  }
                  required
                  value={mfaCode}
                  onChange={(e) => {
                    setMfaCode(
                      useRecoveryCode
                        ? e.target.value.slice(0, 32)
                        : e.target.value.replace(/\D/g, "").slice(0, 6),
                    );
                    setMfaError("");
                  }}
                  maxLength={useRecoveryCode ? 32 : 6}
                />
              </div>

              {mfaError && (
                <p
                  id="mfa-error"
                  role="alert"
                  aria-live="assertive"
                  className="text-center text-sm text-red-600"
                >
                  {mfaError}
                </p>
              )}

              <Button
                type="submit"
                className="w-full bg-[#2857B8] hover:bg-[#2857B8]/90"
                disabled={
                  isMfaLoading || (useRecoveryCode ? mfaCode.trim().length === 0 : mfaCode.length !== 6)
                }
              >
                {isMfaLoading ? t("auth.signingIn") : t("auth.twoFactor.mfaVerifyButton")}
              </Button>

              <button
                type="button"
                className="w-full text-center text-sm text-[#2857B8] hover:underline"
                onClick={() => {
                  setUseRecoveryCode((v) => !v);
                  setMfaCode("");
                  setMfaError("");
                }}
              >
                {useRecoveryCode
                  ? t("auth.twoFactor.useAuthenticatorCode")
                  : t("auth.twoFactor.useRecoveryCode")}
              </button>
            </form>
          ) : (
            <>
              <form className="space-y-4" onSubmit={handleLogin}>
                <div className="space-y-2">
                  <Label htmlFor="email">{t("auth.emailOrUsername")}</Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? "login-error" : undefined}
                    placeholder={t("auth.emailPlaceholder")}
                    required
                    value={email}
                    onChange={(e) => { setEmail(e.target.value); setError(""); }}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="password">{t("auth.password")}</Label>
                  <Input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? "login-error" : undefined}
                    placeholder={t("auth.passwordPlaceholder")}
                    required
                    value={password}
                    onChange={(e) => { setPassword(e.target.value); setError(""); }}
                  />
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <Checkbox id="remember" aria-labelledby="remember-label" />
                    <label
                      id="remember-label"
                      htmlFor="remember"
                      className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                    >
                      {t("auth.rememberMe")}
                    </label>
                  </div>
                  <Link
                    href="/forgot-password"
                    className="text-sm text-[#2857B8] hover:underline"
                  >
                    {t("auth.forgotPassword")}
                  </Link>
                </div>

                <Button
                  type="submit"
                  className="w-full bg-[#2857B8] hover:bg-[#2857B8]/90"
                  disabled={isLoading}
                >
                  {isLoading ? t("auth.signingIn") : t("auth.loginButton")}
                </Button>

                {error && (
                  <p
                    id="login-error"
                    role="alert"
                    aria-live="assertive"
                    className="text-center text-sm text-red-600"
                  >
                    {error}
                  </p>
                )}
              </form>

              <div className="relative my-4">
                <div className="absolute inset-0 flex items-center">
                  <Separator />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-white dark:bg-[#0a0a0a] px-2 text-muted-foreground dark:text-gray-400">
                    {t("auth.or")}
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                <Button type="button" variant="outline" className="w-full">
                  <svg className="mr-2 h-4 w-4" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                  </svg>
                  {t("auth.loginWithGoogle")}
                </Button>

                <Button
                  variant="outline"
                  className="w-full bg-black text-white"
                  onClick={handleConnect}
                >
                  <Wallet className="mr-2 h-4 w-4" />
                  {t("auth.loginWithWallet")}
                </Button>
              </div>

              <div className="text-center text-sm">
                {t("auth.dontHaveAccount")}{" "}
                <Link href="/register" className="text-[#2857B8] hover:underline">
                  {t("auth.registerHere")}
                </Link>
              </div>
            </>
          )}
        </div>
      </div>

      <Illustration />

      <MainWalletSelectionModal
        isOpen={isMainModalOpen}
        onClose={closeMainModal}
        onWalletTypeSelected={handleWalletTypeSelected}
      />
      <WalletSelectionModal
        isOpen={isStellarModalOpen}
        onClose={closeStellarModal}
        onWalletSelected={handleStellarWalletSelected}
      />
      <MetaMaskWalletModal
        isOpen={isMetaMaskModalOpen}
        onClose={closeMetaMaskModal}
        onWalletConnected={handleMetaMaskSelected}
      />
    </div>
  );
}
