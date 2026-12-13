import { TAB_CLASSES, TAB_LABEL, useMarket } from '../../store/useMarket';

export function MarketTabs() {
  const active = useMarket((s) => s.activeClass);
  const markets = useMarket((s) => s.markets);
  const selectClass = useMarket((s) => s.selectClass);
  return (
    <nav className="market-tabs" role="tablist" aria-label="Markets">
      {TAB_CLASSES.map((cls) => {
        const m = markets.find((x) => x.class === cls);
        const closed = m ? !m.open : false;
        return (
          <button
            key={cls}
            role="tab"
            aria-selected={active === cls}
            className={active === cls ? 'active' : ''}
            onClick={() => selectClass(cls)}
            title={closed ? `${TAB_LABEL[cls]}: market closed` : TAB_LABEL[cls]}
          >
            {TAB_LABEL[cls]}
            {closed && (
              <span className="closed-dot" aria-label="closed">
                <span className="sr-only">(closed)</span>
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
