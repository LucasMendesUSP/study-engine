import type { Quote } from '../../../orchestrator/CONTRACTS.ts';

/**
 * Filters quotes matching `target` or `'any'` placement, sorted deterministically
 * by `order ASC` and `id ASC`.
 */
export function filterQuotesByPlacement(
  quotes: Quote[],
  target: 'home' | 'end_session',
): Quote[] {
  return quotes
    .filter((quote) => quote.placement === target || quote.placement === 'any')
    .sort((a, b) => {
      if (a.order !== b.order) {
        return a.order - b.order;
      }
      if (a.id < b.id) return -1;
      if (a.id > b.id) return 1;
      return 0;
    });
}

/**
 * Selects a quote from the circular queue for `target` placement using modulo wrap-around.
 * Returns a deterministic fallback quote when no matching quotes exist.
 */
export function selectCircularQuote(
  quotes: Quote[],
  target: 'home' | 'end_session',
  index: number,
  fallbackText: string,
): { quote: Quote; nextIndex: number } {
  const filtered = filterQuotesByPlacement(quotes, target);
  const len = filtered.length;

  if (len === 0) {
    return {
      quote: {
        id: `__fallback_${target}__`,
        order: 0,
        placement: target,
        text: fallbackText,
      },
      nextIndex: 0,
    };
  }

  const normalizedIndex = ((Math.trunc(index) % len) + len) % len;
  const selected = filtered[normalizedIndex];
  if (selected === undefined) {
    return {
      quote: {
        id: `__fallback_${target}__`,
        order: 0,
        placement: target,
        text: fallbackText,
      },
      nextIndex: 0,
    };
  }

  return {
    quote: selected,
    nextIndex: (normalizedIndex + 1) % len,
  };
}
