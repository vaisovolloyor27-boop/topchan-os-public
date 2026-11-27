CREATE TABLE market_rates (
  currency text PRIMARY KEY,
  usd_rate numeric(18,8) NOT NULL CHECK(usd_rate>0),
  quoted_at timestamptz NOT NULL
);
