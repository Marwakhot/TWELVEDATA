// "Ask in a sentence": an LLM on the backend fills the Build card, then the usual simulation runs.
import { IconArrowRight, IconSparkles } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useScenario } from '../../store/useScenario';

const EXAMPLES = [
  '5,000 AED in Ethereum for a month, sell if it drops 10%',
  '$1000 in Solana for a day if the market goes wild',
  '10k dirhams in Bitcoin for a week, take profit at 20%',
];

export function AskBox() {
  const enabled = useScenario((s) => s.askEnabled);
  const asking = useScenario((s) => s.asking);
  const askError = useScenario((s) => s.askError);
  const askedAs = useScenario((s) => s.askedAs);
  const checkAsk = useScenario((s) => s.checkAsk);
  const ask = useScenario((s) => s.ask);
  const [text, setText] = useState('');

  useEffect(() => {
    void checkAsk();
  }, [checkAsk]);

  if (!enabled) return null;

  return (
    <section className="card scn-ask rv" aria-labelledby="scn-ask-h" style={{ ['--d' as string]: '0.06s' }}>
      <form
        className="scn-ask-row"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text);
        }}
      >
        <IconSparkles size={18} aria-hidden="true" className="scn-ask-ico" />
        <label id="scn-ask-h" htmlFor="scn-ask-in" className="sr-only">
          Describe your scenario in a sentence
        </label>
        <input
          id="scn-ask-in"
          className="scn-ask-in"
          placeholder={`Try: "${EXAMPLES[0]}"`}
          value={text}
          maxLength={500}
          onChange={(e) => setText(e.target.value)}
          disabled={asking}
        />
        <button type="submit" className="btn btn-dark" disabled={asking || text.trim().length < 3}>
          {asking ? 'Reading…' : 'Run'} <IconArrowRight size={16} aria-hidden="true" />
        </button>
      </form>
      {askedAs.length > 0 && !asking && (
        <div className="scn-ask-as">
          <span className="field-lbl">Read as</span>
          {askedAs.map((c) => (
            <span key={c} className="chip on">
              {c}
            </span>
          ))}
          <span className="hint">Change anything in the card below.</span>
        </div>
      )}
      {askedAs.length === 0 && !askError && (
        <div className="scn-ask-as">
          {EXAMPLES.slice(1).map((ex) => (
            <button key={ex} type="button" className="chip" onClick={() => (setText(ex), void ask(ex))} disabled={asking}>
              {ex}
            </button>
          ))}
        </div>
      )}
      {askError && (
        <div className="error-line" role="alert">
          {askError}
        </div>
      )}
    </section>
  );
}
