export type Usage = { input: number; output: number };
export type Rates = { inputPerMillion: number; outputPerMillion: number };
export type Allowance = { calls: number; tokens: number; usd: number };
export function cost(usage: Usage, rates: Rates) {
  return (
    (usage.input * rates.inputPerMillion +
      usage.output * rates.outputPerMillion) /
    1e6
  );
}
// Reserve before I/O. Unmetered and ambiguous failures keep their reservation.
export function ledger(cap: Allowance, rates: Rates) {
  if (
    !Number.isSafeInteger(cap.calls) ||
    !Number.isSafeInteger(cap.tokens) ||
    ![
      cap.calls,
      cap.tokens,
      cap.usd,
      rates.inputPerMillion,
      rates.outputPerMillion,
    ].every((v) => Number.isFinite(v) && v > 0)
  )
    throw Error("Invalid usage budget");
  let calls = 0,
    tokens = 0,
    usd = 0,
    unknown = 0,
    overrun = false;
  const valid = (u: Usage) =>
    [u.input, u.output].every((n) => Number.isSafeInteger(n) && n >= 0);
  return {
    snapshot: () => ({ calls, tokens, usd, unknown, overrun }),
    reserve(upper: Usage) {
      if (!valid(upper) || !upper.input || !upper.output)
        throw Error("Invalid token reservation");
      const n = upper.input + upper.output,
        price = cost(upper, rates);
      if (
        overrun ||
        calls >= cap.calls ||
        tokens + n > cap.tokens ||
        usd + price > cap.usd + 1e-12
      )
        throw Error("Model budget exhausted");
      calls++;
      tokens += n;
      usd += price;
      unknown++;
      let settled = false;
      return (actual: Usage) => {
        if (settled || !valid(actual)) throw Error("Invalid usage settlement");
        settled = true;
        unknown--;
        tokens += actual.input + actual.output - n;
        usd += cost(actual, rates) - price;
        if (actual.input > upper.input || actual.output > upper.output)
          overrun = true;
      };
    },
  };
}
