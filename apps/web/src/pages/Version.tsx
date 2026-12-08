import { FolderTree, Info, LayoutGrid, type LucideIcon, Network, Newspaper, RefreshCw, Route, ShieldCheck, ToggleRight } from 'lucide-react';
import { useMemo } from 'react';
import VERSION_MD from '../../../../docs/produto/version.md?raw';
import { tile } from '../components/icons';
import { Blocks, type MdOptions } from '../components/Markdown';
import { ProdutoAnim, Reveal } from '../components/ProdutoAnim';
import { PageHeader } from '../components/PageHeader';
import { PdSection, Toc, useAnchorNav } from '../components/ProdutoLayout';
import { FLAG_KEYS, FLAGS, TIPO_LABEL, type FlagState } from '../lib/flags';
import { animKind } from '../lib/produto-anim';
import { buildDoc, formatBuiltAt } from '../lib/produto-md';
import { type AppInfo, useAppInfo } from '../lib/useAppInfo';
import '../styles/produto.css';

const SECTION_ICON: Record<string, [LucideIcon, string]> = {
  resumo: [Info, 'var(--tint)'],
  'novidades-desta-versao': [Newspaper, 'var(--c-pink)'],
  'arquitetura-de-producao': [Network, 'var(--c-recurring-ring)'],
  modulos: [LayoutGrid, 'var(--c-routine)'],
  'rotas-da-api': [Route, 'var(--c-finance-ring)'],
  'onde-mexer': [FolderTree, 'var(--c-vault-ring)'],
  'feature-flags': [ToggleRight, 'var(--c-habits-ring)'],
  seguranca: [ShieldCheck, 'var(--label-2)'],
};

function sectionIcon(map: Record<string, [LucideIcon, string]>, id: string) {
  const entry = map[id];
  if (!entry) return null;
  const [Icon, color] = entry;
  return (
    <span className="icon-tile" style={tile(color)}>
      <Icon size={16} />
    </span>
  );
}

/** Página /version: detalhes técnicos da versão em produção (docs/produto/version.md). */
export function VersionPage() {
  const { server, front, flags, outdated } = useAppInfo();
  const info: AppInfo = server ?? front;
  const doc = useMemo(
    () => buildDoc(VERSION_MD, { version: info.version, build: info.build, channel: info.channel, date: formatBuiltAt(info.builtAt) }, flags ?? {}),
    [info.version, info.build, info.channel, info.builtAt, flags],
  );
  const go = useAnchorNav();
  const opts: MdOptions = {
    onAnchor: go,
    renderFlags: () => <FlagsTable flags={flags} />,
    renderAnim: (name) => (animKind(name) === 'selo' ? <VersionSeal info={info} front={front} outdated={outdated} /> : <ProdutoAnim name={name} />),
  };
  const toc = [{ id: 'resumo', title: 'Resumo' }, ...doc.sections.map((s) => ({ id: s.id, title: s.title }))];

  return (
    <main className="page pd-page">
      <PageHeader
        title={doc.title || 'Versão do sistema'}
        sub={
          <>
            PlanLifeDRB <span className="num">{info.version}</span> · canal {info.channel}
          </>
        }
      />
      <div className="pd-layout">
        <Toc entries={toc} onGo={go} />
        <div className="pd-content">
          <PdSection id="resumo" title="Resumo" icon={sectionIcon(SECTION_ICON, 'resumo')} className="pd-hero">
            <Blocks blocks={doc.intro} opts={opts} label="Resumo" />
          </PdSection>
          {doc.sections.map((s) => (
            <PdSection key={s.id} id={s.id} title={s.title} icon={sectionIcon(SECTION_ICON, s.id)}>
              <Blocks blocks={s.blocks} opts={opts} label={s.title} />
            </PdSection>
          ))}
        </div>
      </div>
    </main>
  );
}

/** Selo da versão com brilho ao carregar; mostra o aviso de nova versão quando a aba ficou para trás. */
function VersionSeal({ info, front, outdated }: { info: AppInfo; front: AppInfo; outdated: boolean }) {
  return (
    <Reveal kind="selo">
      <div className="pd-seal">
        <span className="pd-seal-badge">
          <small>versão</small>
          <b className="num">{info.version}</b>
        </span>
        <span className="pd-seal-meta">
          <code>
            {info.version}+{info.build}
          </code>
          <span className="caption secondary">
            {info.channel === 'dev' ? 'Ambiente de desenvolvimento' : `Canal ${info.channel}`}
            {front.build !== info.build && front.build !== 'dev' && ` · esta aba: ${front.build}`}
          </span>
        </span>
      </div>
      {outdated && (
        <div className="pd-outdated" role="status">
          <RefreshCw size={14} aria-hidden />
          <span>Nova versão disponível</span>
          <button type="button" className="btn primary sm" onClick={() => window.location.reload()}>
            Recarregar
          </button>
        </div>
      )}
    </Reveal>
  );
}

/** Tabela `{{flags}}`: chave, para que serve, estado atual (decidido pela API) e tipo. */
function FlagsTable({ flags }: { flags: FlagState | undefined }) {
  return (
    <div className="pd-table" role="region" aria-label="Tabela: estado das feature flags" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th scope="col">Flag</th>
            <th scope="col">Para que serve</th>
            <th scope="col">Estado</th>
            <th scope="col">Tipo</th>
          </tr>
        </thead>
        <tbody>
          {FLAG_KEYS.map((k) => {
            const on = flags?.[k];
            return (
              <tr key={k}>
                <th scope="row">
                  <code>{k}</code>
                </th>
                <td>{FLAGS[k].descricao}</td>
                <td>
                  {on === undefined ? (
                    <span className="pill">—</span>
                  ) : on ? (
                    <span className="pill green">Ligada</span>
                  ) : (
                    <span className="pill">Desligada</span>
                  )}
                </td>
                <td>{TIPO_LABEL[FLAGS[k].tipo]}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
