import { ZodError, type ZodType, type ZodTypeDef } from 'zod';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new AppError(400, 'BAD_REQUEST', message, details);
export const unauthorized = (message = 'Não autenticado') => new AppError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'Acesso negado') => new AppError(403, 'FORBIDDEN', message);
export const notFound = (what = 'Recurso') => new AppError(404, 'NOT_FOUND', `${what} não encontrado`);
export const conflict = (message: string) => new AppError(409, 'CONFLICT', message);
/** Rota protegida por feature flag desligada (ADR 0005 §5): responde como se não existisse. */
export const featureDisabled = () => new AppError(404, 'FEATURE_DISABLED', 'Recurso desativado');
export const tooMany =(message: string) => new AppError(429, 'TOO_MANY_REQUESTS', message);

/** Valida `data` com um schema Zod e converte falhas em 400 padronizado. */
export function parse<O, I = O>(schema: ZodType<O, ZodTypeDef, I>, data: unknown): O {
  const result = schema.safeParse(data);
  if (!result.success) throw validationError(result.error);
  return result.data;
}

export function validationError(error: ZodError): AppError {
  return new AppError(
    400,
    'VALIDATION_ERROR',
    'Dados inválidos',
    error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
  );
}
