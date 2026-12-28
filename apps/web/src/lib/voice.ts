/**
 * Voz do assistente, toda no navegador (ADR 0011): reconhecimento de fala (Web Speech API) para ditar
 * o pedido e síntese de fala para ler a resposta. Não usa servidor nem chave: o áudio é tratado pelo
 * próprio navegador (no Chrome, pelo serviço de voz do Google). Sem suporte, o microfone some.
 */

interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}
export interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

function ctor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const canListen = () => !!ctor();
export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

/** Mensagens legíveis para os erros do reconhecimento. */
export function voiceError(code: string): string | null {
  if (code === 'no-speech' || code === 'aborted') return null; // silêncio ou cancelado: sem aviso
  if (code === 'not-allowed' || code === 'service-not-allowed') return 'Permita o uso do microfone no navegador para falar com o assistente.';
  if (code === 'audio-capture') return 'Nenhum microfone encontrado.';
  if (code === 'network') return 'O reconhecimento de voz precisa de internet.';
  return `Não consegui ouvir (${code}). Tente de novo.`;
}

/**
 * Escuta uma frase em português. onPartial recebe o texto enquanto a pessoa fala; onDone, o texto final
 * (vazio se nada foi dito). Devolve a função que para de ouvir.
 */
export function listen(opts: { onPartial: (text: string) => void; onDone: (text: string) => void; onError: (message: string) => void }): () => void {
  const C = ctor();
  if (!C) {
    opts.onError('Seu navegador não reconhece voz. Use o Chrome, o Edge ou o Safari.');
    return () => {};
  }
  const rec = new C();
  rec.lang = 'pt-BR';
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  let finalText = '';
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i]!;
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    opts.onPartial((finalText + interim).trim());
  };
  rec.onerror = (e) => {
    const msg = voiceError(e.error);
    if (msg) opts.onError(msg);
  };
  rec.onend = () => opts.onDone(finalText.trim());
  rec.start();
  return () => rec.stop();
}

/** Texto para ser lido em voz alta: sem marcação de Markdown nem endereços. */
export function speakable(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[(.*?)\]\(.*?\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[*_#>`|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Lê o texto em português (interrompe a leitura anterior). */
export function speak(text: string, onEnd?: () => void) {
  if (!canSpeak()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(speakable(text));
  u.lang = 'pt-BR';
  const voice = synth.getVoices().find((v) => v.lang.toLowerCase().startsWith('pt-br')) ?? synth.getVoices().find((v) => v.lang.toLowerCase().startsWith('pt'));
  if (voice) u.voice = voice;
  u.rate = 1.05;
  if (onEnd) u.onend = onEnd;
  synth.speak(u);
}

export function stopSpeaking() {
  if (canSpeak()) window.speechSynthesis.cancel();
}

/** Frase curta sobre a IA usada, para falar depois da resposta (sem o nome técnico do modelo). */
export function spokenModelNote(m: { providerName: string; auto?: boolean; reason?: string } | null): string {
  if (!m) return '';
  if (m.auto && m.reason) return `Usei o ${m.providerName} porque ${m.reason}.`;
  return `Respondi com o ${m.providerName}.`;
}
