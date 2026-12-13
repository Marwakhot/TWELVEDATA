// "Past ◂◂ Now" label shown under the time axis while the intro sweep runs. The sweep itself is
// ChartController.playIntro (an animated setVisibleLogicalRange: the chart stays interactive).
import { useChart } from '../../store/useChart';

export function IntroLabel() {
  const running = useChart((s) => s.introRunning);
  if (!running) return null;
  return (
    <div className="intro-label" aria-hidden="true">
      Past <span className="intro-arrows">◂◂</span> Now
    </div>
  );
}
