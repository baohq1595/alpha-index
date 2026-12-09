# Attention radar: proposal

Prepared 7 Dec 2026, revised the same day after the owner's scope:

- **Universe: altcoins with a market cap ≥ $10M and < $1B** (owner decision 8 Dec 2026; the first build used ≥ $5M and
  < $100M). That leaves out the large caps.
- **Inputs: trading data only.** Exchange data (volume, trades, taker flow, open interest, funding, liquidations,
  order book, supply). No social media, search or "trending" lists.

This is a proposal to agree on before any build. Nothing here is coded yet. The research behind it is in
`docs/research/attention-2026-12/` (report "Attention spikes flag risk, not profit" plus three sourced notes).

## The idea in one paragraph

Every hour, the desk checks which small-cap coins suddenly trade far more than usual: more volume, more trades, more
open interest, aggressive buyers or sellers. It ranks them in a **Radar** list on the web app, says in plain trading
facts why each one is there, and labels what kind of event it looks like (breakout, blow-off, flush, quiet build, new
listing, pump risk). A coin on the radar is **something to look at, not a buy signal.** It becomes a trade suggestion
only when a family that has passed the ledger fires on it. Until then the radar stops me chasing pumps and feeds one
honest event study that tells us which kind of small-cap attention, if any, pays after costs.

## What the evidence says about small caps

Small caps are exactly where attention effects are strongest. They are also where costs and pumps are worst. The
research does not support "buy the spike". It points the other way:

| Finding | Number | What it means for a $5M–$100M coin | Source |
|---|---|---|---|
| A volume spike on a coin that **can't be shorted** is followed by underperformance | −0.50%/day for the busiest vs the quietest, next day; gone once margin is on | Spot-only and Alpha small caps: a spike is a reason **not** to buy | Garfinkel et al. 2025, Binance 2018–21 |
| Small, illiquid coins **reverse** week to week; large coins continue | t = −7.31 for small coins | The natural hypothesis on small-cap perps is a **fade**, not a chase | Fičura 2023 |
| Reversal is biggest in low-volume pairs | 1.22%/day gross, equal-weighted; nothing significant value-weighted after costs | The edge, if any, lives where costs are highest | Bianchi, Babiak & Dickerson |
| Pumps peak in about 70 s and mostly reverse within an hour | +25% price, 148× volume in 70 s | By the 1h close, a pump is usually over; chasing it is the losing trade | Li, Shin & Wang |
| New listings fade | Median −11.5% at 7 days; the hottest turnover quintile −23.5% in week one | The best-sampled attention effect, and most new listings are small caps | Earlier research, binance-listing-study |
| Open interest build + price | 43–53% continuation in every case: no direction, but a bigger range | Use OI for stop width and size, not for direction | MarketTrace |
| Wash trading | Over 70% of volume on unregulated venues (2019–20) | Use Binance's own volume only; check trade count and trade size | Cong et al. |

Caveats: every academic sample ends by 2022, and no study tests 1h–1d volume spikes on small-cap USDT-M perps net of
costs. That gap is what the event study (§5) fills.

So:

1. **Show attention, don't trade it blindly.** The list tells me where the action is in small caps.
2. **Protect first.** On spot-only and Alpha coins, a spike blocks buying. On perps, a blow-off blocks chasing.
3. **The main hypothesis is the fade.** Short small-cap perps after a blow-off or into a new-listing fade, with
   squeeze controls. Chase is tested on the same events, so the data decides.
4. **Costs per coin, not a flat fee.** A $20M coin's spread and book depth decide whether any edge survives.

## 1. Universe: the `small_cap` band

- **Market cap = circulating supply × price, from Binance itself:**
  - USDT-M perps: `CMCCirculatingSupply` from `/futures/data/openInterestHist`, which the desk already calls for OI.
  - Alpha tokens: `marketCap` from the Alpha token list.
  - Spot-only coins: Binance's product list carries circulating supply, but it is an unofficial endpoint and
    unverified, so it needs a check.
- **Band with hysteresis**, refreshed daily, stored as point-in-time rows in `universe_members` (`small_cap@<venue>`):
  - enter at ≥ $10M and < $1B;
  - leave below $10M or above $1B: no margin, by owner decision 8 Dec 2026, so the band holds only coins in that range.
    (The first build entered at $5M–$100M and left below $4M or above $120M.)
- Large caps are excluded automatically, because they are over $1B.
- **First build step (AR-0) counts how many perps, spot pairs and Alpha tokens fall in the band.** I can't say yet
  whether that is 50 or 300.

**Trading floors** (scaled for small caps; the old $5M volume floor would empty the band):

- 24h quote volume ≥ $1M; spread ≤ 30 bp and ±2% book depth ≥ $20k (from `depth_samples`);
- perps: coin OI ≥ $1M;
- not a stablecoin, leveraged token or stock token; no delisting notice;
- listed under 30 days: longs refused, as the event rules already say. A new listing gets its own label (below).
- Size cap: a trade's notional is at most 5% of the ±2% depth, whatever the risk engine's size says.

## 2. Detection: what makes a coin show up

All features come from the analysis worker on **closed** bars (the no-future rule stays). This is a new analysis
version, `analysis@1.1.0`. Every input is exchange data.

| Feature | Definition | Why |
|---|---|---|
| `rvol_tod_1h` | This 1h bar's quote volume ÷ median of the **same UTC hour** over the previous 20 days | Without it, the Asia/US open looks "unusual" every day |
| `rvol_1d` | Daily quote volume ÷ median of the previous 20 days, current bar excluded | Today's `volXAvg` includes the bar itself and uses a mean, which hides spikes |
| `trades_x` | Trade count ÷ 20-bar median | Many traders, or a few prints? |
| `avg_trade_x` | (quote volume ÷ trades) ÷ its 20-bar median | Trade size jumps while the count stays flat: a whale or wash prints |
| `taker_share` | Taker-buy quote ÷ quote volume | Who is aggressive: buyers or sellers |
| `turnover_mcap` | 24h quote volume ÷ market cap | A $20M coin trading $40M a day is a different animal |
| `oi_chg_24h` | Open interest **in coins** (not USD), change over 24h | USD OI moves with price; coin OI is new positions |
| `funding` | Last settlement, per 8h | Crowding on one side; shorts paying during a pump |
| `liq_1h` | Long and short liquidations in the last hour | Forced flow; a squeeze or flush in progress |
| `move_atr` | Bar change ÷ ATR(14) | How big the price move is |
| `xs_rank` | Rank of `rvol` within the band at this close | "Top 20 right now" |

**An event fires** at a 1h close when `rvol_tod_1h` ≥ 4, or at a 1d close when `rvol_1d` ≥ 3, and the coin passes the
floors. Small caps are noisy, so these thresholds sit higher than the usual 3×. Every event is stored append-only,
with `final_at`, like structure events. The list also shows the band's top 20 by `xs_rank` even without an event.

**Labels.** One per event. A label describes what happened; it is not a direction call.

| Label | Rule (frozen in `attention@1.0.0`) | What it means |
|---|---|---|
| Blow-off | `move_atr` ≥ 3, `taker_share` ≥ 0.6, coin OI up, funding ≥ 0.05%/8h or a long upper wick | Late crowd. Don't chase; prime fade candidate on perps |
| Breakout on volume | Close beyond Donchian 20, `rvol` ≥ 4, `trades_x` ≥ 2 (broad participation), coin OI up | Continuation candidate; tested against the fade |
| Flush | Coin OI −8% or more in 24h, price down, long liquidations | Forced sellers out; a bounce candidate (the lead on majors, untested on small caps) |
| Quiet build | Coin OI +15% or more in 24h, `move_atr` < 1 | Positions loading; expect a bigger range |
| New listing | Listed under 30 days, `turnover_mcap` in the band's top quintile | Hot new listings fade most (−23.5% in week one); shorts only |
| Pump risk | `avg_trade_x` ≥ 3 with `trades_x` < 1.5, or spot-only / Alpha with `rvol` ≥ 4 | Thin, possibly manipulated. Block buying; review open longs |

## 3. On the web app

A new **Radar** tab in the left panel, beside the universe list. It refreshes at each 1h close. The forming bar can be
shown greyed as "unconfirmed", but nothing acts on it.

| Coin | Label | Rank | RVOL | Trades× | Taker | OI 24h | Funding | Move | Mcap · Vol 24h | Cost | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `binance-usdm:XYZUSDT` | Blow-off | 1 | 7.4× | 5.1× | 72% | +31% | +0.11% | +4.2 ATR | $38M · $61M | 18 bp | Candidate · `attn_fade@1.0.0` (paper) |
| `binance-usdm:ABCUSDT` | Breakout | 4 | 4.6× | 3.2× | 60% | +12% | +0.02% | +1.9 ATR | $74M · $22M | 9 bp | Watch |
| `binance-alpha:QRS` | Pump risk | 2 | 9.0× | 1.2× | 81% | — | — | +6.0 ATR | $11M · $9M | — | Blocked: Alpha is watch only |

(The rows are made-up examples of the layout. "Cost" is the estimated round trip for the default size: fees plus
half the spread plus book impact, from `depth_samples`.)

**Status** is the honest part:

- **Watch**: attention, but no family that is on paper or promoted says anything. No suggested trade.
- **Candidate · family@version (status)**: a paper or promoted family fired on this coin. The card shows its entry,
  stop and target as level IDs, as cards do today.
- **Blocked: reason**: the risk engine would refuse (chase rule, listing age for longs, delisting, unlock, depth,
  Alpha). A chase block is hard: no ticket can place a long on that coin until it ends.

**Click a row:**

1. The chart loads that coin with the event marked, and the snapshot gets an `attention:` line.
2. The right panel shows "Why it's on the radar" as trading facts only: volume vs usual, trades, taker share, OI,
   funding, liquidations, book depth and cost. Below that are this coin's past radar events and what happened after
   (+1d, +3d), so I build a feel for it.
3. **Candidate**: "Open ticket" pre-fills the trade ticket from the family's exit template. The risk engine sizes it,
   and the depth cap applies. I press Place, as today.
4. **Watch**: "Open ticket" opens an empty manual ticket. The trade is tagged `origin: radar:<event id>`, so the
   journal shows later whether my radar-inspired trades make money. **Owner decision, 7 Dec: allowed, with a 0.25%
   risk cap** (a stop-out loses at most 0.25% of equity; the depth cap still applies). The journal reviews these after
   30 tagged trades, and raising the cap is then an owner decision.

**Alerts:** the inbox (and Telegram, where it works) gets a message only for a new Candidate, or when a coin I hold
gets a Blow-off, Flush or Pump-risk label. Watch rows send nothing.

**Copilot:** it reads the same `attention:` line and can explain it when asked. It never sets anything. No new LLM
job, so no new cost.

### Long potential score (owner request, 8 Dec 2026; not tested yet)

The list is sorted by a **long potential** score (`potential@1.1.0`, `packages/radar/src/potential.ts`): from "could
enter long early and make money" at the top down to "possible rug, flush, or the move is over" at the bottom. It is a
points table over the facts the radar already has at the last closed 1h bar, plus the coin's daily trend from its
stored closed 1d bars. Every point it gives or takes is a reason in the chip's tooltip.

- **Adds points:** quiet build or breakout label; 1-3 hours into the move and under +10%; many traders at a normal
  trade size; buyers ahead but not in a frenzy; new open interest while price rises calmly; shorts paying funding into
  a rise; a rising daily trend near its 30-day high but not stretched; cheap to trade.
- **Takes points:** a rule blocks longs; pump risk, flush, blow-off, new listing; a sharp drop with open interest
  leaving; long liquidations; whale-size prints; 10% or more off the move's high; +30% already in the move or +150% in
  30 days; a long run; crowded funding; a long upper wick; a broken or falling daily trend; expensive to trade; can't be
  shorted.
- **Tiers:** Early (40 or more), Building (15 to 39), Neutral, Late (-15 or less), Avoid (-40 or less, or any rug,
  flush or pump sign, or a block). A pop inside a falling daily trend is never Early.
- **Honest status:** the research above says chasing small-cap spikes has lost on average. The score orders what to
  look at; it does not say a long will pay. **Before relying on it, the event study (§5) scores it:** forward returns
  net of per-coin costs by score decile and by tier, on the hold-out. Until then the panel marks it "untested", and a
  change to any number is a new version.
- **1.1.0 (9 Dec 2026), from a replay of the first 25 stored radar hours** (7-9 Dec, 1,600 rows with a frame, 119
  coins; `apps/server/scripts/radar-potential-replay.ts`, read-only on market.db, forward returns from 1h closes):
  - A coin with no frame at the hour was scored from its last event's facts, up to 24 h old (ACT showed the same
    numbers for 13 hours on 8 Dec). Now: no score until a frame is back.
  - The breakout bonus counts for 2 hours after the breakout bar. Fresh breakouts beat the hour's average by +2.7%
    over the next 4 h (52 rows, 26 coins); breakouts 3-24 h old lagged it by -0.9% (30 rows, 5 coins).
  - A pop that faded was invisible: once the run ends its fields reset, so MARSCOIN 13% under its 24 h high scored 0.
    Now -20 at 8% under the 24 h high after an attention event, -30 at 15%.
  - What the replay says overall (thin: two days, one market mood): the score ranks a little (per-hour rank
    correlation with the 4 h return +0.06, positive in 15 of 21 hours). Building beat the hour by +1.3% over 4 h and
    +7.8% over 24 h; Avoid lagged it by -0.9% and -2.2%. **Early did worst** (-4.5% over 4 h, 9 rows, about 7 coins),
    and the points for a daily uptrend, new OI on a calm rise and shorts paying funding went with below-average 4 h
    returns, while the daily-downtrend penalty did not. Not changed on two days of data: **re-run the replay when
    there are two weeks of radar hours** and decide then on the Early tier, the daily-trend cap and those weights.

## 4. Protection rules (no edge needed, can ship first)

- **`ATTN_CHASE` (risk engine):** refuse a new long within 24h of a Blow-off or Pump-risk label. **Owner decision,
  7 Dec: hard block, with no override.** This applies to every source, including the normal desk ticket, not only the
  radar. Shorts and exits are not affected. The ticket shows the reason and when the block ends. The 24h window and
  the labels are config, so changing to an override later needs no code change.
- **No buying spikes on coins that can't be shorted:** spot-only and Alpha small caps with an event in the last 24h
  are blocked for longs. Alpha stays watch-only anyway (F11). When an Alpha token gets a perp, it becomes shortable
  and joins the perp band after the 30-day listing rule.
- **Wider stop, smaller size on OI builds:** with coin OI up, the stop's ATR multiple scales by the expected range
  ratio (capped at 1.0–1.3×). Risk per trade stays the same, so the size drops.
- **Squeeze guard for shorts:** no short when funding is already ≤ −0.10%/8h (shorts paying hard), and the stop sits
  above the spike high plus 0.5 ATR. The existing liquidation-distance check still applies.
- **Depth cap:** notional at most 5% of the ±2% book depth.
- `vol_anomaly` stays a guardian alert on held positions.

## 5. The event study (before any new family)

The design is fixed and committed before anyone looks at results:

- **Universe:** every USDT-M perp whose point-in-time market cap was in the band, **including delisted perps**.
  Small caps get delisted often, and leaving them out would flatter the results.
- **Data (all free, all exchange data):**
  - 1h and 1d klines with trade count and taker-buy volume (data.binance.vision, from 2019-12);
  - coin OI from the daily `metrics` archive (5-minute rows, from 2020-09 for BTC; later for alts);
  - funding from the monthly archive.
- **Historical market cap (owner decision, 7 Dec: free year only):**
  - The band uses CoinGecko's daily historical market cap on the free Demo key, which holds 1 year. This is
    exchange-price data, not social.
  - So the study window is the **last 12 months** (about Dec 2025 to Nov 2026). No approximation from today's supply
    is used for earlier years.
  - Each perp is mapped to its CoinGecko id once. Coins delisted from Binance inside the year usually still have
    CoinGecko history; the ones that don't are listed in the report, not dropped silently.
  - The daily market-cap job (AR-3) keeps the band history growing from now on. The study can be re-run on a longer
    window later without paying.
- **Events:** the §2 rules on closed **4h and 1d** bars. 1h is for the live list only: it adds trials, and on small
  caps the cost per trade eats more of any edge.
- **Outcome:** return from the next bar's open at +4h, +1d, +3d, +7d. Scored for **chase and fade** on the same events,
  net of **per-coin costs**: fees, half the spread, and book impact at the default size from that coin's depth, plus
  real funding. A flat 10 bp would flatter small caps.
- **Placebo:** 1,000 random entry times in the same coins and months. Errors are clustered by date, because spikes
  come in market-wide waves.
- **Splits:** by label and by cap sub-band ($5–25M, $25–100M). With one year of data there is no split by year.
- **Hold-out:** design on the first 8 months, then run once on the last 4. One year is a small sample, so the report
  gives confidence intervals per cell. A cell with fewer than 50 events is reported as "too few", not as a result.
- **Trials:** every cell counts. 2 bar sizes × 2 sides × 4 horizons = 16 before any label split, so the deflated-Sharpe
  bar is already high. No threshold sweeps.

**Expected result** (the research's honest guess): chase loses. The fade may show up gross, and whether it survives
small-cap costs and squeezes is the real question. A null still closes the idea cheaply and is written down.

## 6. Candidate families (built only if the study supports them)

At most three, each one trial, registered in `research`:

| Family | Rule sketch | Why this one |
|---|---|---|
| `attn_fade@1.0.0` | `small_cap` perps after a Blow-off: short at the first 1h close back below the spike bar's midpoint; stop above the spike high + 0.5 ATR; target 2R or the 20-bar VWAP; time stop 72h; squeeze guard | Small coins reverse; a volume spike on a crowded small cap is the classic setup |
| `listing_fade@1.0.0` | New perp listings in the band whose turnover is in the top quintile in days 1–7: short on the first daily close below the listing-day midpoint; stop above the listing high; hold up to 14 days | The best-sampled attention effect (−11.5% median at 7d), and most new listings are small caps |
| `attn_breakout@1.0.0` | Breakout on volume with broad participation (`trades_x` ≥ 2) and coin OI up: long at the next 1h open; stop 2 ATR(1h); 2R or 72h | The chase case, tested honestly so the data decides |

## 7. Data to collect (trading data only, from now)

| Collector | Every | Stores | Why now |
|---|---|---|---|
| Market cap band | daily | Circulating supply and market cap per coin (Binance `CMCCirculatingSupply`, Alpha `marketCap`) | Point-in-time band membership; Binance keeps only 30 days |
| Alpha token list snapshot | 15 min | `price`, `volume24h`, `count24h`, `liquidity`, `marketCap`, `listingCex` | Nothing archives Alpha trading activity; graduation is the moment a coin becomes tradeable |
| Liquidations (`!forceOrder@arr`) | 5-min sums | Count and notional per side | No Binance USDT-M liquidation archive. The stream undercounts (largest per second only), so it is labelled that way |
| Coinalyze intraday archive | daily | Cross-exchange OI, liquidations and buy volume bars it is about to delete | Already a context source; its intraday history is deleted after about 2 months |

Not collected, by owner decision: CoinGecko/CMC trending, X, Google Trends, LunarCrush, DEX Screener boosts, holder
counts as a signal.

## 8. Build order (later, when agreed)

| Step | What | Depends on |
|---|---|---|
| AR-0 | Band census: count perps, spot pairs and Alpha tokens in $5M–$100M today; check that spot supply can be read | — |
| AR-1 | Store trade count in `candles` (migration). `metrics` archive loader for coin OI history, including delisted perps; check its columns against 30 days of REST data | — |
| AR-2 | Worker features in `analysis@1.1.0` (table in §2), with fixtures and cross-check as usual | AR-1 |
| AR-3 | Daily market-cap job and the `small_cap@<venue>` universe with hysteresis | AR-0 |
| AR-4 | `packages/radar`: detector, floors, labels, rank, per-coin cost estimate; `attention_events` table (append-only, `final_at`); job at each 1h/1d close | AR-2, AR-3 |
| AR-5 | Collectors in §7 | — (start early) |
| AR-6 | Web Radar tab, `/api/radar`, row → chart + facts + past events; ticket origin tag; alerts | AR-4 |
| AR-7 | Protection rules from §4 | AR-4 |
| AR-8 | Event study tool (Python research sidecar): CoinGecko id map and 1 year of daily market cap (free Demo key), pre-registration file committed first, then the report | AR-1, AR-2 |
| AR-9 | Families from §6 that the study supports, then the normal gate | AR-8 |

AR-0 to AR-7 give a working radar and the protection rules without claiming any edge. AR-8 and AR-9 are evaluation
work, in a separate session.

## Open decisions for the owner

1. ~~**Historical market cap for the event study.**~~ Decided 7 Dec: the free year only (§5).
2. ~~**Manual trades from Watch rows.**~~ Decided 7 Dec: allowed, tagged, at a 0.25% risk cap (§3).
3. ~~**The `ATTN_CHASE` override.**~~ Decided 7 Dec: hard block, no override (§4).

All open decisions are settled. The plan is ready to build from AR-0.
