// The onboarding tour's steps, in order. A step without a target is a centred card.
// A step whose target isn't on screen (e.g. the sidebar in focus mode) is skipped.

export type Placement = 'auto' | 'top' | 'bottom' | 'left' | 'right';

export interface TourStep {
  id: string;
  /** CSS selector of the element to spotlight. */
  target?: string;
  title: string;
  body: string;
  /** Small keyboard hint shown under the text. */
  keys?: string;
  placement?: Placement;
  /** Extra room around the spotlight, in px. */
  pad?: number;
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    title: 'Welcome to Plainchart',
    body: 'Live market charts that explain themselves. This quick tour shows you around. It takes about a minute, and you can leave at any time.',
  },
  {
    id: 'nav',
    target: '.navpill',
    title: 'Switch views',
    body: 'Home gives you an overview, Charts is where you are now, Practice replays the past so you can test your calls, and the Scenario Lab shows what could happen to your money.',
    placement: 'bottom',
  },
  {
    id: 'search',
    target: '.search',
    title: 'Find any market',
    body: 'Search for a coin, a currency pair or a stock by name or ticker. Pick one and the chart switches to it straight away.',
    placement: 'bottom',
  },
  {
    id: 'header',
    target: '.chart-header .ch-left',
    title: 'The market at a glance',
    body: 'The name, the latest price and how much it has moved. The price updates live, about once a second.',
  },
  {
    id: 'timeframes',
    target: '.tf-seg',
    title: 'Pick a timeframe',
    body: 'Each candle can be one minute up to one day. Shorter timeframes show detail, longer ones show the trend.',
    keys: '1 – 6',
  },
  {
    id: 'chart',
    target: '.chart-area',
    title: 'Explore the chart',
    body: 'Drag to move through time, scroll or pinch to zoom, and hover or tap to read any candle. Floors and ceilings are marked in plain words, and missing data is shaded so it never hides.',
    keys: 'Double-click to reset',
    placement: 'left',
    pad: 4,
  },
  {
    id: 'summary',
    target: '.summary-bar',
    title: 'What is happening, in one line',
    body: 'A plain-English summary of the chart you are looking at, so you don’t have to read every candle.',
  },
  {
    id: 'sidebar',
    target: '.sidebar',
    title: 'Insights, watchlist and feed health',
    body: 'Market shows insights and the markets you watch. Feed health shows how every live update was handled, so you can tell a quiet market from a broken feed.',
    placement: 'left',
  },
  {
    id: 'mode',
    target: '[aria-label="Chart mode"]',
    title: 'Simple or Pro',
    body: 'Simple keeps things clean. Pro adds drawing tools (trend lines, levels, zones, notes) and indicators.',
    keys: 'P',
    placement: 'bottom',
  },
  {
    id: 'command',
    target: '.cmd-btn',
    title: 'Do anything from the keyboard',
    body: 'The command bar jumps to a market, a timeframe or a view in a few keystrokes.',
    keys: 'Ctrl K  ·  ⌘K',
    placement: 'bottom',
  },
  {
    id: 'help',
    target: '[aria-label="Keyboard shortcuts"]',
    title: 'Help is always here',
    body: 'Every keyboard shortcut is listed here, and you can take this tour again from the same place.',
    keys: '?',
    placement: 'bottom',
  },
  {
    id: 'done',
    title: 'You’re all set',
    body: 'That’s the tour. Pick a market and start exploring. Nothing you do here can cost you money.',
  },
];
