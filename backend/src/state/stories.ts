// Story mode: famous crypto moments (real dates, inside Twelve Data's history). Captions state no numbers:
// every price and move the player sees comes from the real candles loaded for that window.
import type { Timeframe } from '../types.js';

export interface Story {
  id: string;
  symbol: string;
  timeframe: Timeframe;
  title: string;
  /** ISO UTC */
  start: string;
  end: string;
  caption: string;
}

export const STORIES: Story[] = [
  {
    id: 'btc-covid-crash',
    symbol: 'BTC/USD',
    timeframe: '1h',
    title: 'Black Thursday crash',
    start: '2020-03-11T00:00:00Z',
    end: '2020-03-17T00:00:00Z',
    caption: 'COVID-19 panic hit every market in March 2020. Watch how Bitcoin reacted.',
  },
  {
    id: 'btc-may-2021',
    symbol: 'BTC/USD',
    timeframe: '1h',
    title: 'The May 2021 crash',
    start: '2021-05-17T00:00:00Z',
    end: '2021-05-22T00:00:00Z',
    caption: "China's crypto crackdown in May 2021. Watch how Bitcoin reacted.",
  },
  {
    id: 'eth-merge',
    symbol: 'ETH/USD',
    timeframe: '1h',
    title: 'The Merge',
    start: '2022-09-13T00:00:00Z',
    end: '2022-09-20T00:00:00Z',
    caption: 'Ethereum switched to proof-of-stake on 15 September 2022. Watch how the price reacted.',
  },
  {
    id: 'btc-ftx',
    symbol: 'BTC/USD',
    timeframe: '1h',
    title: 'The FTX collapse',
    start: '2022-11-06T00:00:00Z',
    end: '2022-11-12T00:00:00Z',
    caption: 'The FTX exchange collapsed in November 2022. Watch how Bitcoin reacted.',
  },
  {
    id: 'btc-100k',
    symbol: 'BTC/USD',
    timeframe: '1h',
    title: 'Crossing $100,000',
    start: '2024-12-02T00:00:00Z',
    end: '2024-12-09T00:00:00Z',
    caption: 'The week Bitcoin first crossed $100,000 (5 December 2024). Watch how the price moved.',
  },
];
