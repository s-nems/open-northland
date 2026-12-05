# Read a tribe's playable and trade rules off its kind

**Area:** sim · **Focus:** content · **Priority:** P3

Every tribe carries a validated `kind` (`civilization` | `animal` | `monster`, `tribes[].kind` in the IR):
the pipeline names it, the people table splits by it, and a monster tribe's people are monsters of its
species. Two readers still derive it from an absence:

- `isPlayableTribe` and `playableTribes` (`systems/readviews/tribes/civilizations.ts`) call a tribe
  playable when it carries `jobEnables` edges;
- `declaresNoTrades` freezes needs and experience for a tribe without them.

In the pack the two agree with the kind. In synthetic content they do not: a fixture civilization
without a tech graph (the sim fixtures' `frank`, the catapult and combat-cadence fixtures' `viking`)
carries no needs and earns no experience.

## Scope

- Read `kind === 'civilization'` in both readers.
- Fix the tests whose fixture civilizations then carry needs (the catapult burst test reads a heal that
  needs now change) rather than giving them a tech graph.

## Verify

- `npm test`; `npm run test:content` shows no change on the pack.
