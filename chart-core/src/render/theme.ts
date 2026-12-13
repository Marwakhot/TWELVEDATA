export interface Theme {
  background: string;
  grid: string;
  axisLine: string;
  text: string;
  textStrong: string;
  up: string;
  down: string;
  line: string;
  areaTop: string;
  areaBottom: string;
  /** Text colour on top of the coloured last-price tag. */
  tagText: string;
  crosshair: string;
  crosshairLabelBg: string;
  crosshairLabelText: string;
  fontFamily: string;
  /** CSS px */
  fontSize: number;
}

export const darkTheme: Theme = {
  background: '#0f1117',
  grid: 'rgba(255,255,255,0.06)',
  axisLine: 'rgba(255,255,255,0.14)',
  text: 'rgba(230,233,240,0.62)',
  textStrong: 'rgba(230,233,240,0.92)',
  up: '#26a69a',
  down: '#ef5350',
  line: '#4c8dff',
  areaTop: 'rgba(76,141,255,0.32)',
  areaBottom: 'rgba(76,141,255,0.02)',
  tagText: '#ffffff',
  crosshair: 'rgba(230,233,240,0.45)',
  crosshairLabelBg: '#363c4e',
  crosshairLabelText: '#ffffff',
  fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  fontSize: 11,
};

export const lightTheme: Theme = {
  background: '#ffffff',
  grid: 'rgba(15,17,23,0.06)',
  axisLine: 'rgba(15,17,23,0.16)',
  text: 'rgba(15,17,23,0.55)',
  textStrong: 'rgba(15,17,23,0.9)',
  up: '#089981',
  down: '#e0383e',
  line: '#2962ff',
  areaTop: 'rgba(41,98,255,0.24)',
  areaBottom: 'rgba(41,98,255,0.01)',
  tagText: '#ffffff',
  crosshair: 'rgba(15,17,23,0.4)',
  crosshairLabelBg: '#131722',
  crosshairLabelText: '#ffffff',
  fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  fontSize: 11,
};
