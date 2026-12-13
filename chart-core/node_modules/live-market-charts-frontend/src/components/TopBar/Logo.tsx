import { navigate } from '../../lib/router';

// DECISION: product name "Plainchart" (plain-English charts); simple wordmark + mark, no external assets.
export function Logo() {
  return (
    <a
      href="/home"
      className="logo"
      aria-label="Plainchart home"
      onClick={(e) => {
        e.preventDefault();
        navigate('/home');
      }}
    >
      <span className="logo-txt">
        Plainchart
        <small>Live markets</small>
      </span>
    </a>
  );
}
