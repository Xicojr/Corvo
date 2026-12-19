import { useEffect, useState } from "react";
import {
  browserSupportsWebAuthn,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
} from "@simplewebauthn/browser";
import { Fingerprint, LogOut, ShieldCheck, Trash2, X } from "lucide-react";

import { authApi, type PasskeyItem } from "../services/api";

interface SecurityModalProps {
  open: boolean;
  onClose: () => void;
  onLogoutAll: () => Promise<void>;
  onPasskeysChanged: (count: number) => void;
}

function defaultDeviceName(): string {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return "Celular Android";
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua)) return "iPad";
  if (/Linux/i.test(ua)) return "Computador Linux";
  if (/Windows/i.test(ua)) return "Computador Windows";
  if (/Mac/i.test(ua)) return "Mac";
  return "Meu dispositivo";
}

export function SecurityModal({
  open,
  onClose,
  onLogoutAll,
  onPasskeysChanged,
}: SecurityModalProps) {
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [deviceName, setDeviceName] = useState(defaultDeviceName);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const supportsBiometrics = browserSupportsWebAuthn();

  useEffect(() => {
    if (!open) {
      return;
    }
    setError(null);
    setSuccess(null);
    setLoading(true);
    authApi
      .listPasskeys()
      .then((items) => {
        setPasskeys(items);
        onPasskeysChanged(items.length);
      })
      .catch((err) => {
        setError(
          err instanceof Error
            ? err.message
            : "Erro ao carregar dispositivos cadastrados.",
        );
      })
      .finally(() => setLoading(false));
  }, [onPasskeysChanged, open]);

  if (!open) {
    return null;
  }

  const handleRegisterPasskey = async () => {
    setRegistering(true);
    setError(null);
    setSuccess(null);
    try {
      const options = await authApi.getPasskeyRegisterOptions();
      const credential = await startRegistration({
        optionsJSON: options as unknown as PublicKeyCredentialCreationOptionsJSON,
      });
      const created = await authApi.verifyPasskeyRegister(
        credential,
        deviceName.trim() || defaultDeviceName(),
      );
      const next = [created, ...passkeys];
      setPasskeys(next);
      onPasskeysChanged(next.length);
      setSuccess(`Biometria "${created.device_name}" ativada com sucesso!`);
    } catch (err) {
      if (err instanceof Error && err.name === "NotAllowedError") {
        setError("Cadastro biométrico cancelado no dispositivo.");
      } else if (err instanceof Error && err.name === "InvalidStateError") {
        setError("Este dispositivo já possui uma biometria cadastrada.");
      } else {
        setError(
          err instanceof Error
            ? err.message
            : "Não foi possível ativar a biometria.",
        );
      }
    } finally {
      setRegistering(false);
    }
  };

  const handleDeletePasskey = async (item: PasskeyItem) => {
    setError(null);
    setSuccess(null);
    try {
      await authApi.deletePasskey(item.id);
      const next = passkeys.filter((p) => p.id !== item.id);
      setPasskeys(next);
      onPasskeysChanged(next.length);
      setSuccess(`Biometria "${item.device_name}" removida.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao remover biometria.",
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="security-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-slate-800 bg-slate-900 p-5 shadow-2xl sm:rounded-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
            <h2
              id="security-modal-title"
              className="text-lg font-bold text-slate-100"
            >
              Segurança e Biometria
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="flex items-center gap-2">
              <Fingerprint className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Ativar biometria neste dispositivo
              </h3>
            </div>
            <p className="text-xs text-slate-400">
              Entre no Corvo com sua digital ou Face ID sem precisar abrir o
              Microsoft Authenticator.
            </p>

            {supportsBiometrics ? (
              <div className="space-y-2.5">
                <input
                  type="text"
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  disabled={registering}
                  placeholder="Nome do dispositivo (ex.: Meu Celular)"
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleRegisterPasskey()}
                  disabled={registering}
                  className="bg-pine-500 hover:bg-pine-400 flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-semibold text-[#F4F8F6] transition-colors disabled:opacity-50"
                >
                  <Fingerprint className="h-4 w-4" />
                  {registering
                    ? "Confirmando biometria..."
                    : "Ativar biometria agora"}
                </button>
              </div>
            ) : (
              <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                Este navegador não suporta Passkeys/WebAuthn.
              </p>
            )}
          </div>

          {error && (
            <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </p>
          )}
          {success && (
            <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
              {success}
            </p>
          )}

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Dispositivos com biometria ({passkeys.length})
            </h3>
            {loading ? (
              <p className="py-3 text-center text-xs text-slate-500">
                Carregando...
              </p>
            ) : passkeys.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-800 py-4 text-center text-xs text-slate-500">
                Nenhuma biometria cadastrada ainda.
              </p>
            ) : (
              <ul className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-950/60">
                {passkeys.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-100">
                        {item.device_name}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        Cadastrado em{" "}
                        {new Date(item.created_at).toLocaleDateString("pt-BR")}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeletePasskey(item)}
                      aria-label={`Remover ${item.device_name}`}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="border-t border-slate-800 pt-3">
            <button
              type="button"
              onClick={() => void onLogoutAll()}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 py-2.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sair de todos os dispositivos
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
