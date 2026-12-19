import { useState, type FormEvent } from "react";
import {
  browserSupportsWebAuthn,
  startAuthentication,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import { Fingerprint, KeyRound, ShieldCheck } from "lucide-react";

import { authApi } from "../services/api";

interface AuthGateProps {
  hasPasskeys: boolean;
  onAuthenticated: () => void;
}

export function AuthGate({ hasPasskeys, onAuthenticated }: AuthGateProps) {
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [biometricLoading, setBiometricLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canUseBiometrics = hasPasskeys && browserSupportsWebAuthn();

  const handleBiometricLogin = async () => {
    setBiometricLoading(true);
    setError(null);
    try {
      const options = await authApi.getPasskeyLoginOptions();
      const assertion = await startAuthentication({
        optionsJSON: options as unknown as PublicKeyCredentialRequestOptionsJSON,
      });
      await authApi.verifyPasskeyLogin(assertion);
      onAuthenticated();
    } catch (err) {
      if (err instanceof Error && err.name === "NotAllowedError") {
        setError("Autenticação biométrica cancelada.");
      } else {
        setError(
          err instanceof Error
            ? err.message
            : "Não foi possível entrar com biometria.",
        );
      }
    } finally {
      setBiometricLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim();
    if (!cleaned) {
      setError(
        useBackupCode
          ? "Informe um código de recuperação."
          : "Informe os 6 dígitos do Microsoft Authenticator.",
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await authApi.login(cleaned);
      setCode("");
      onAuthenticated();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível validar o código.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCodeChange = (raw: string) => {
    if (useBackupCode) {
      setCode(raw.toUpperCase().slice(0, 16));
      return;
    }
    const digits = raw.replace(/\D/g, "").slice(0, 6);
    setCode(digits);
  };

  const busy = submitting || biometricLoading;

  return (
    <div className="bg-cover flex min-h-screen items-center justify-center px-4 py-8 text-slate-100">
      <div className="bg-sheet w-full max-w-sm rounded-xl border border-slate-800 p-6 shadow-2xl">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="border-pine-500/40 bg-pine-600/25 text-sage-300 mb-3 flex h-11 w-11 items-center justify-center rounded-xl border">
            {useBackupCode ? (
              <KeyRound className="h-6 w-6" />
            ) : (
              <ShieldCheck className="h-6 w-6" />
            )}
          </div>
          <h1
            translate="no"
            className="text-xl font-bold tracking-tight text-slate-50"
          >
            Corvo
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            {useBackupCode
              ? "Digite um código de recuperação de uso único"
              : canUseBiometrics
                ? "Use sua biometria ou o código do Microsoft Authenticator"
                : "Digite o código de 6 dígitos do Microsoft Authenticator"}
          </p>
        </div>

        {canUseBiometrics && !useBackupCode && (
          <div className="mb-5">
            <button
              type="button"
              onClick={() => void handleBiometricLogin()}
              disabled={busy}
              className="bg-pine-500 hover:bg-pine-400 flex w-full items-center justify-center gap-2 rounded-lg py-3 text-sm font-semibold text-[#F4F8F6] transition-colors disabled:opacity-50"
            >
              <Fingerprint className="h-5 w-5" />
              {biometricLoading ? "Aguardando biometria…" : "Entrar com Biometria"}
            </button>

            <div className="my-4 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-800" />
              <span className="text-[11px] font-medium text-slate-500">
                ou código de 6 dígitos
              </span>
              <div className="h-px flex-1 bg-slate-800" />
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <input
              type="text"
              inputMode={useBackupCode ? "text" : "numeric"}
              autoComplete="one-time-code"
              autoFocus={!canUseBiometrics}
              value={code}
              onChange={(e) => handleCodeChange(e.target.value)}
              disabled={busy}
              placeholder={useBackupCode ? "XXXX-XXXX" : "000000"}
              aria-label={
                useBackupCode
                  ? "Código de recuperação"
                  : "Código do Authenticator"
              }
              spellCheck={false}
              className="focus:border-sage-400 w-full rounded-lg border border-slate-700 bg-slate-950 px-4 py-3 text-center font-mono text-2xl font-bold tracking-[0.3em] text-slate-100 tabular-nums placeholder:text-slate-600 focus:outline-none"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-center text-xs text-rose-300"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={
              busy ||
              (useBackupCode ? code.trim().length < 8 : code.length !== 6)
            }
            className="bg-pine-500 hover:bg-pine-400 w-full rounded-lg py-3 text-sm font-semibold text-[#F4F8F6] transition-colors disabled:opacity-40"
          >
            {submitting ? "Verificando…" : "Entrar"}
          </button>
        </form>

        <div className="mt-5 border-t border-slate-800/80 pt-4 text-center">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setUseBackupCode((prev) => !prev);
              setCode("");
              setError(null);
            }}
            className="hover:text-sage-300 text-xs font-medium text-slate-400 transition-colors"
          >
            {useBackupCode
              ? "Voltar para código do Microsoft Authenticator"
              : "Perdeu o celular? Usar código de recuperação"}
          </button>
        </div>
      </div>
    </div>
  );
}
