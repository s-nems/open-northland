import { type GuiStrings, loadGuiStrings } from '@open-northland/content/gui/gfx';
import { type ContentSet, LANGUAGES, type Language } from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import type { AgentPorts, HostBusy, PlacementPort } from '@open-northland/editor-agent/ports';
import { type AgentSession, createAgentSession } from '@open-northland/editor-agent/session';
import { AGENT_TOOLS, callTool } from '@open-northland/editor-agent/tools';
import { groundTable, type MapContentNames } from '@open-northland/map-format';
import type { EditorAgentReply } from '@open-northland/platform/desktop-bridge';
import { systems } from '@open-northland/sim';
import {
  type EditorAgentCallLog,
  type EditorAgentHost,
  logEditorAgentCalls,
  NO_MAP_REPLY,
  onEditorAgentOff,
} from '@open-northland/world-view/platform/editor-agent';
import { type EditorMessages, loadEditorMessages } from '../../i18n/editor/index.js';
import type { MapProblems } from '../check/problems.js';
import { type AgentActivity, isDryRun, pageAgentActivity } from './activity.js';
import { type BusySource, busyNow, waitWhileBusy } from './busy.js';
import { englishNames, otherNames } from './english-names.js';
import { type LivePlacementDeps, livePlacement } from './live-placement.js';
import { objectKinds } from './object-kinds.js';
import { objectNames } from './placement.js';
import { type AgentPortsSource, agentMapPort, agentPortsOf } from './ports.js';
import { buildingProduction } from './production.js';
import type { ScopeWorlds } from './scope-worlds.js';
import { type AgentViewContent, type AgentViewSource, hostBusy, hostView, viewHeld } from './view.js';

/** What the ports read of what a view loaded: the content port's part and what places units. */
export interface LoadedContent {
  readonly english: EditorMessages;
  readonly content: AgentPortsSource['content'];
  readonly placing: Pick<LivePlacementDeps<object>, 'footprint' | 'objectName' | 'houseOf' | 'sails'>;
}

/** What one open map gives the agent's host; `C` is what each of its views loaded. */
export interface EditorAgentSource<C extends object = AgentViewContent> {
  readonly model: MapModel;
  readonly history: History;
  readonly problems: Pick<MapProblems, 'settled'>;
  /** What the player holds open beside the view, asked in order before the view. */
  readonly busy: readonly BusySource[];
  /** The view the player looks at; null while one is built, when a write waits for it. */
  readonly view: () => AgentViewSource<C> | null;
  /** Resolves once a view shows the map and drew every edit told so far, its newest world included,
   *  or once another view replaces it. */
  readonly settled: () => Promise<void>;
  /** The worlds of the scopes no view shows, built on what a view loaded. */
  readonly scopes: ScopeWorlds<C>;
  /** What the ports read of `content`; asked again only when a view loaded content anew. */
  readonly load: (content: C) => Promise<LoadedContent>;
}

/** An attached map's host, which answers no more once closed. */
export interface OpenEditorAgentHost extends EditorAgentHost {
  close(): void;
}

const WRITE_TOOLS: ReadonlySet<string> = new Set(
  AGENT_TOOLS.filter((tool) => !tool.readOnly).map((tool) => tool.name),
);

/** `session`, which also tells `activity` of each step the agent records. */
const reportingSteps = (session: AgentSession, activity: AgentActivity): AgentSession => ({
  ...session,
  wrote(map, scope, before, step) {
    session.wrote(map, scope, before, step);
    if (step !== null) activity.wrote(map.history, step.states);
  },
});

/** The hosts of one page: one agent session while the page lasts, so the call after another map opened
 *  says the map changed, and one call at a time over every map. Switching the server off ends the
 *  session: a chat after it starts with no memory of the one before, and the worlds built for scopes
 *  no view shows go. Every call the page serves (`logCalls`) and every step is told to `activity`. */
export function createEditorAgentHosts(
  onOff: (listener: () => void) => () => void = onEditorAgentOff,
  activity: AgentActivity = pageAgentActivity,
  logCalls: (log: EditorAgentCallLog) => () => void = logEditorAgentCalls,
): {
  open<C extends object>(source: EditorAgentSource<C>): OpenEditorAgentHost;
} {
  let session = reportingSteps(createAgentSession(), activity);
  /** Lets go the worlds each open map built for the scopes its view does not show. */
  const scopeWorlds = new Set<() => void>();
  onOff(() => {
    session = reportingSteps(createAgentSession(), activity);
    activity.switchedOff();
    for (const letGo of scopeWorlds) letGo();
  });
  logCalls((name, args) => activity.begin(name, args, WRITE_TOOLS.has(name)));
  let queue: Promise<unknown> = Promise.resolve();
  return {
    open<C extends object>(source: EditorAgentSource<C>): OpenEditorAgentHost {
      let open = true;
      const letGoWorlds = (): void => source.scopes.dispose();
      scopeWorlds.add(letGoWorlds);
      const map = agentMapPort(source.model, source.history, source.problems);
      const detachActivity = activity.attach({
        history: source.history,
        listen: (listener) => source.model.listen(listener),
      });
      /** The view shown now, else the last one, whose content stays the ports' while a view is built. */
      let lastView: AgentViewSource<C> | null = null;
      const view = (): AgentViewSource<C> | null => {
        const shown = source.view();
        if (shown !== null) lastView = shown;
        return shown;
      };
      const contentNow = async (): Promise<C> => {
        if ((view() ?? lastView) === null) await source.settled();
        const shown = view() ?? lastView;
        if (shown === null) throw new Error('the editor agent was asked before a view showed the map');
        return shown.content;
      };
      /** What the player holds open, beside the view or on it. */
      const held = (): string | null => busyNow(source.busy) ?? viewHeld(source.view());
      /** What a write waits for: what the player holds open, or a view being built. */
      const busy = (): HostBusy | null => hostBusy(held(), source.view());
      /** The ports of the content a view loaded, built once for that content. */
      let ports: { readonly content: C; readonly ports: Promise<AgentPorts> } | null = null;
      const portsOf = (content: C): Promise<AgentPorts> => {
        if (ports?.content === content) return ports.ports;
        const loading = source.load(content).then((loaded) => {
          const placement: PlacementPort = livePlacement({
            model: source.model,
            view,
            settled: source.settled,
            busy: held,
            scopes: source.scopes,
            ...loaded.placing,
          });
          return agentPortsOf({
            english: loaded.english,
            content: loaded.content,
            map: () => (open ? map : null),
            host: { busy, view: () => hostView(view()) },
            placement,
          });
        });
        const loaded = { content, ports: loading };
        // A load that failed is tried again by the next call.
        loading.catch(() => {
          if (ports === loaded) ports = null;
        });
        ports = loaded;
        return loading;
      };
      const answer = async (chat: AgentSession, name: string, args: unknown): Promise<EditorAgentReply> => {
        // A call queued behind others may find the map closed.
        if (!open) return NO_MAP_REPLY;
        const agentPorts = await portsOf(await contentNow());
        // A dry run writes nothing, so nothing the player holds refuses it.
        if (WRITE_TOOLS.has(name) && !isDryRun(args)) await waitWhileBusy(busy);
        return callTool(agentPorts, chat, name, args);
      };
      return {
        call(name, args) {
          // A call is answered in the session it came in, though the switch goes off while it waits.
          const chat = session;
          const reply = queue.then(() => answer(chat, name, args));
          queue = reply.catch(() => undefined);
          return reply;
        },
        close() {
          open = false;
          scopeWorlds.delete(letGoWorlds);
          detachActivity();
          source.scopes.dispose();
        },
      };
    },
  };
}

const pageHosts = createEditorAgentHosts();

/** The host of one open map, among the page's hosts. */
export const openEditorAgentHost = (source: EditorAgentSource): OpenEditorAgentHost => pageHosts.open(source);

/** The game's string tables in English, which name the content whatever language the player reads. */
const ENGLISH_STRINGS: Language = 'eng';
/** The other languages' tables, whose names the agent's search also finds content by. */
const OTHER_STRINGS: readonly Language[] = LANGUAGES.filter((language) => language !== ENGLISH_STRINGS);

/** What an editor session holds for its agent beside its views. */
export interface SessionAgentPieces extends Omit<EditorAgentSource, 'load' | 'scopes'> {
  readonly scopes: ScopeWorlds;
  readonly names: MapContentNames;
  readonly ground: Parameters<typeof groundTable>[0];
}

/** What the agent's ports read of a view's content and choices, in the game's English. */
function loadedContent(
  { names, ground }: Pick<SessionAgentPieces, 'names' | 'ground'>,
  { content, choices }: AgentViewContent,
  english: EditorMessages,
  strings: GuiStrings | null,
  others: readonly GuiStrings[],
): LoadedContent {
  const ships = new Set(shipsOf(content));
  return {
    english,
    content: {
      names,
      checks: {
        isHeadquarters: choices.isHeadquarters,
        links: choices.linkRules,
        houseNation: choices.houseNation,
        isMonster: choices.isMonster,
      },
      people: choices.played,
      ground: groundTable(ground),
      trade: { holds: choices.equipment.holds, takesBody: choices.body.takes, people: choices.played },
      ...(strings === null ? {} : { displayName: englishNames(content, strings) }),
      ...(others.length === 0 ? {} : { otherNames: otherNames(content, others) }),
      production: buildingProduction(content),
      objectKind: objectKinds(content),
    },
    placing: {
      footprint: choices.footprint,
      objectName: objectNames(content),
      houseOf: (houseType, tribe) => choices.houseOfType(houseType, tribe),
      sails: (vehicle) => ships.has(vehicle),
    },
  };
}

const shipsOf = (content: ContentSet): readonly string[] =>
  content.vehicles.filter((row) => systems.isShipVehicle(row)).map((row) => row.id);

/** The game's string tables of `languages` that loaded. */
const loadedTables = async (languages: readonly Language[]): Promise<GuiStrings[]> =>
  (await Promise.all(languages.map(loadGuiStrings))).filter((strings) => strings !== null);

/** The agent's source over an editor session; the English catalogue and every language's string tables
 *  load as the ports are built for a view's content, from the loaders' caches after the first time. */
export function sessionAgentSource(pieces: SessionAgentPieces): EditorAgentSource {
  return {
    ...pieces,
    scopes: {
      current: (scope, content) => pieces.scopes.current(scope, content.world),
      release: (scope) => pieces.scopes.release(scope),
      dispose: () => pieces.scopes.dispose(),
    },
    load: async (content) => {
      const [english, strings, others] = await Promise.all([
        loadEditorMessages('eng'),
        loadGuiStrings(ENGLISH_STRINGS),
        loadedTables(OTHER_STRINGS),
      ]);
      return loadedContent(pieces, content, english, strings, others);
    },
  };
}
