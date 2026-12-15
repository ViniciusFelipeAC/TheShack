import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AgentInfo, Approval, PreviewStatus, Task } from '@shack/shared';
import {
  areaBadges, groupTasks, lastDelivery, latestProposal, latestReviews, offerable, parseArea, previewIsStale, recipeText, summarize, timeline, titleFrom, workshopLine,
} from '../src/workshop.ts';

const agent = (id: string, o: Partial<AgentInfo> = {}): AgentInfo => ({
  id, name: id, role: '', article: 'o', models: [], effort: 'low', settings: { model: null, effort: null }, chat: false, runner: 'code',
  workspace: 'required', status: 'idle', activity: null, currentTaskId: null, currentTaskKind: null, manifestError: null, appearance: {}, ...o,
});
const AGENTS = [
  agent('renfield', { name: 'Renfield', chat: true, runner: 'none', workspace: 'none' }),
  agent('etnad', { name: 'etnaD' }),
  agent('mina', { name: 'Mina', article: 'a', runner: 'text', workspace: 'optional' }),
  agent('harker', { name: 'Harker', runner: 'design', workspace: 'optional' }),
];

let n = 0;
const task = (o: Partial<Task>): Task => ({
  id: `t${++n}`, title: 'T', prompt: 'p', assignee: 'etnad', origin: { kind: 'user', deviceId: 'd' } as Task['origin'], status: 'done',
  priority: 'normal', workspaceId: 'ws1', parentId: null, reviewOf: null, sessionId: null, model: null, result: null, error: null, usage: null,
  handoff: null, createdAt: `2026-12-10T10:${String(n).padStart(2, '0')}:00.000Z`, startedAt: null, finishedAt: null, ...o,
});
const approval = (agentId: string) => ({ id: `a-${agentId}`, agentId }) as Approval;

test('a aba guardada volta; qualquer outro valor abre a Casa', () => {
  assert.equal(parseArea('oficina'), 'oficina');
  assert.equal(parseArea('casa'), 'casa');
  assert.equal(parseArea(null), 'casa');
  assert.equal(parseArea('quadro'), 'casa');
});

test('quem recebe tarefa: o etnaD só dentro de um projeto; o Renfield e quem está desativado, nunca', () => {
  assert.deepEqual(offerable(AGENTS, true).map((a) => a.id), ['etnad', 'mina', 'harker']);
  assert.deepEqual(offerable(AGENTS, false).map((a) => a.id), ['mina', 'harker']);
  const off = AGENTS.map((a) => (a.id === 'harker' ? { ...a, status: 'disabled' as const } : a));
  assert.deepEqual(offerable(off, false).map((a) => a.id), ['mina']);
});

test('pedidos por aba: os do Renfield na Casa, os outros na Oficina', () => {
  assert.deepEqual(areaBadges([approval('renfield'), approval('etnad'), approval('mina')], AGENTS), { casa: 1, oficina: 2 });
  assert.deepEqual(areaBadges([], AGENTS), { casa: 0, oficina: 0 });
});

test('a linha do cabeçalho: quem precisa de você vem antes de quem trabalha', () => {
  const set = (s: Record<string, AgentInfo['status']>) => AGENTS.map((a) => ({ ...a, status: s[a.id] ?? 'idle' }));
  assert.equal(workshopLine(set({})), 'Ninguém trabalhando agora');
  // O Renfield conversando não conta: ele não é da Oficina.
  assert.equal(workshopLine(set({ renfield: 'working' })), 'Ninguém trabalhando agora');
  assert.equal(workshopLine(set({ etnad: 'working' })), 'O etnaD está trabalhando');
  assert.equal(workshopLine(set({ etnad: 'working', mina: 'working', harker: 'working' })), 'O etnaD, a Mina e o Harker estão trabalhando');
  assert.equal(workshopLine(set({ etnad: 'working', mina: 'waiting_input' })), 'A Mina precisa de você');
});

test('resumo dos projetos: o que espera você, a fila e a última entrega', () => {
  const tasks = [
    task({ status: 'queued' }),
    task({ status: 'running', title: 'Rodando' }),
    task({ status: 'waiting_input', title: 'Esperando' }),
    task({ status: 'done', title: 'Velha', finishedAt: '2026-12-09T10:00:00.000Z' }),
    task({ status: 'failed', title: 'Nova', finishedAt: '2026-12-10T09:00:00.000Z' }),
    task({ assignee: 'harker', workspaceId: null, title: 'Post' }),
    // Conferência sem projeto e tarefa do Renfield não entram.
    task({ assignee: 'mina', workspaceId: null, reviewOf: 't1' }),
    task({ assignee: 'renfield', workspaceId: null }),
  ];
  const s = summarize(tasks, AGENTS);
  assert.equal(s.get('ws1')!.active!.title, 'Esperando');
  assert.equal(s.get('ws1')!.queued, 1);
  assert.equal(s.get('ws1')!.last!.title, 'Nova');
  assert.equal(s.get('none')!.last!.title, 'Post');
  assert.equal(s.get('none')!.queued, 0);
  assert.equal(s.size, 2);
});

test('a linha do tempo do projeto traz as conferências das entregas dele', () => {
  const mine = task({ id: 'd1', createdAt: '2026-12-10T10:00:00.000Z' });
  const review = task({ id: 'r1', assignee: 'mina', workspaceId: null, reviewOf: 'd1', createdAt: '2026-12-10T11:00:00.000Z' });
  const other = task({ id: 'r2', assignee: 'mina', workspaceId: null, reviewOf: 'x9', createdAt: '2026-12-10T12:00:00.000Z' });
  assert.deepEqual(timeline([mine], [other, review]).map((t) => t.id), ['r1', 'd1']);
  // Uma conferência que já veio na lista do projeto não aparece duas vezes.
  assert.deepEqual(timeline([mine, review], [review]).map((t) => t.id), ['r1', 'd1']);
});

test('agrupa: agora, a fila na ordem em que vai rodar, e as que terminaram', () => {
  const list = [task({ id: 'q2', status: 'queued' }), task({ id: 'q1', status: 'queued' }), task({ id: 'r', status: 'running' }), task({ id: 'c', status: 'cancelled' })];
  const g = groupTasks(list);
  assert.deepEqual(g.now.map((t) => t.id), ['r']);
  assert.deepEqual(g.queued.map((t) => t.id), ['q1', 'q2']);
  assert.deepEqual(g.done.map((t) => t.id), ['c']);
});

test('a conferência mais nova de cada entrega vale', () => {
  const newer = task({ id: 'new', reviewOf: 'd1' });
  const older = task({ id: 'old', reviewOf: 'd1' });
  assert.equal(latestReviews([newer, older, task({ id: 'x' })]).d1!.id, 'new');
});

test('o título sai da primeira linha do pedido, sem markdown e cortado numa palavra', () => {
  assert.equal(titleFrom('\n\n## Arrumar o login\nDetalhes'), 'Arrumar o login');
  assert.equal(titleFrom('- item da lista'), 'item da lista');
  assert.equal(titleFrom('   '), 'Pedido pela Oficina');
  const long = titleFrom('Criar uma página de configurações com tema escuro, troca de idioma e exportação dos dados em CSV');
  assert.ok(long.length <= 80);
  assert.match(long, /^Criar uma página de configurações com tema escuro, troca de idioma e\S*…$/);
  assert.equal(titleFrom('a'.repeat(100)).length, 80);
});

test('prévia: a receita numa frase', () => {
  assert.equal(recipeText({ dir: 'barbearia-v2', command: 'npm start', port: 3000 }), '"npm start" na pasta "barbearia-v2", porta 3000');
  assert.equal(recipeText({ dir: '', command: '', port: 4400 }), 'site estático na pasta do projeto, porta 4400');
});

test('prévia: só a última proposta do etnaD, e só se for nova', () => {
  const a = { dir: 'site', command: 'npm start', port: 3000 };
  const b = { dir: 'site', command: 'npm run dev', port: 5173 };
  const list = [
    task({ finishedAt: '2026-12-10T10:00:00Z', result: { summary: '', changes: [], howToTest: '', preview: a } }),
    task({ finishedAt: '2026-12-10T11:00:00Z', result: { summary: '', changes: [], howToTest: '', preview: b } }),
    task({ finishedAt: '2026-12-10T12:00:00Z', result: { summary: '', changes: [], howToTest: '' } }),
    // Proposta de outro agente ou de tarefa que falhou não conta.
    task({ assignee: 'mina', finishedAt: '2026-12-10T13:00:00Z', result: { summary: '', changes: [], howToTest: '', preview: a } }),
    task({ status: 'failed', finishedAt: '2026-12-10T14:00:00Z', result: { summary: '', changes: [], howToTest: '', preview: a } }),
  ];
  assert.deepEqual(latestProposal(list, 'etnad', null), b);
  assert.deepEqual(latestProposal(list, 'etnad', a), b);
  assert.equal(latestProposal(list, 'etnad', { ...b }), null);
  assert.equal(latestProposal([], 'etnad', null), null);
});

test('prévia: com comando, fica velha depois de uma entrega; site estático não', () => {
  const delivered = task({ finishedAt: '2026-12-10T12:00:00Z' });
  assert.equal(lastDelivery([task({ finishedAt: '2026-12-10T09:00:00Z' }), delivered, task({ status: 'failed', finishedAt: '2026-12-10T13:00:00Z' })], 'etnad'), delivered);
  const status = (o: Partial<PreviewStatus>): PreviewStatus => ({
    workspaceId: 'ws1', state: 'running', url: 'http://localhost:3000/', recipe: { dir: '', command: 'npm start', port: 3000 },
    startedAt: '2026-12-10T11:00:00Z', stopsAt: null, message: null, log: [], ...o,
  });
  assert.equal(previewIsStale(status({}), 'ws1', delivered), true);
  assert.equal(previewIsStale(status({ startedAt: '2026-12-10T12:30:00Z' }), 'ws1', delivered), false);
  assert.equal(previewIsStale(status({ recipe: { dir: '', command: '', port: 3000 } }), 'ws1', delivered), false);
  assert.equal(previewIsStale(status({}), 'ws2', delivered), false);
  assert.equal(previewIsStale(status({ state: 'failed' }), 'ws1', delivered), false);
  assert.equal(previewIsStale(null, 'ws1', delivered), false);
});
