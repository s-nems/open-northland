import { z } from 'zod';
import { cappedReply } from '../budget/index.js';
import type { ToolReply } from '../call/index.js';
import {
  CATALOGUE_SECTIONS,
  DEFAULT_CATALOGUE_LIMIT,
  DEFAULT_LISTING_LIMIT,
  renderCatalogueHits,
  searchCatalogue,
} from '../catalogue/index.js';
import type { AgentPorts } from '../ports/index.js';
import type { AgentSession, MapMemory } from '../session/index.js';
import { parseArgs } from './args.js';

/** The most hits one search answers with; the hard cap still cuts a long answer. An agent design
 *  value. */
export const MAX_CATALOGUE_LIMIT = 500;
/** The longest query a search reads: words, names and short phrases fit well within it. An agent
 *  design value. */
export const MAX_QUERY_CHARS = 200;

export const SearchCatalogueArgs = z.strictObject({
  query: z.string().max(MAX_QUERY_CHARS).optional().describe('words or names; empty lists "in"'),
  in: z.enum(CATALOGUE_SECTIONS).optional(),
  limit: z
    .number()
    .int()
    .min(1)
    .max(MAX_CATALOGUE_LIMIT)
    .optional()
    .describe(`default ${DEFAULT_CATALOGUE_LIMIT}, a listing ${DEFAULT_LISTING_LIMIT}`),
  legend: z.boolean().optional().describe('true: every legend line; false: none'),
});

/** The legend lines this session's answers gave, each printed once unless a call asks them all. */
const LEGEND_GIVEN: MapMemory<Set<string>> = { make: () => new Set() };

/**
 * `search_catalogue`: what the agent looks up to write a line, a plan row or a recipe. It reads the
 * content, not the map, so it answers without an open map and prints no header: a header would take
 * the player's edits off the next read's header.
 */
export function searchCatalogueTool(ports: AgentPorts, session: AgentSession, args: unknown): ToolReply {
  const parsed = parseArgs(SearchCatalogueArgs, args, ['catalogue']);
  if (!parsed.ok) return parsed.reply;
  const { query = '', in: within, limit, legend } = parsed.args;
  const answer = searchCatalogue(ports, {
    query,
    ...(within === undefined ? {} : { in: within }),
    ...(limit === undefined ? {} : { limit }),
  });
  const seen = session.kept(LEGEND_GIVEN);
  const fresh = legend === true ? answer.legend : answer.legend.filter((line) => !seen.has(line));
  const given = legend === true ? 0 : answer.legend.length - fresh.length;
  const shown = { ...answer, legend: legend === false ? [] : fresh };
  for (const line of shown.legend) seen.add(line);
  return cappedReply({ text: renderCatalogueHits(shown, legend === false ? 0 : given), isError: false });
}
