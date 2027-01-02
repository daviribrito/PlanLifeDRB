import { lazy, type ReactNode, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { auth, onAuthChange } from './api/client';
import { queryClient, useApi } from './api/hooks';
import type { User } from './api/types';
import { AiAssistant } from './components/AiAssistant';
import { Dock } from './components/Dock';
import { DocsPageLoading, LazyBoundary } from './components/PageLoading';
import { Backdrop, TopBar } from './components/Shell';
import { Toaster } from './components/Toast';
import { UpdateBanner } from './components/UpdateBanner';
import { canViewCodeDocs, canViewDocs } from './lib/docs-access';
import { GOALS_LINK } from './lib/notification-link';
import { useFlag } from './lib/useAppInfo';
import { HomePage } from './pages/Home';
import { LoginPage } from './pages/Login';
import { RoutinePage } from './pages/Routine';
import { SettingsPage } from './pages/Settings';

// Páginas abertas sob demanda: saem do bundle inicial (o Cofre leva junto o `qrcode`).
const FinancePage = lazy(() => import('./pages/Finance').then((m) => ({ default: m.FinancePage })));
const HabitsPage = lazy(() => import('./pages/Habits').then((m) => ({ default: m.HabitsPage })));
const NotebookPage = lazy(() => import('./pages/Notebook').then((m) => ({ default: m.NotebookPage })));
const NotificationsPage = lazy(() => import('./pages/Notifications').then((m) => ({ default: m.NotificationsPage })));
const VaultPage = lazy(() => import('./pages/Vault').then((m) => ({ default: m.VaultPage })));
// Tela de autorização do conector (ADR 0010): só quem conecta um app abre.
const OAuthAuthorizePage = lazy(() => import('./pages/OAuthAuthorize').then((m) => ({ default: m.OAuthAuthorizePage })));

/** Página lazy: esqueleto com o título enquanto o chunk baixa; falha de carga vira aviso com "Recarregar". */
function LazyRoute({ title, children }: { title: string; children: ReactNode }) {
  return (
    <LazyBoundary>
      <Suspense fallback={<DocsPageLoading title={title} />}>{children}</Suspense>
    </LazyBoundary>
  );
}

// /version e /guide são carregadas sob demanda (BUG-QA-C3): o código e o conteúdo (docs/produto/*.md)
// ficam num chunk separado, pedido só depois do login. NÃO importe estas páginas de forma estática em
// nenhum outro lugar — o guarda do vite.config.ts falha o build se o .md voltar ao bundle inicial.
const VersionPage = lazy(() => import('./pages/Version').then((m) => ({ default: m.VersionPage })));
const GuidePage = lazy(() => import('./pages/Guide').then((m) => ({ default: m.GuidePage })));

const DOCS_TITLE = { version: 'Versão do sistema', guide: 'Guia de uso' } as const;

// /docfilescode: telas, campos e código atual. Chunk próprio, pedido só por quem tem docs_codigo (ADR 0008).
const DocFilesCodePage = lazy(() => import('./pages/DocFilesCode').then((m) => ({ default: m.DocFilesCodePage })));

/** Sem a permissão volta para o Início; a API também barra (/api/devdocs responde 403). */
function CodeDocsRoute({ children }: { children: ReactNode }) {
  const me = useApi<User>('/auth/me');
  const loading = <DocsPageLoading title="Código por tela" />;
  if (me.isLoading) return loading;
  if (!canViewCodeDocs(me.data)) return <Navigate to="/" replace />;
  return (
    <LazyBoundary>
      <Suspense fallback={loading}>{children}</Suspense>
    </LazyBoundary>
  );
}

/** /version e /guide: só logado (garantido acima) e, se um dia restringirmos, por `canViewDocs`. */
function DocsRoute({ page, children }: { page: 'version' | 'guide'; children: ReactNode }) {
  const me = useApi<User>('/auth/me');
  const loading = <DocsPageLoading title={DOCS_TITLE[page]} />;
  if (me.isLoading) return loading;
  if (!canViewDocs(page, me.data)) return <Navigate to="/" replace />;
  return (
    <LazyBoundary>
      <Suspense fallback={loading}>{children}</Suspense>
    </LazyBoundary>
  );
}

export function App() {
  const [token, setToken] = useState(auth.token);
  useEffect(
    () =>
      onAuthChange(() => {
        setToken(auth.token);
        if (!auth.token) {
          queryClient.cancelQueries().then(() => queryClient.clear());
        }
      }),
    [],
  );

  if (!token) {
    return (
      <>
        <LoginPage />
        <Toaster />
      </>
    );
  }
  return <AuthedApp />;
}

/** Primeiro item do Tab: pula marca, abas e dock e leva o foco ao <main> da página. */
function SkipLink() {
  return (
    <a
      href="#conteudo"
      className="skip-link"
      onClick={(e) => {
        const main = document.querySelector<HTMLElement>('main');
        if (!main) return;
        e.preventDefault();
        if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
        main.focus();
      }}
    >
      Pular para o conteúdo
    </a>
  );
}

function AuthedApp() {
  // Interruptor assistente_ia (decidido pela API): desligado, some o botão e o atalho Ctrl/⌘+K.
  const aiOn = useFlag('assistente_ia');
  return (
    <div className="app">
      <Backdrop />
      <SkipLink />
      <UpdateBanner />
      <TopBar />
      {/* Navegação antes do conteúdo na ordem do Tab (etapa 2); visualmente o dock continua fixo à esquerda/no rodapé. */}
      <Dock />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/rotina" element={<RoutinePage />} />
        <Route
          path="/habitos"
          element={
            <LazyRoute title="Hábitos">
              <HabitsPage />
            </LazyRoute>
          }
        />
        <Route
          path="/financas"
          element={
            <LazyRoute title="Finanças">
              <FinancePage />
            </LazyRoute>
          }
        />
        <Route
          path="/cofre"
          element={
            <LazyRoute title="Cofre">
              <VaultPage />
            </LazyRoute>
          }
        />
        <Route
          path="/caderno"
          element={
            <LazyRoute title="Caderno Preto">
              <NotebookPage />
            </LazyRoute>
          }
        />
        {/* avisos de meta antigos apontavam para /financas/metas/:id (BUG-005) */}
        <Route path="/financas/metas/*" element={<Navigate to={GOALS_LINK} replace />} />
        {/* link dos avisos `vault_security` (ADR 0006) */}
        <Route path="/vault" element={<Navigate to="/cofre" replace />} />
        <Route
          path="/notificacoes"
          element={
            <LazyRoute title="Avisos">
              <NotificationsPage />
            </LazyRoute>
          }
        />
        <Route path="/config" element={<SettingsPage />} />
        <Route
          path="/oauth/authorize"
          element={
            <LazyRoute title="Conectar app">
              <OAuthAuthorizePage />
            </LazyRoute>
          }
        />
        <Route
          path="/version"
          element={
            <DocsRoute page="version">
              <VersionPage />
            </DocsRoute>
          }
        />
        <Route
          path="/guide"
          element={
            <DocsRoute page="guide">
              <GuidePage />
            </DocsRoute>
          }
        />
        <Route
          path="/docfilescode"
          element={
            <CodeDocsRoute>
              <DocFilesCodePage />
            </CodeDocsRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {aiOn && <AiAssistant />}
      <Toaster />
    </div>
  );
}
