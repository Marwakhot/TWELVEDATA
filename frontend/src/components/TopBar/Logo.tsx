import { navigate } from '../../lib/router';

// DECISION: product name "Openbell"; simple wordmark + mark, no external assets.
export function Logo() {
  return (
    <a
      href="/home"
      className="logo"
      aria-label="Openbell home"
      onClick={(e) => {
        e.preventDefault();
        navigate('/home');
      }}
    >
      <span className="logo-txt">
        Openbell
        <small>Live markets</small>
      </span>
    </a>
  );
}
