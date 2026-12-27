import { z } from 'zod';
import { MAP_TEXT_LANGUAGES } from './strings.js';

const Id = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_-]*$/)
  .max(128);
const MovieAsset = z.string().regex(/^\/campaigns\/[a-z0-9_/-]+\.(webm|mp4)$/);
const SubtitleAsset = z.string().regex(/^\/campaigns\/[a-z0-9_/-]+\.srt$/);
const MapAsset = z.string().regex(/^\/campaigns\/[a-z0-9_/-]+\.(png|webp)$/);
const Slot = z.number().int().nonnegative();
/** The films a campaign numbers for its maps to end with: a bound of ours, wide of the one film each
 *  campaign of the data pack numbers. */
export const CAMPAIGN_FILM_SLOTS = 16;
const Language = z.enum(MAP_TEXT_LANGUAGES);
/** A silent picture shared by every language, and this language's sound track cut to its length. */
const Movie = z.strictObject({
  url: MovieAsset,
  audio: MovieAsset,
  width: z.number().int().positive().max(8192),
  height: z.number().int().positive().max(8192),
  subtitles: z.partialRecord(Language, SubtitleAsset).optional(),
});

/** One text in the languages that carry it; at least one does. */
export const LocalizedText = z
  .partialRecord(Language, z.string().min(1))
  .refine((text) => Object.keys(text).length > 0, 'Text has no language');
export type LocalizedText = z.infer<typeof LocalizedText>;

/** One image in the languages that carry it, such as title artwork drawn with the translated name. */
const LocalizedAsset = z
  .partialRecord(Language, MapAsset)
  .refine((asset) => Object.keys(asset).length > 0, 'Asset has no language');
export type LocalizedAsset = z.infer<typeof LocalizedAsset>;

/** The films of one language: the campaign intro and the script's numbered videos. */
const LanguageMovies = z
  .strictObject({
    intro: Movie.optional(),
    videos: z.array(
      Movie.extend({
        sequence: z
          .number()
          .int()
          .min(0)
          .max(CAMPAIGN_FILM_SLOTS - 1),
      }),
    ),
  })
  .superRefine((movies, ctx) => {
    const sequences = movies.videos.map((movie) => movie.sequence);
    if (new Set(sequences).size !== sequences.length)
      ctx.addIssue({ code: 'custom', path: ['videos'], message: 'Duplicate video sequence' });
  });
/** The dotted path drawn into a stage from the one before it, placed as fractions of the background. */
const Route = z.strictObject({
  url: MapAsset,
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().positive().max(1),
  height: z.number().positive().max(1),
});
export type CampaignRoute = z.infer<typeof Route>;

export type CampaignLanguageMovies = z.infer<typeof LanguageMovies>;

/**
 * One campaign: an original game's, or one made in the campaign format. Its maps exist once; texts,
 * films and voices are per language, and `languages` lists the text languages every map of the campaign
 * carries. `order` is the display order; submaps belong to maps but never become selectable stages.
 */
export const Campaign = z
  .strictObject({
    id: Id,
    /** The number an original's scripts unlock its maps by (`AllowMap`). A campaign without one opens
     *  the next stage when a stage is won. */
    campaignId: Slot.optional(),
    order: z.number().int(),
    title: LocalizedText,
    /** Who made it, for a campaign no original game ships. */
    author: z.string().min(1).optional(),
    /** The tribe its missions are made for, for a campaign no original game ships ({@link personTribe}). */
    tribe: z.number().int().positive().optional(),
    languages: z.array(Language).min(1),
    maps: z.array(z.strictObject({ id: Id, missionId: Slot.optional() })).min(1),
    stages: z
      .array(
        z.strictObject({
          mapId: Id,
          title: LocalizedText,
          x: z.number().min(0).max(1),
          y: z.number().min(0).max(1),
          route: Route.optional(),
          /** The places a drawn route leads through from the stage before, where it is not left to the screen. */
          way: z
            .array(z.strictObject({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }))
            .min(1)
            .optional(),
        }),
      )
      .min(1),
    background: MapAsset,
    /** The background is a bare picture, which the screen shows under the index's `frame`. */
    framed: z.literal(true).optional(),
    logo: LocalizedAsset.optional(),
    movies: z.partialRecord(Language, LanguageMovies),
  })
  .superRefine((campaign, ctx) => {
    const unique = (values: readonly (string | number)[], path: string): void => {
      if (new Set(values).size !== values.length)
        ctx.addIssue({ code: 'custom', path: [path], message: 'Duplicate campaign identity' });
    };
    unique(campaign.languages, 'languages');
    unique(
      campaign.maps.map((map) => map.id),
      'maps',
    );
    unique(
      campaign.maps.flatMap((map) => map.missionId ?? []),
      'maps',
    );
    if (campaign.maps.some((map) => (map.missionId === undefined) !== (campaign.campaignId === undefined)))
      ctx.addIssue({ code: 'custom', path: ['maps'], message: 'Mission ids go with a campaign id' });
    unique(
      campaign.stages.map((stage) => stage.mapId),
      'stages',
    );
    for (const stage of campaign.stages) {
      if (!campaign.maps.some((map) => map.id === stage.mapId))
        ctx.addIssue({ code: 'custom', path: ['stages'], message: 'Stage has no campaign map' });
    }
  });
export type Campaign = z.infer<typeof Campaign>;
export type CampaignMovie = z.infer<typeof Movie>;

export const CampaignIndex = z
  .strictObject({
    version: z.literal(4),
    /** The frame a campaign's bare picture shows under, as large as an original background and open
     *  where the picture goes. */
    frame: MapAsset.optional(),
    campaigns: z.array(Campaign),
  })
  .superRefine(({ campaigns, frame }, ctx) => {
    if (frame === undefined && campaigns.some((campaign) => campaign.framed === true))
      ctx.addIssue({ code: 'custom', path: ['frame'], message: 'A framed picture has no frame' });
    const ids = new Set<string>();
    const orders = new Set<number>();
    const maps = new Set<string>();
    for (const campaign of campaigns) {
      if (ids.has(campaign.id)) ctx.addIssue({ code: 'custom', message: 'Duplicate campaign id' });
      ids.add(campaign.id);
      if (orders.has(campaign.order)) ctx.addIssue({ code: 'custom', message: 'Duplicate campaign order' });
      orders.add(campaign.order);
      // A script names an original's map by number, so it has one campaign; a made campaign may share its maps.
      if (campaign.campaignId === undefined) continue;
      for (const map of campaign.maps) {
        if (maps.has(map.id))
          ctx.addIssue({ code: 'custom', message: 'Map belongs to multiple original campaigns' });
        maps.add(map.id);
      }
    }
  });
export type CampaignIndex = z.infer<typeof CampaignIndex>;
