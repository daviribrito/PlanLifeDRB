import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FLAG_KEYS } from './flags';
import { HOME_WIDGET_MAX_SPAN } from './home-layout';
import { HOME_WIDGETS } from './home-widgets';
import { animKind } from './produto-anim';
import { findForbidden } from './produto-guard';
import {
  type Block,
  allIds,
  applyFlagBlocks,
  buildDoc,
  fillPlaceholders,
  formatBuiltAt,
  internalLinks,
  parseInline,
  processComments,
  safeHref,
  slugify,
  splitByH3,
} from './produto-md';

const read = (name: string) => readFileSync(new URL(`../../../../docs/produto/${name}`, import.meta.url), 'utf8');
const VERSION_MD = read('version.md');
const GUIA_MD = read('guia.md');
const VALUES = { version: '0.1.1', build: '20261201T1430Z.3f9a1c2', channel: 'beta', date: '1 de dezembro de 2026 11:30' };
const allOn = Object.fromEntries(FLAG_KEYS.map((k) => [k, true]));
const allOff = Object.fromEntries(FLAG_KEYS.map((k) => [k, false]));

/** Todo texto visível do documento (inclui títulos e células). */
function docText(doc: ReturnType<typeof buildDoc>): string {
  return JSON.stringify(doc);
}

describe('placeholders', () => {
  it('substitui version/build/channel/date e remove desconhecidos; {{flags}} vira bloco', () => {
    const out = fillPlaceholders('v{{version}} b{{ build }} c{{channel}} d{{date}} x{{nada}}\n{{flags}}\n', VALUES);
    expect(out).toContain('v0.1.1 b20261201T1430Z.3f9a1c2 cbeta d1 de dezembro de 2026 11:30 x');
    expect(out).not.toContain('{{');
    const doc = buildDoc('# T\n\n{{flags}}\n', VALUES, {});
    expect(doc.intro).toEqual([{ t: 'flags' }]);
  });

  it('nenhum {{ sobra nas páginas reais', () => {
    for (const md of [VERSION_MD, GUIA_MD]) {
      for (const flags of [allOn, allOff]) expect(docText(buildDoc(md, VALUES, flags))).not.toContain('{{');
    }
    const v = docText(buildDoc(VERSION_MD, VALUES, allOn));
    expect(v).toContain('0.1.1');
    expect(v).toContain('20261201T1430Z.3f9a1c2');
  });
});

describe('marcadores de flag', () => {
  const md = 'a\n<!-- flag: assistente_ia -->\nsó com IA\n<!-- /flag -->\nb\n<!-- flag: inexistente -->nunca<!-- /flag -->';
  it('mostra o trecho com a flag ligada e esconde com ela desligada (desconhecida = escondida)', () => {
    expect(applyFlagBlocks(md, { assistente_ia: true })).toContain('só com IA');
    expect(applyFlagBlocks(md, { assistente_ia: false })).not.toContain('só com IA');
    expect(applyFlagBlocks(md, { assistente_ia: true })).not.toContain('nunca');
  });

  it('guia: "Personalizar o Início" e a pergunta de outra máquina dependem de inicio_layout_personalizavel', () => {
    const on = buildDoc(GUIA_MD, VALUES, { ...allOff, inicio_layout_personalizavel: true });
    const off = buildDoc(GUIA_MD, VALUES, allOff);
    expect(allIds(on).has('personalizar-o-inicio')).toBe(true);
    expect(allIds(off).has('personalizar-o-inicio')).toBe(false);
    const faqOn = splitByH3(on.sections.find((s) => s.id === 'faq')!.blocks).items.map((i) => i.question);
    const faqOff = splitByH3(off.sections.find((s) => s.id === 'faq')!.blocks).items.map((i) => i.question);
    expect(faqOn.some((q) => q.startsWith('Arrumei o Início'))).toBe(true);
    expect(faqOff.some((q) => q.startsWith('Arrumei o Início'))).toBe(false);
    expect(faqOn.length).toBe(faqOff.length + 1);
  });

  it('`flag: !x` mostra o trecho só com a flag desligada; desconhecida/sem estado esconde os dois lados', () => {
    const neg = 'a<!-- flag: !assistente_ia -->sem IA<!-- /flag -->b<!-- flag: !inexistente -->nunca<!-- /flag -->';
    expect(applyFlagBlocks(neg, { assistente_ia: false })).toBe('asem IAb');
    expect(applyFlagBlocks(neg, { assistente_ia: true })).toBe('ab');
    expect(applyFlagBlocks(neg, {})).toBe('ab');
  });

  it('marcador sozinho numa linha some com a linha: não quebra tabela nem deixa linha em branco', () => {
    const md = '| A | B |\n|---|---|\n<!-- flag: assistente_ia -->\n| ia | 1 |\n<!-- /flag -->\n<!-- flag: !assistente_ia -->\n| sem | 2 |\n<!-- /flag -->\n| fim | 3 |\n';
    expect(applyFlagBlocks(md, { assistente_ia: true })).toBe('| A | B |\n|---|---|\n| ia | 1 |\n| fim | 3 |\n');
    expect(applyFlagBlocks(md, { assistente_ia: false })).toBe('| A | B |\n|---|---|\n| sem | 2 |\n| fim | 3 |\n');
    const rows = (flags: Record<string, boolean>) => {
      const t = buildDoc(md, VALUES, flags).intro;
      expect(t).toHaveLength(1);
      return (t[0] as Extract<Block, { t: 'table' }>).rows.length;
    };
    expect(rows({ assistente_ia: true })).toBe(2);
    expect(rows({ assistente_ia: false })).toBe(2);
    // Marcador no meio do texto continua funcionando (parágrafo não é cortado).
    expect(applyFlagBlocks('x<!-- flag: assistente_ia -->, y<!-- /flag -->.\nz', { assistente_ia: false })).toBe('x.\nz');
  });

  describe('guia com o assistente desligado (BUG-QA-C2)', () => {
    const on = buildDoc(GUIA_MD, VALUES, { ...allOn, assistente_ia: true });
    const off = buildDoc(GUIA_MD, VALUES, { ...allOn, assistente_ia: false });
    const faq = (d: typeof on) => splitByH3(d.sections.find((s) => s.id === 'faq')!.blocks).items.map((i) => i.question);

    it('some a seção "Assistente de IA", o atalho Ctrl/⌘ + K e o botão colorido', () => {
      expect(on.sections.some((s) => s.id === 'assistente-de-ia')).toBe(true);
      expect(off.sections.some((s) => s.id === 'assistente-de-ia')).toBe(false);
      const text = docText(off);
      expect(text).not.toMatch(/Ctrl|⌘|botão redondo colorido|botão colorido|ao Assistente/);
      // Nenhuma menção ao assistente, nem no item de Ajustes (a tela esconde a seção com a flag desligada).
      expect(JSON.stringify(off)).not.toMatch(/assistente/i);
      expect(JSON.stringify(on.sections.find((s) => s.id === 'ajustes'))).toMatch(/Assistente de IA/);
      expect(docText(on)).toMatch(/Ctrl \+ K/);
    });

    it('some o FAQ do assistente e entra o texto alternativo', () => {
      // 4 perguntas do assistente + 1 das perguntas da IA no dia de estudo (quiz do plano)
      expect(faq(on).filter((q) => /assistente/i.test(q))).toHaveLength(5);
      expect(faq(off).filter((q) => /assistente/i.test(q))).toHaveLength(0);
      expect(faq(off).length).toBe(faq(on).length - 5);
      const atalhos = (d: typeof on) => d.sections.find((s) => s.id === 'atalhos')!.blocks.find((b) => b.t === 'table') as Extract<Block, { t: 'table' }>;
      expect(atalhos(off).rows.map((r) => JSON.stringify(r))).toEqual(expect.arrayContaining([expect.stringContaining('Fecha a janela aberta')]));
      expect(atalhos(off).rows).toHaveLength(atalhos(on).rows.length - 3);
      // Etapa 3: a folha Registrar marca até 7 dias para trás pela tela; o atalho pelo assistente só aparece com a flag.
      expect(docText(off)).toContain('Sim, até 7 dias para trás');
      expect(docText(on)).toContain('Também dá para pedir ao assistente');
      expect(docText(off)).not.toContain('Também dá para pedir ao assistente');
    });

    it('links internos continuam válidos com a flag desligada (nenhum aponta para a seção escondida)', () => {
      const ids = allIds(off);
      for (const id of internalLinks(off)) expect(ids.has(id), `#${id}`).toBe(true);
    });
  });

  it('Cofre: rótulos iguais aos da tela ("Mostrar senha", "Copiar senha"); nada de "revelar"', () => {
    const text = docText(buildDoc(GUIA_MD, VALUES, allOn));
    expect(text).toContain('Mostrar senha');
    expect(text).toContain('Copiar senha');
    expect(text).not.toMatch(/revelar/i);
    const vault = readFileSync(new URL('../pages/Vault.tsx', import.meta.url), 'utf8');
    expect(vault).toContain("'Mostrar senha'");
    expect(vault).toContain('aria-label="Copiar senha"');
  });

  it('Personalizar o Início: não promete "1 até 4" para todo cartão (há mínimos por cartão — BUG-QA-C1)', () => {
    const text = docText(buildDoc(GUIA_MD, VALUES, allOn));
    expect(text).not.toMatch(/de 1 até 4/);
    expect(text).toMatch(/tamanho mínimo/);
    expect(text).toContain(`até ${HOME_WIDGET_MAX_SPAN} colunas`);
    expect(Object.values(HOME_WIDGETS).some((w) => w.min.w > 1 || w.min.h > 1)).toBe(true);
  });
});

describe('comentários e HTML cru', () => {
  it('anchor define o id do título; anim vira bloco; outros comentários somem (inclusive aninhados)', () => {
    const doc = buildDoc('<!-- cabeçalho "<!-- anim: exemplo -->" fim -->\n# Título\n\n## Rotina / Agenda\n<!-- anchor: rotina -->\n\n<!-- anim: sino balançando -->\n\ntexto <!-- oculto --> visível', VALUES, {});
    expect(doc.title).toBe('Título');
    expect(doc.sections[0]!.id).toBe('rotina');
    expect(doc.sections[0]!.blocks).toEqual<Block[]>([
      { t: 'anim', name: 'sino balançando' },
      { t: 'p', inl: [{ t: 'text', v: 'texto  visível' }] },
    ]);
    expect(docText(doc)).not.toMatch(/cabeçalho|oculto|exemplo|<!--|-->/);
  });

  it('comentário sem fechamento não vaza', () => {
    expect(processComments('a <!-- sem fim\nmais')).toBe('a ');
  });

  it('HTML cru do Markdown fica como texto (nunca vira elemento)', () => {
    const inl = parseInline('<script>alert(1)</script> <img src=x onerror=alert(1)>');
    expect(inl).toEqual([{ t: 'text', v: '<script>alert(1)</script> <img src=x onerror=alert(1)>' }]);
  });

  it('cabeçalhos dos .md reais não vazam texto de instrução', () => {
    expect(docText(buildDoc(GUIA_MD, VALUES, allOn))).not.toMatch(/Convenções para quem implementa|sugestão de animação|<!--|-->/);
    expect(docText(buildDoc(VERSION_MD, VALUES, allOn))).not.toMatch(/Importado no build|Regras \(ADR|<!--|-->/);
  });
});

describe('inline', () => {
  it('negrito, itálico, código e links seguros', () => {
    expect(parseInline('**Ctrl + K** e *dock* com `x` e [ir](#faq)')).toEqual([
      { t: 'strong', c: [{ t: 'text', v: 'Ctrl + K' }] },
      { t: 'text', v: ' e ' },
      { t: 'em', c: [{ t: 'text', v: 'dock' }] },
      { t: 'text', v: ' com ' },
      { t: 'code', v: 'x' },
      { t: 'text', v: ' e ' },
      { t: 'link', href: '#faq', c: [{ t: 'text', v: 'ir' }] },
    ]);
  });

  it('link perigoso vira texto', () => {
    expect(parseInline('[clique](javascript:alert(1))')).toEqual([{ t: 'text', v: 'clique' }, { t: 'text', v: ')' }]);
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref('//evil.com')).toBeNull();
    expect(safeHref('http://inseguro.com')).toBeNull();
    expect(safeHref('#ok')).toBe('#ok');
    expect(safeHref('/guide')).toBe('/guide');
    expect(safeHref('https://exemplo.com/x')).toBe('https://exemplo.com/x');
  });
});

describe('estrutura, âncoras e índice', () => {
  it('slug estável sem acento', () => {
    expect(slugify('Por que o Cofre trancou sozinho?')).toBe('por-que-o-cofre-trancou-sozinho');
    expect(slugify('Como funciona a meta semanal em porcentagem?')).toBe('como-funciona-a-meta-semanal-em-porcentagem');
  });

  it('guia: seções do índice com as âncoras declaradas e links internos válidos', () => {
    const doc = buildDoc(GUIA_MD, VALUES, allOn);
    expect(doc.title).toBe('Guia de uso');
    expect(doc.sections.map((s) => s.id)).toEqual([
      'primeiros-passos',
      'atalhos',
      'inicio',
      'rotina',
      'habitos',
      'financas',
      'cofre',
      'avisos',
      'assistente-de-ia',
      'ajustes',
      'faq',
    ]);
    const ids = allIds(doc);
    for (const id of ['assistente-de-ia', 'por-que-o-cofre-trancou-sozinho', 'como-funciona-a-meta-semanal-em-porcentagem']) expect(ids.has(id), id).toBe(true);
    const links = internalLinks(doc);
    expect(links.length).toBeGreaterThanOrEqual(3);
    for (const l of links) expect(ids.has(l), `#${l}`).toBe(true);
  });

  it('FAQ: cada ### vira item com busca sem acento', () => {
    const faq = buildDoc(GUIA_MD, VALUES, allOn).sections.find((s) => s.id === 'faq')!;
    const { items } = splitByH3(faq.blocks);
    expect(items.length).toBeGreaterThan(15);
    const cofre = items.find((i) => i.id === 'por-que-o-cofre-trancou-sozinho')!;
    expect(cofre.blocks.some((b) => b.t === 'list')).toBe(true);
    expect(cofre.search).toContain('10 minutos sem uso');
    expect(items.find((i) => i.search.includes('palavra mestre'))).toBeTruthy();
  });

  it('tabelas e listas aninhadas', () => {
    const doc = buildDoc('# T\n\n| | |\n|---|---|\n| **A** | `1` |\n\n| H1 | H2 |\n|---|---|\n| a | b |\n\n1. um\n   continua\n2. dois:\n   - sub\n', VALUES, {});
    const [t1, t2, list] = doc.intro;
    expect(t1).toMatchObject({ t: 'table', head: null, rows: [[[{ t: 'strong' }], [{ t: 'code', v: '1' }]]] });
    expect(t2).toMatchObject({ t: 'table', head: [[{ v: 'H1' }], [{ v: 'H2' }]] });
    expect(list).toMatchObject({ t: 'list', ordered: true, items: [{ inl: [{ v: 'um continua' }] }, { inl: [{ v: 'dois:' }], sub: { ordered: false, items: [{ inl: [{ v: 'sub' }] }] } }] });
  });

  it('version: seções esperadas e bloco de flags', () => {
    const doc = buildDoc(VERSION_MD, VALUES, allOn);
    expect(doc.title).toBe('Versão do sistema');
    expect(doc.sections.map((s) => s.title)).toEqual(['Novidades desta versão', 'Arquitetura de produção', 'Módulos', 'Rotas da API', 'Onde mexer', 'Feature flags', 'Segurança']);
    expect(doc.sections.find((s) => s.title === 'Feature flags')!.blocks.some((b) => b.t === 'flags')).toBe(true);
  });

  it('formata builtAt em pt-BR', () => {
    expect(formatBuiltAt('2026-12-01T14:30:00.000Z', 'UTC')).toMatch(/1 de dezembro de 2026.*14:30/);
    expect(formatBuiltAt('lixo')).toBe('—');
  });
});

describe('animações', () => {
  it('todo marcador anim dos .md reais tem ilustração', () => {
    const anims: string[] = [];
    const walk = (bs: readonly Block[]) => bs.forEach((b) => b.t === 'anim' && anims.push(b.name));
    for (const md of [VERSION_MD, GUIA_MD]) {
      const doc = buildDoc(md, VALUES, allOn);
      walk(doc.intro);
      doc.sections.forEach((s) => walk(s.blocks));
    }
    expect(anims.length).toBeGreaterThanOrEqual(13);
    for (const a of anims) expect(animKind(a), a).not.toBeNull();
    expect(animKind('selo de versão com leve brilho')).toBe('selo');
    expect(animKind('dock — destacar cada item')).toBe('dock');
    expect(animKind('ilustração de abertura com os cinco ícones do dock')).toBe('abertura');
    expect(animKind('algo sem par')).toBeNull();
  });
});

describe('guarda de build do version.md', () => {
  it('o version.md atual passa', () => {
    expect(findForbidden(VERSION_MD)).toEqual([]);
  });

  it.each([
    ['Abra http://localhost:5173', 'endereço local'],
    ['API em 127.0.0.1', 'endereço local'],
    ['servidor na porta :3333', 'porta local'],
    ['rode npm run dev', 'comando'],
    ['use .\\dev.ps1', 'comando'],
    ['$env:PATH = x', 'comando'],
    ['pasta C:\\Users\\fulano', 'caminho de máquina'],
    ['copie o .env.example', 'arquivo de ambiente'],
    ['defina APP_SECRET', 'variável de ambiente ou segredo'],
    ['SUPABASE_SERVICE_ROLE_KEY no painel', 'variável de ambiente ou segredo'],
    ['VITE_API_URL aponta', 'variável de ambiente ou segredo'],
    ['FEATURE_FLAGS=assistente_ia=off', 'variável de ambiente ou segredo'],
    ['a chave service_role', 'variável de ambiente ou segredo'],
  ])('reprova "%s" (%s) com número da linha', (text, rule) => {
    const v = findForbidden(`# ok\n\n${text}\n`);
    expect(v.some((x) => x.rule === rule && x.line === 3), JSON.stringify(v)).toBe(true);
  });

  it('não reprova texto comum (horas, versões, nomes de produto)', () => {
    expect(findForbidden('Às 14:30, versão 0.1.1+20261201T1430Z.3f9a1c2 na Vercel com Supabase Auth e Node. Layout 1:A0B5.')).toEqual([]);
  });
});
