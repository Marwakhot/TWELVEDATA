import type { FastifyBaseLogger } from 'fastify';
import type { Config } from '../config.js';
import type { FeedAdapter } from './FeedAdapter.js';
import { TwelveDataFeed } from './TwelveDataFeed.js';

/** Pick the live adapter from FEED. Add new adapters here (see FeedAdapter.ts). */
export function createLiveAdapter(config: Config, log: FastifyBaseLogger): FeedAdapter {
  switch (config.FEED) {
    case 'twelvedata':
      return new TwelveDataFeed({ url: config.TWELVEDATA_WS_URL, apiKey: config.TWELVEDATA_API_KEY, log });
  }
}
