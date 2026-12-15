/* A receita da prévia: a pasta do site dentro do projeto, o comando e a porta. */
import { existsSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { PreviewRecipe } from '@shack/shared';
import { z } from 'zod';
import { isInside } from '../agents/guard.ts';
import { num, text } from '../renfield/lenient.ts';

/** A pasta da receita dentro do projeto: relativa, com barras normais, e o caminho completo. Nulo quando sai do projeto. */
export function recipeDir(root: string, dir: string): { rel: string; abs: string } | null {
  const raw = dir.trim().replace(/\\/g, '/').replace(/^\.(\/|$)/, '').replace(/\/+$/, '');
  const abs = isAbsolute(raw) ? resolve(raw) : resolve(root, raw);
  if (!isInside(root, abs)) return null;
  return { rel: relative(resolve(root), abs).split(sep).join('/'), abs };
}

/** A receita com a pasta normalizada, ou o motivo de não servir. */
export function checkRecipe(root: string, recipe: PreviewRecipe): { recipe: PreviewRecipe } | { error: string } {
  const dir = recipeDir(root, recipe.dir);
  if (!dir) return { error: `A pasta "${recipe.dir}" fica fora do projeto.` };
  if (!existsSync(dir.abs) || !statSync(dir.abs).isDirectory()) return { error: `A pasta "${recipe.dir || '.'}" não existe no projeto.` };
  return { recipe: { dir: dir.rel, command: recipe.command.trim(), port: recipe.port } };
}

// Tolerante, como as ferramentas: a porta "3000" vira 3000 e o texto longo é cortado. Só a porta é obrigatória.
const Proposal = z.object({
  dir: text(300).optional().default(''),
  command: text(500).optional().default(''),
  port: num({ min: 1024, max: 65535, int: true }),
});

/**
 * A receita que o etnaD propôs no relatório. É texto do modelo: nada roda sem o seu toque.
 * Sem conserto (sem porta, pasta fora do projeto ou que não existe), a proposta some e o relatório segue.
 */
export function previewProposal(raw: unknown, root: string): PreviewRecipe | null {
  const parsed = Proposal.safeParse(raw);
  if (!parsed.success) return null;
  const checked = checkRecipe(root, parsed.data);
  return 'recipe' in checked ? checked.recipe : null;
}
