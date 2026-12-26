import type { FastifyInstance } from 'fastify';
import type { Services } from '../../services.js';
import { type Release, requireFlag } from '../system/release.js';

type P = { id: string };

/** Prefixo: /api/ai */
export async function aiRoutes(app: FastifyInstance, { services, release }: { services: Services; release: Release }) {
  const ai = services.ai;

  // Configurações continuam acessíveis com a flag desligada (dados preservados).
  app.get('/providers', async () => ai.providers());
  app.get('/settings', async (req) => ai.getSettings(req.user.id));
  app.put('/settings', async (req) => ai.saveSettings(req.user.id, req.body));
  app.post('/settings/test', async (req) => ai.testConnection(req.user.id, req.body));
  app.delete('/connections/:provider', async (req) => ai.deleteConnection(req.user.id, (req.params as { provider: string }).provider));

  // Interruptor `assistente_ia` (ADR 0005 §6): desligado ⇒ chat e conversas respondem 404 FEATURE_DISABLED.
  await app.register(async (gated) => {
    gated.addHook('preHandler', requireFlag(release, 'assistente_ia'));
    gated.post('/chat', async (req) => ai.chat(req.user.id, req.body));
    // Perguntas de estudo da sessão do plano (fácil, média e difícil) e a correção das respostas.
    gated.post('/study-quiz', async (req) => ai.studyQuiz(req.user.id, req.body));
    gated.post('/study-quiz/grade', async (req) => ai.gradeStudyQuiz(req.user.id, req.body));
    gated.get('/conversations', async (req) => ai.listConversations(req.user.id));
    gated.get('/conversations/:id', async (req) => ai.getConversation(req.user.id, (req.params as P).id));
    gated.delete('/conversations/:id', async (req, reply) => {
      await ai.deleteConversation(req.user.id, (req.params as P).id);
      return reply.code(204).send();
    });
  });
}
