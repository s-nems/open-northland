import { formatMessage } from '@open-northland/i18n';
import type { MapVersion } from '@open-northland/map-format';

/** A map's version as a reader sees it beside the title: the author's label, put in `changed`
 *  ("{label} + changes") for a map changed since the label was given. */
export function mapVersionText(version: MapVersion, changed: string): string {
  return version.changed ? formatMessage(changed, { label: version.label }) : version.label;
}
