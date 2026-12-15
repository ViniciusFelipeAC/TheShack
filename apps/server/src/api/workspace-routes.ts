import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import { PreviewStatus, sameRecipe, Workspace, WorkspaceInput, WorkspacePatch } from '@shack/shared';
import type { Shack } from '../shack.ts';
import { type Env, ERRORS, IdParam, J } from './common.ts';

export function registerWorkspaceRoutes(api: OpenAPIHono<Env>, shack: Shack) {
  const { workspaces, previews } = shack;
  /** A prévia no ar deste projeto sai quando a receita muda ou o projeto sai da Oficina. */
  const stopPreviewOf = async (id: string, message: string) => {
    if (previews.status().workspaceId === id && previews.status().state !== 'stopped') await previews.stop(message);
  };

  api.openapi(createRoute({
    method: 'get', path: '/workspaces', tags: ['Workspaces'], summary: 'Pastas onde o etnaD pode trabalhar',
    responses: { 200: { ...J(z.array(Workspace)), description: 'Workspaces' }, 401: ERRORS[401] },
  }), (c) => c.json(workspaces.list(), 200));

  api.openapi(createRoute({
    method: 'post', path: '/workspaces', tags: ['Workspaces'], summary: 'Cadastra uma pasta de projeto',
    request: { body: J(WorkspaceInput) },
    responses: { 201: { ...J(Workspace), description: 'Workspace' }, 400: ERRORS[400], 401: ERRORS[401], 409: ERRORS[409] },
  }), (c) => c.json(workspaces.create(c.req.valid('json')), 201));

  api.openapi(createRoute({
    method: 'patch', path: '/workspaces/{id}', tags: ['Workspaces'], summary: 'Muda nome, comandos liberados, o uso de branch por tarefa ou a receita da prévia',
    request: { params: IdParam, body: J(WorkspacePatch) },
    responses: { 200: { ...J(Workspace), description: 'Workspace' }, 400: ERRORS[400], 401: ERRORS[401], 404: ERRORS[404], 409: ERRORS[409] },
  }), async (c) => {
    const { id } = c.req.valid('param');
    const before = workspaces.require(id).preview;
    const ws = workspaces.update(id, c.req.valid('json'));
    if (!sameRecipe(before, ws.preview)) await stopPreviewOf(id, 'A receita mudou. Suba de novo.');
    return c.json(ws, 200);
  });

  api.openapi(createRoute({
    method: 'delete', path: '/workspaces/{id}', tags: ['Workspaces'], summary: 'Remove o cadastro. A pasta em si não é apagada.',
    request: { params: IdParam },
    responses: { 200: { ...J(z.object({ deleted: z.boolean() })), description: 'Removido' }, 401: ERRORS[401], 404: ERRORS[404] },
  }), async (c) => {
    const { id } = c.req.valid('param');
    workspaces.delete(id);
    await stopPreviewOf(id, 'O projeto saiu da Oficina.');
    return c.json({ deleted: true }, 200);
  });

  /* ---------- prévia no PC ---------- */
  api.openapi(createRoute({
    method: 'get', path: '/preview', tags: ['Prévia'], summary: 'A prévia no ar, com o fim do log',
    responses: { 200: { ...J(PreviewStatus), description: 'Prévia' }, 401: ERRORS[401] },
  }), (c) => c.json(previews.status(), 200));

  api.openapi(createRoute({
    method: 'post', path: '/workspaces/{id}/preview', tags: ['Prévia'],
    summary: 'Sobe a prévia do projeto pela receita, ou renova o prazo se ela já está no ar. Fecha a prévia de outro projeto.',
    request: { params: IdParam },
    responses: { 200: { ...J(PreviewStatus), description: 'Prévia subindo, no ar ou com falha' }, 400: ERRORS[400], 401: ERRORS[401], 404: ERRORS[404] },
  }), async (c) => c.json(await previews.start(workspaces.require(c.req.valid('param').id)), 200));

  api.openapi(createRoute({
    method: 'delete', path: '/preview', tags: ['Prévia'], summary: 'Para a prévia e encerra o servidor dela',
    responses: { 200: { ...J(PreviewStatus), description: 'Prévia parada' }, 401: ERRORS[401] },
  }), async (c) => c.json(await previews.stop(), 200));
}
