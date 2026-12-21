# ADR 0011 — Várias IAs no assistente, escolha automática e conversa por voz

- **Data:** 2026-12-21
- **Status:** aceito (pedido do dono em 2026-12-21), aguardando QA na homologação
- **Depende de:** ADR 0005 (feature flag `assistente_ia`), ADR 0007 (schema por ambiente)

## Contexto

- O assistente aceitava uma IA por vez (Gemini ou compatível com OpenAI), com a chave em `ai_settings`.
- O dono tem o Gemini gratuito e quer usá-lo nas tarefas simples ("amanhã às 10h, limpar a mesa"), deixando o
  Claude para o que pede mais raciocínio, sabendo na conversa qual IA foi usada e podendo trocar ("usa o Claude").
- Também quer falar com o assistente e ouvir a resposta.

## Decisão

1. **Uma conexão por IA** em `planlifedrb.ai_connections` (user_id + provider: `gemini`, `openai`, `anthropic`),
   com modelo, URL base e chave cifrada pela API (mesma cifra de antes). Só a service role acessa (RLS ligado,
   REVOKE ALL, sem política). A migration copia a conexão que existia em `ai_settings`.
2. **Claude** (`providers/anthropic.ts`) pelo SDK oficial `@anthropic-ai/sdk`, com o `fetch` injetado da API
   (testes roteirizados), 25 s por chamada e sem retentativas do SDK. Modelo padrão `claude-opus-5-5`; sem
   `temperature` (os modelos atuais recusam), esforço `medium`, blocos de pensamento devolvidos intactos no laço e
   desvio automático do servidor (`fallbacks: "default"`) nos modelos que aceitam.
3. **Escolha** (`ai.service.ts` → `choose`), nesta ordem: IA escolhida no painel da conversa → IA pedida pelo nome na
   mensagem ("usa o Claude", "muda pro Opus", "volta pro Gemini"; "cloud" conta, por causa da voz) → IA fixa em
   Ajustes (`ai_settings.routing`) → automático.
4. **Automático** (`router.ts` → `classify`): regras em português, sem chamar modelo (rápido e de graça). Simples =
   uma ação direta e curta (agenda, hábito, gasto, consulta). Complexo = planejamento, organizar vários itens,
   análise, simulação, ações encadeadas ou texto longo. Simples → `simple_provider` (padrão Gemini); complexo →
   `complex_provider` (padrão Claude).
5. **Transparência:** cada resposta traz `model` (IA, modelo, motivo e uma frase pronta), gravado em
   `ai_messages.provider/model/route_reason` e mostrado abaixo da resposta.
6. **Reserva:** se a IA escolhida não está conectada, ou falha com erro de provedor **antes de executar qualquer
   ação**, o automático tenta outra IA conectada e diz por quê. Depois de alguma ação, não repete em outra IA (o
   que duplicaria eventos): devolve o que foi feito e o erro.
7. **Voz no navegador** (`apps/web/src/lib/voice.ts`): reconhecimento de fala (Web Speech API, pt-BR) para ditar e
   síntese de fala para ler a resposta, começando por qual IA foi usada. Sem servidor, sem chave e sem custo; sem
   suporte no navegador, o microfone não aparece.

## Alternativas consideradas

- **Classificar com uma chamada ao Gemini antes de responder:** mais preciso, mas soma a latência de uma chamada a
  cada mensagem e gasta cota do plano gratuito. As regras cobrem os casos comuns e a pessoa troca em uma frase.
- **Transcrever áudio no servidor (Whisper, Gemini):** funciona em qualquer navegador, mas exige upload de áudio,
  outro custo e outro tempo de resposta. Fica como evolução se a voz do navegador não bastar.

## Consequências

- Migration nova `20261221000001_ai_multimodelo` (homologação e produção). 28 tabelas em `planlifedrb`.
- `PUT /api/ai/settings` mantém o formato antigo (provedor, modelo, chave) e ganha `routing`, `simpleProvider`,
  `complexProvider`; trocar de provedor não apaga mais a chave do anterior.
- No Chrome, o áudio ditado é processado pelo serviço de voz do Google; o guia avisa que a voz é a do navegador.
