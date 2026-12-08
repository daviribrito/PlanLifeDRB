import { RefreshCw, X } from 'lucide-react';
import { useState } from 'react';
import { useAppInfo } from '../lib/useAppInfo';
import '../styles/produto.css';

/** Aviso discreto quando a aba ficou para trás de um deploy (build do front ≠ build da API). */
export function UpdateBanner() {
  const { outdated, server } = useAppInfo();
  const [dismissed, setDismissed] = useState<string | null>(null);
  if (!outdated || !server || dismissed === server.build) return null;
  return (
    <div className="update-banner" role="status">
      <RefreshCw size={14} aria-hidden />
      <span>Nova versão disponível</span>
      <button type="button" className="btn primary sm" onClick={() => window.location.reload()}>
        Recarregar
      </button>
      <button type="button" className="icon-btn sm" aria-label="Dispensar aviso" onClick={() => setDismissed(server.build)}>
        <X size={14} />
      </button>
    </div>
  );
}
