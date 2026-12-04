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
import type { AgentSession } from '../session/index.js';
import { parseArgs } from './args.js';

/** The most hits one search answers with; the hard cap still cuts a long answer. An agent design
 *  value. */
export const MAX_CATALOGUE_LIMIT = 500;

export const SearchCatalogueArgs = z.strictObject({
  query: z.string().optional().describe('Words, such as "spawn soldiers"; empty lists the section "in".'),
  in: z.enum(CATALOGUE_SECTIONS).optional(),
  limit: z
    .number()
    .int()
    .min(1)
    .max(MAX_CATALOGUE_LIMIT)
    .optional()
    .describe(`Default ${DEFAULT_CATALOGUE_LIMIT}, ${DEFAULT_LISTING_LIMIT} for a listing.`),
  legend: z
    .boolean()
    .optional()
    .describe('false: leave out the legend of value types once you have read it.'),
});

/**
 * `search_catalogue`: what the agent looks up to write a line, a plan row or a recipe. It reads the
 * content, not the map, so it answers without an open map and prints no header: a header would take
 * the player's edits off the next read's header.
 */
export function searchCatalogueTool(ports: AgentPorts, _session: AgentSession, args: unknown): ToolReply {
  const parsed = parseArgs(SearchCatalogueArgs, args);
  if (!parsed.ok) return parsed.reply;
  const { query = '', in: within, limit, legend } = parsed.args;
  const answer = searchCatalogue(ports, {
    query,
    ...(within === undefined ? {} : { in: within }),
    ...(limit === undefined ? {} : { limit }),
  });
  const shown = legend === false ? { ...answer, legend: [] } : answer;
  return cappedReply({ text: renderCatalogueHits(shown), isError: false });
}
