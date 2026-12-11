import { useState, type FormEvent } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";

import { authApi } from "../services/api";

interface AuthGateProps {
  onAuthenticated: () => void;
}

export function AuthGate({ onAuthenticated }: AuthGateProps) {
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-8 text-slate-100">
      <div className="w-full max-w-sm rounded-3xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-sky-500/30 bg-sky-500/15 text-sky-400">
            {useBackupCode ? (
              <KeyRound className="h-6 w-6" />
            ) : (
              <ShieldCheck className="h-6 w-6" />
            )}
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-50">
            Corvo
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            {useBackupCode
              ? "Digite um código de recuperação de uso único"
              : "Digite o código de 6 dígitos do Microsoft Authenticator"}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <input
              type="text"
              inputMode={useBackupCode ? "text" : "numeric"}
              autoComplete="one-time-code"
              autoFocus
              value={code}
              onChange={(e) => handleCodeChange(e.target.value)}
              disabled={submitting}
              placeholder={useBackupCode ? "XXXX-XXXX" : "000000"}
              aria-label={
                useBackupCode
                  ? "Código de recuperação"
                  : "Código do Authenticator"
              }
              className="w-full rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3.5 text-center font-mono text-2xl font-bold tracking-[0.3em] text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
            />
          </div>

          {error && (
            <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-center text-xs text-rose-300">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={
              submitting ||
              (useBackupCode ? code.trim().length < 8 : code.length !== 6)
            }
            className="w-full rounded-2xl bg-sky-500 py-3 text-sm font-bold text-slate-950 transition hover:bg-sky-400 disabled:opacity-40"
          >
            {submitting ? "Verificando..." : "Entrar"}
          </button>
        </form>

        <div className="mt-5 border-t border-slate-800/80 pt-4 text-center">
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setUseBackupCode((prev) => !prev);
              setCode("");
              setError(null);
            }}
            className="text-xs font-medium text-slate-400 transition hover:text-sky-300"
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
