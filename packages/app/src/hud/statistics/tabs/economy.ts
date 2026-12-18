import { messages } from '@open-northland/i18n';
import type { StatisticsTabFactory } from '../tab.js';
import { sentenceTab } from './sentence.js';

export const createEconomyTab: StatisticsTabFactory = () =>
  sentenceTab(messages().hud.statisticsWindow.empty.economy);
