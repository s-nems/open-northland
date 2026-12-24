import {
  RankedLadderAnswer,
  type RankedLadderQuery,
  RankedMatchAnswer,
  RankedMatchesAnswer,
  type RankedMatchesQuery,
  RankedProfileAnswer,
  type RankedProfileQuery,
  type RankedReportRequest,
  RankedSeasonsAnswer,
  RequestError,
} from '@open-northland/data';
import { type ApiCall, type ApiClient, type ApiResult, NO_ANSWER } from './client.js';

const PREFIX = '/v1/ranked';

type Query = Readonly<Record<string, string | number | undefined>>;

/** The address of a ranked route under the server's own, with the values of `query` that are set. */
export function rankedPath(path: string, query: Query = {}): string {
  const set = Object.entries(query).flatMap(([key, value]) =>
    value === undefined || value === '' ? [] : [[key, String(value)]],
  );
  const search = new URLSearchParams(set).toString();
  return `${PREFIX}/${path}${search === '' ? '' : `?${search}`}`;
}

const segment = encodeURIComponent;

/** Ranked play as everybody may read it, and the one thing here a signed-in player sends. */
export class RankedApi {
  constructor(private readonly client: ApiClient) {}

  /** The newest first. */
  seasons(): Promise<ApiResult<RankedSeasonsAnswer>> {
    return this.read('seasons', {}, RankedSeasonsAnswer);
  }

  ladder(query: RankedLadderQuery): Promise<ApiResult<RankedLadderAnswer>> {
    return this.read('ladder', query, RankedLadderAnswer);
  }

  profile(account: string, query: RankedProfileQuery): Promise<ApiResult<RankedProfileAnswer>> {
    return this.read(`players/${segment(account)}`, query, RankedProfileAnswer);
  }

  matches(query: RankedMatchesQuery): Promise<ApiResult<RankedMatchesAnswer>> {
    return this.read('matches', query, RankedMatchesAnswer);
  }

  match(id: string): Promise<ApiResult<RankedMatchAnswer>> {
    return this.read(`matches/${segment(id)}`, {}, RankedMatchAnswer);
  }

  /** A word to the operator about a player of the match. */
  report(match: string, request: RankedReportRequest): Promise<ApiResult<undefined>> {
    return this.client.call({
      method: 'POST',
      path: rankedPath(`matches/${segment(match)}/report`),
      body: request,
      answer: NO_ANSWER,
      refusal: RequestError,
    });
  }

  private read<Answer>(
    path: string,
    query: Query,
    answer: ApiCall<Answer, RequestError>['answer'],
  ): Promise<ApiResult<Answer>> {
    return this.client.call({
      method: 'GET',
      path: rankedPath(path, query),
      answer,
      refusal: RequestError,
      open: true,
    });
  }
}
