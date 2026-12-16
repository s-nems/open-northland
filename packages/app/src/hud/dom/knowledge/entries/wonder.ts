import { messages } from '@open-northland/i18n';
import type { KnowledgeContext } from '@open-northland/world-view/knowledge/context';
import type { KnowledgeBuilding } from '@open-northland/world-view/knowledge/model';
import { buildingPicture, entryPage, originBlock, paragraph, section } from './parts.js';

export function renderWonder(context: KnowledgeContext, building: KnowledgeBuilding): HTMLElement {
  const text = messages().knowledge.entry;
  const stories: Readonly<Record<string, string | undefined>> = text.wonder;
  const story = stories[building.id];
  return entryPage(
    { picture: buildingPicture(context, building), title: building.name, kicker: text.kicker.wonder },
    [story === undefined ? null : { node: section(null, paragraph(story)) }, originBlock(building.help)],
  );
}
