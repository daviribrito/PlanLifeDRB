import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Block, Inline, ListBlock } from '../lib/produto-md';
import { ProdutoAnim } from './ProdutoAnim';

/**
 * Renderiza a árvore de lib/produto-md.ts como elementos React. Não existe caminho para HTML cru:
 * todo texto passa pelo React (escapado). Links: #âncora (rolagem suave controlada pela página),
 * /rota (router) e https (nova aba).
 */

export interface MdOptions {
  onAnchor: (id: string) => void;
  renderFlags?: () => ReactNode;
  renderAnim?: (name: string) => ReactNode;
}

export function Inlines({ nodes, opts }: { nodes: readonly Inline[]; opts: MdOptions }) {
  return (
    <>
      {nodes.map((n, i) => {
        switch (n.t) {
          case 'text':
            return n.v;
          case 'code':
            return <code key={i}>{n.v}</code>;
          case 'strong':
            return (
              <strong key={i}>
                <Inlines nodes={n.c} opts={opts} />
              </strong>
            );
          case 'em':
            return (
              <em key={i}>
                <Inlines nodes={n.c} opts={opts} />
              </em>
            );
          case 'link':
            if (n.href.startsWith('#')) {
              const id = n.href.slice(1);
              return (
                <a
                  key={i}
                  href={n.href}
                  onClick={(e) => {
                    e.preventDefault();
                    opts.onAnchor(id);
                  }}
                >
                  <Inlines nodes={n.c} opts={opts} />
                </a>
              );
            }
            if (n.href.startsWith('/')) {
              return (
                <Link key={i} to={n.href}>
                  <Inlines nodes={n.c} opts={opts} />
                </Link>
              );
            }
            return (
              <a key={i} href={n.href} target="_blank" rel="noreferrer noopener">
                <Inlines nodes={n.c} opts={opts} />
              </a>
            );
        }
      })}
    </>
  );
}

function List({ list, opts }: { list: ListBlock; opts: MdOptions }) {
  const Tag = list.ordered ? 'ol' : 'ul';
  return (
    <Tag className="pd-list">
      {list.items.map((it, i) => (
        <li key={i}>
          <Inlines nodes={it.inl} opts={opts} />
          {it.sub && <List list={it.sub} opts={opts} />}
        </li>
      ))}
    </Tag>
  );
}

export function Blocks({ blocks, opts, label }: { blocks: readonly Block[]; opts: MdOptions; label?: string }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.t) {
          case 'h': {
            const H = b.level === 1 ? 'h2' : b.level === 2 ? 'h2' : 'h3';
            return (
              <H key={i} id={b.id} className="pd-h3" tabIndex={-1}>
                <Inlines nodes={b.inl} opts={opts} />
              </H>
            );
          }
          case 'p':
            return (
              <p key={i} className="pd-p">
                <Inlines nodes={b.inl} opts={opts} />
              </p>
            );
          case 'list':
            return <List key={i} list={b} opts={opts} />;
          case 'table':
            return (
              // Rolagem horizontal só dentro da tabela, nunca na página (375px).
              <div key={i} className="pd-table" role="region" aria-label={label ? `Tabela: ${label}` : 'Tabela'} tabIndex={0}>
                <table>
                  {b.head && (
                    <thead>
                      <tr>
                        {b.head.map((c, j) => (
                          <th key={j} scope="col">
                            <Inlines nodes={c} opts={opts} />
                          </th>
                        ))}
                      </tr>
                    </thead>
                  )}
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j}>
                        {r.map((c, k) =>
                          !b.head && k === 0 ? (
                            <th key={k} scope="row">
                              <Inlines nodes={c} opts={opts} />
                            </th>
                          ) : (
                            <td key={k}>
                              <Inlines nodes={c} opts={opts} />
                            </td>
                          ),
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case 'anim':
            return <Fragment key={i}>{opts.renderAnim ? opts.renderAnim(b.name) : <ProdutoAnim name={b.name} />}</Fragment>;
          case 'flags':
            return <Fragment key={i}>{opts.renderFlags?.() ?? null}</Fragment>;
          case 'hr':
            return <hr key={i} className="pd-hr" />;
        }
      })}
    </>
  );
}
