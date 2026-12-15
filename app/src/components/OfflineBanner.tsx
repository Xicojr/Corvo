import { CloudOff, RefreshCw } from "lucide-react";

interface OfflineBannerProps {
  isOnline: boolean;
  pendingCount: number;
  syncing: boolean;
  onSyncNow: () => void;
}

export function OfflineBanner({
  isOnline,
  pendingCount,
  syncing,
  onSyncNow,
}: OfflineBannerProps) {
  if (isOnline && pendingCount === 0) {
    return null;
  }

  return (
    <div
      className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs ${
        !isOnline
          ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
          : "border-sky-500/40 bg-sky-500/10 text-sky-200"
      }`}
    >
      <div className="flex items-center gap-2">
        {!isOnline ? (
          <CloudOff className="h-4 w-4 shrink-0 text-amber-400" />
        ) : (
          <RefreshCw
            className={`h-4 w-4 shrink-0 text-sky-400 ${syncing ? "animate-spin" : ""}`}
          />
        )}
        <span>
          {!isOnline ? (
            <>
              <strong>Modo offline:</strong> exibindo dados salvos localmente.
              {pendingCount > 0 &&
                ` ${pendingCount} alteração(ões) na fila para sincronizar ao reconectar.`}
            </>
          ) : syncing ? (
            `Sincronizando ${pendingCount} alteração(ões) pendente(s)...`
          ) : (
            `${pendingCount} alteração(ões) salva(s) offline aguardando sincronização.`
          )}
        </span>
      </div>

      {isOnline && pendingCount > 0 && (
        <button
          type="button"
          onClick={onSyncNow}
          disabled={syncing}
          className="rounded-lg bg-sky-500/20 px-2.5 py-1 text-[11px] font-bold text-sky-200 hover:bg-sky-500/30 disabled:opacity-50"
        >
          {syncing ? "Sincronizando..." : "Sincronizar agora"}
        </button>
      )}
    </div>
  );
}
