import { readFileSync } from 'node:fs';
import type { ListedTool } from '@open-northland/editor-agent/tools';

/** What `scripts/bundle.mjs` writes beside `main.cjs`: the server's name, instructions and tool listing,
 *  evaluated at build time so the main process answers them without loading the editor. */
export const EDITOR_AGENT_LISTING_FILE = 'editor-agent-listing.json';

export interface AgentListing {
  readonly name: string;
  readonly instructions: string;
  readonly tools: readonly ListedTool[];
}

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isListedTool = (value: unknown): value is ListedTool =>
  isObject(value) &&
  typeof value.name === 'string' &&
  typeof value.description === 'string' &&
  isObject(value.inputSchema) &&
  isObject(value.annotations) &&
  typeof value.annotations.readOnlyHint === 'boolean';

/** The listing in `text`; throws on anything else, such as a file another build wrote. */
export function parseAgentListing(text: string): AgentListing {
  const listing: unknown = JSON.parse(text);
  if (
    !isObject(listing) ||
    typeof listing.name !== 'string' ||
    typeof listing.instructions !== 'string' ||
    !Array.isArray(listing.tools) ||
    !listing.tools.every(isListedTool)
  )
    throw new Error(`${EDITOR_AGENT_LISTING_FILE} is no editor agent listing`);
  return { name: listing.name, instructions: listing.instructions, tools: listing.tools };
}

export const readAgentListing = (path: string): AgentListing => parseAgentListing(readFileSync(path, 'utf8'));
