# Study note: Lance Beggs, "The YTC Price Action Trader" (2010)

Purpose: let an engineer judge whether a coded "candle patterns / price action" backtest is faithful to this author's method.
Source: `Lance-Beggs.pdf` from khobregan-sarmaye.com (a redistributed copy with "ForexWinners.net" watermarks; Nitro Pro, 2021).
Page references are PDF page numbers (p.N). The book's own page numbers restart in each volume, so they are not used here.

## 0. What was read

- PDF: 624 pages. It has a text layer and is not a scan. `pdftotext -layout` gave about 715k characters after removing the watermark and header lines.
- Image-only pages: p.1 (cover) and p.525-527 (screenshots of the trading platform). All other pages have text. Figures (charts and diagrams) are images, but the text around them describes each one.
- I read the full extracted text from p.1 to p.624 in order: all six volumes and all 18 chapters, including the money-management, psychology, procedures-manual and trader-development volumes.
- I also looked at a sample of figure pages as images to check the definitions: p.180-181 (candle classification), p.257-258 (where stops go), p.620 (setups poster).
- The extracted text was enough. No OCR was needed.

## 1. Book identity

| Item | Value |
|---|---|
| Title | *The YTC Price Action Trader* (YTC = YourTradingCoach.com) |
| Author | Lance Beggs, a former military helicopter pilot and aviation-safety specialist. He is self-taught and names Elder, Tharp, Douglas, Raschke, Seiden, Toni Hansen, Don Miller and Brett Steenbarger as influences (p.15). |
| Edition | © 2010. One PDF that bundles the full six-volume ebook series: Vol 1 Introduction, Vol 2 Markets & Market Analysis (ch. 2-3), Vol 3 Trading Strategy (ch. 4-6), Vol 4 Your Trading Business (ch. 7-14), Vol 5 Trader Development (ch. 15-17), Vol 6 Conclusion (ch. 18). A separate add-on, *YTC Scalper*, is referenced but is not in this PDF. |
| Pages | 624 (PDF) |
| Primary market | 6B (British pound FX futures, equivalent to GBP/USD). He also trades YM (e-mini Dow) and TF (e-mini Russell). Earlier he traded spot GBP/USD (p.13-14). |
| Timeframes in the book | Higher TF **30 min** (gives structure), trading TF **3 min** (trend and setups), lower TF **1 min** (entry and exit timing). Alternative set: 60 / 5 / 1 min, which he says spot GBP/USD always needs (p.79-81). He glances at the daily chart before the session. |
| Higher-TF context | The 30-min chart gives the support/resistance "framework". The daily chart is used only for distant levels, for example a T2 target when the 30-min chart has no level overhead (p.266). |
| Style | **Intraday, discretionary.** He calls it "swing trading", but he means swings on the 3-min chart: about 1-2 setups per hour (p.256), traded in a 3-hour window after the UK open (p.544). He trades one instrument at a time (p.462). |
| Other timeframe sets shown in ch. 6 | GBP/USD 60/15/5 min; **EUR/USD daily / 4h / 1h**; **EUR/JPY weekly / daily / 4h**; SPY and WDC weekly / daily / 1h; stocks 1h / 5m / 1m; ES and TF 30/5/1 and 5m/1m/20-tick (p.456-473). He says these are demonstrations, not recommendations (p.476). |

## 2. Core thesis, and where candles fit

**Thesis (ch. 2, p.22-59).**
- Charts, patterns and indicators are "the shadows" (he borrows Plato's cave). They are effects. The cause is traders making decisions.
- Price moves when one side transacts with more *urgency* than the other. This is order-flow imbalance, not simply more buyers than sellers.
- Individual decisions cannot be predicted. Decisions made under stress are fairly predictable: a trader in a losing trade, or watching profit drain away, will eventually exit.
- So the edge is to **find where a group of traders will be trapped or proven wrong, and enter at or just before the point where their exits (stops) start**. Their exit order flow carries your trade (p.49, p.217-222).
- He summarises the method as "find the losers on the chart" (p.49).

**How candles are used.**
- Candle patterns are **never a standalone signal**. He says plainly that no rule of the form "pattern X at location Y means Z" exists. Every pattern is unique and its meaning depends on context (p.188-189).
- In his own words, the edge comes from his read of the market, not from a pattern trigger (p.301).
- Every bar of the trading timeframe is classified into one of **nine candle types**. He uses these to read sentiment bar by bar, not to enter trades (p.180-186). Two attributes define the type:
  - *Close Position* (within the candle's own range): close in the top third = **High Close**; middle third = **Mid Close**; bottom third = **Low Close**.
  - *Close Comparison* (against the previous candle's range): close above the prior high = **Bull candle**; inside the prior range = **Range candle**; below the prior low = **Bear candle**.
  - The type names both, for example "High Close Bull" (strongly bullish) or "Low Close Bull" (weakly bullish).
  - He prefers this to classic candlestick reversal patterns because it gives a reading on every bar (p.186).
- **Classic patterns (hammer, engulfing, shooting star, doji, morning star, dragonfly doji) appear in only one place: as one kind of *lower-timeframe entry trigger*, and only after price is already inside a valid setup area** (p.286-297).
- "Pin bar" and "inside bar" never appear in the book. A pin-bar-like candle exists only as part of a **spring/upthrust**: a spike beyond support/resistance that reverses within 1-2 candles (p.288).
- Order of importance:
  1. Higher-TF S/R structure
  2. Trend on the trading timeframe, built from swing highs and lows
  3. Strength or weakness (momentum, projection, depth, failure to continue)
  4. The expected future path (six principles)
  5. Setup location
  6. Candle sentiment, used to confirm or reject the premise
  7. A lower-TF pattern, used only for entry timing
- Indicators are lagging and are support tools only. The EMA(20) or EMA(9/18) on his charts is a visual aid and **not** his trend definition (p.109-110).
- Volume and market internals are secondary, optional extras (p.151).
- He calls the approach contrarian *only selectively*: he fades crowd entries in the direction of weakness and is otherwise with the trend.

## 3. The five setups (ch. 4, p.225-251)

There are two building blocks:

- **Fading weakness**: trade against a move that shows weakness, at or just before the point where weakness gives way to strength.
- **Fading trapped traders**: trade against traders who entered late, or on a failed breakout, and must now exit.

A trade needs both:
- a setup *location*;
- weakness shown *at* that location.

### 3.1 Setup definitions

**TST: test of S/R expected to hold**
- Location and preconditions: higher-TF S/R, or the boundary of a sideways range. In a weak trend it can be a trading-TF swing high/low; he says that version is lower probability and counter-trend.
- Weakness condition: price slows, decelerates or shows rejection tails into the zone, with **no strength on the approach** (Fifth Principle). A grossly overextended move into the zone also qualifies.
- Initial stop: just beyond the far edge of the S/R zone. A tighter option is just beyond the reversal tail.

**BOF: breakout failure**
- Location and preconditions: higher-TF S/R or a range boundary, approached *with* strength so that a breakout is expected (Sixth or Fourth Principle). A counter-trend version at a swing high/low is lower probability.
- Weakness condition: weakness *after* the breakout (a stall, or no follow-through beyond the level). Two failed pushes beyond the level are a strong tell. The failure is usually back inside within **about 3-5 trading-TF bars**, and "the quicker the better" (p.229).
- Initial stop: beyond the most extreme price of the post-breakout action. He prefers beyond all recent swing points if R:R still allows it (p.261-262).

**BPB: breakout pullback ("failed BOF")**
- Location and preconditions: the same S/R as above, but price holds beyond the level and is accepted there.
- Weakness condition: the first pullback toward the broken level is weak (shallow slope, small range, tails). If a BOF fails, that failure *is* a BPB.
- Initial stop: beyond the pullback's price action, or beyond the S/R level.

**PB: simple single-leg pullback in a trend**
- Location and preconditions: an up or down trend expected to continue (First Principle).
- Weakness condition: the pullback weakens, often near a prior swing high/low area. He watches the swing-point zones but entry can come earlier.
- Initial stop: beyond the pullback extreme.

**CPB: complex pullback (several swings or long duration)**
- Location and preconditions:
  - a trend showing weakness (Second Principle);
  - or a trend that is overextended from its MA;
  - or a PB that failed without reversing the trend.
- Weakness condition: the classic form is a **3-swing retrace** whose third leg breaks the low (uptrend case) between legs 1 and 2. That traps the reversal traders, and the entry comes when the leg fails. The other form is a slow, extended pullback into prior swing support.
- Initial stop: beyond the extreme of the complex pullback.

### 3.2 Which setups suit which environment

The setup must suit the *expected future* environment (p.250, p.255):

| Expected environment | Higher probability | Lower probability |
|---|---|---|
| Steady trend | PB, CPB | |
| Weakening trend | CPB; a PB that breaks the prior swing low (uptrend case) and then fails | Plain single-leg PB; counter-trend TST/BOF at a swing high/low (manage aggressively) |
| Sideways range with an internal trend | | PB, CPB |
| Approaching higher-TF or range S/R with no sign of a breakout | TST | |
| Approaching S/R with strength (breakout likely) | BOF or BPB | |
| Range boundaries in general | BOF (breakout traders give more trapped order flow); TST if there is no strength | |

- **Counter-trend in a strong or climactic trend: avoid.**
- Wait for a deep, strong pullback, more than earlier pullbacks, followed by a weaker retest. Even then he prefers a BOF to a TST (p.250-251).
- After an S/R level holds:
  - no weakness in the trend → expect another test (PB, then TST/BOF/BPB);
  - weakness but no counter-strength → CPB, then a retest;
  - counter-strength → reversal; treat the retest as a PB in the new direction (p.252-253).

### 3.3 Trigger, entry order, stop, targets (p.257-298)

**Order of work**
1. Price enters the setup area.
2. Find the stop (where price should NOT go if the premise is right).
3. Find T1 and T2.
4. Find the entry zone.
5. Enter.

**Last Wholesale Price (LWP)**
- The breakout of the trading-TF reversal pattern or congestion inside the setup area. This is the point where the trapped traders' stops start to fill.
- Examples:
  - the low of a low-close range candle after bull candles at a retest (BPB);
  - the high of the last low-close bear candle on a second-chance BOF;
  - the high of a hammer-like candle in a PB.
- **Never enter beyond the LWP.** A missed trade is let go, or you wait for a second-chance retest (p.275-277, p.295).

**Last R:R Price (LRP)**
- The midpoint between the stop and T1. Entering there gives **1:1 reward to T1** (p.280).
- Entry zone = from the stop to whichever of LWP and LRP is closer to the stop.

**Simplified entry**
- A **stop-entry order at the LWP**, used only if R:R to T1 is at least 1:1.
- Move the order if a better LWP forms; cancel it if the setup is invalidated (p.282).
- He says this is valid and suits learners. His own entries are worked on the lower TF.

**Active entry (his own)** works the lower TF inside the entry zone with one of two methods:
- **Stall**: at least about 3 trading-TF candles unable to push beyond the zone, then a **limit order** near the S/R (p.284).
- **Pattern trigger** on the lower TF: anything that confirms short-term sentiment *and* marks a price where price should not go (p.286-290):
  - candlestick or price-bar reversal patterns;
  - spike & ledge;
  - micro double top/bottom;
  - spring/upthrust (spike beyond S/R reversed within 1-2 candles; trigger on the break of that candle's other extreme);
  - micro 3-swing retrace;
  - micro 123 top/bottom;
  - test of the breakout point;
  - expansion bar back from the MA.
- **Bracketing**: a stop order at the LWP plus a working limit order, one-cancels-the-other (p.294).
- **No market orders**, because of slippage (p.291).

**Initial stop**
- "Immediately beyond" means about **2 pips** past the level, or wider if he is less confident (p.263).
- The stop is a worst case only. He usually exits earlier.

**Targets**
- **T1** = the next trading-TF level expected to bring opposing order flow (a swing high/low or S/R), placed just inside it.
- **T2** = just before the next higher-TF S/R. If none exists (new highs), use the first stall after T1 or trail.
- In a range, T1 = T2 (p.265-269).
- Fixed 2R or 3R targets are explicitly rejected as amateur practice (p.264, p.278).

### 3.4 Trade management (p.299-318)

- **Two-part position, all in at entry, scaled out.** Part 1 exits at T1. Part 2 exits at T2, at an extended target, or on a trailing stop.
- **Exit before target in three cases** (p.302):
  1. Bar-by-bar reading shows a sentiment change that invalidates the premise.
  2. Price has not moved in your favour after a reasonable time. This is a soft **time stop**, with no number given.
  3. You are unsure.
- If you exit, either flatten at once or "work" the exit by tightening the stop and/or pulling in the target.
- **Breakeven rule.** Move the stop to breakeven when you would no longer want to be in the trade if price came back to entry. Trail it beyond new swing highs/lows, or beyond large trend candles that make new extremes.
- Part 1 is managed on the lower TF. After T1, part 2 is moved to breakeven and managed on the trading TF.
- **Tighten when R:R decays.** Example: 4 pips left to target against 16 pips at risk → tighten or take profit. He treats targets as zones (p.313).
- **Extend T2 or trail** when the trend is strong. Be quicker to take T2 in ranges (p.316).
- **Early entries** (before the LWP is hit) need aggressive management, because the trapped order flow has not started yet (p.298, p.422).
- A BOF entered before price is back across the level must be managed aggressively. Be ready to scratch and reverse into a BPB (p.232, p.358-360).
- **Re-entry** is allowed after a scratch, after taking T1, or after a stop-out, but only on a fresh valid trigger. Allow **at most two full-size losses per setup area** (p.309).
- **News:** no new trade just before a medium or high-impact release unless it will be done or well in profit by then. Flatten or tighten open trades before the release. After a news spike, wait for volatility to normalise (p.230, p.463).
- **Session opens** are treated like a freshly broken S/R level: watch the first minutes for strength or weakness (p.462).
- On US/UK holidays he skips the session unless a textbook setup appears (p.425).

## 4. Trend, swing points, S/R, strength vs weakness

**Swing high/low (p.71-74)**
- A swing high is a bar high with **two lower highs before it and two lower highs after it**. Only that pivot bar is the reference; the two neighbours do not need to be ordered.
- A run of equal highs still counts if it is bracketed by two lower highs on each side.
- A swing low mirrors this.
- He calls the rule objective, but he then **subjectively prunes** levels in choppy markets: keep only the obvious turns (p.88-90).

**S/R zones (p.75-78, p.88-96)**
- S/R comes from higher-TF swing highs and lows. Trading-TF turns are just "swing H/L".
- Other sources:
  - edges of congestion;
  - the Asian-session range in FX;
  - gaps (indices);
  - round numbers, which he uses to snap the level.
- A zone is an **area, not a line**. Typically it covers the wick plus body of the swing candle. A small candle gives its whole range. If the candle is too big, look at structure or the lower TF.
- **Best levels:** where price left with the greatest imbalance, meaning rapid rejection or a strong breakout from congestion (p.90).
- Levels further back in time matter less, though major daily or historical lows can last for years.
- Polarity flip: broken support becomes resistance and vice versa, explained by trapped and regretful traders (p.69-70).
- Market structure principles (p.86):
  - price moves inside the S/R framework;
  - a break of a framework level sends price toward the next level.

**Trend (p.97-119)**
- **Uptrend:** a repeating sequence of extension → swing high → pullback → higher swing low. Extensions are longer than pullbacks and break the prior high; pullbacks do not break the prior low.
- An uptrend **ends when price breaks the swing low that led to the highest high**. Breaking a later, higher swing low (one that made no new high) is only a complex pullback (p.100-101, p.116).
- A downtrend mirrors this.
- **Sideways trend:**
  - starts when **four turning points form inside the range of a prior swing** (fewer may just be a complex pullback);
  - ends when price breaks the range high or low (p.107-109).
- **Subjective overlay:**
  - a break must show **price acceptance** (holding beyond the level with follow-through, no fast rejection) before the trend is considered changed;
  - "if it looks like an uptrend, it is", and other rules come second (p.111-114);
  - he notes that every objective trend definition fails at some point.

**Strength vs weakness (p.120-151).** Always *relative*: compare with recent swings, never against absolute thresholds.
- **Momentum** = slope of a swing (speed) and change in slope (acceleration). Three comparisons:
  - (a) against the previous swing in the same direction;
  - (b) against the previous swing in the opposite direction;
  - (c) acceleration vs deceleration within the current swing.
- Deceleration into S/R is weakness, and the level is likely to hold.
- Extreme (**climactic**) acceleration means exhaustion. It comes with wide ranges, distance from the MA and high volume, and is followed by S/R or a reversal (p.131-139).
- **Projection** = how far an extension goes past the prior swing extreme, compared across extensions. Example: 45% → 52% → 25% of the extension range means weakening.
- **Depth** = pullback as a percentage of the prior extension, compared across pullbacks. More depth = trend weakness; less = trend strength.
- **No fixed Fibonacci norms.** In volatile trends, 65-75% pullbacks were normal, and only pullbacks deeper than 100% signalled the end (p.144-149).
- **Failure to continue:** an obvious expected move that does not happen (no new low, or a break that fails quickly) is a strong clue (p.150-151).

**Six principles of future direction (p.152-153)**
1. A trend continues to the next S/R unless it shows weakness.
2. A weakening trend → complex correction rather than reversal, until there is acceptance and strength the other way.
3. A range continues unless strength shows toward a boundary.
4. Strength toward a range boundary → expect a break. Weakness after the break → breakout failure. Weakness on the pullback → breakout pullback and continuation.
5. A test of framework S/R holds unless the approach shows strength.
6. Strength into S/R → expect a break, then the same BOF/BPB reading as in principle 4.

**Process**
- *Initial analysis* has six steps (p.167-170):
  1. structure on the higher TF;
  2. trend on the trading TF;
  3. strength/weakness;
  4. future direction;
  5. what would confirm or invalidate the premise;
  6. setup areas.
- *Ongoing analysis* is done on every bar (p.193-195): classify the candle, place it in context, ask whether it supports the premise, repeat.

## 5. Numbers: R:R, expectancy, sizing, costs, mechanical systems

**Expectancy and R:R**
- Expectancy = win% × average win − loss% × average loss.
- He works on **both win% and the win/loss size ratio (WLSR)**: early (wholesale) entries and active management (p.215-217).
- He requires at least **1:1 to T1 for part 1**. He accepts 1:1 because active management cuts most losers before the full stop, and because part 2 runs further (p.280).
- **Targets if you insist on numbers (p.495):**
  - **65% win rate** and **WLSR 1.5**, *with breakeven trades excluded*;
  - or, once profitable, 70% of days, 90% of weeks and 100% of months positive (p.497);
  - he gives no backtested statistics for the method itself.
- He says win% and WLSR depend mostly on the trader's skill, not on the strategy (p.494).
- **Ch. 5 trade examples (10 setups; hand-picked; he says big winners are the exception):**
  - risks are 6-12 pips;
  - stated R:R to T1 ranges from 1:1 to 4:1, and to T2 up to 9:1;
  - outcomes include many scratches at about 0 to +2 pips, one double stop-out of about −1R per part (Ex. 7, after a bad read), and winners whose part 2 made roughly 2.5-9R;
  - treat these as illustrations, not a sample.

**Position sizing and limits (ch. 7, p.479-488)**
- Risk **≤1% of equity per trade**, so **0.5% per part**.
- Session timeout at **2%** drawdown from the session's equity high; session stop at **3%**, both trailing.
- Business stop at **20%** drawdown (30% at the very most).
- Size increases only after a profitable month, and only after proving the new size in a simulator.
- Multi-position traders: total open risk **≤3%**; treat correlated positions (EUR/USD + GBP/USD, YM + ES) as one trade.
- No Kelly or optimal-f.
- Stop orders are not guaranteed: he cites the 6 May 2010 flash crash and its slippage (p.482).

**Costs**
- 6B futures commission is under 1 pip per round turn, and limit orders can buy at the bid. Spot FX pays a spread of about 3 pips on GBP/USD.
- In the examples, scratches of +1 or +2 on futures would have been losses on spot (p.361, p.424).
- **Swing size must be large relative to costs.** A 1-min EUR/USD chart (about 6-pip swings vs a 2-pip spread) is not a viable business. Higher costs need higher timeframes (p.454).
- He would trade spot FX no lower than 60/30, 5/3, 1 min, and only on pairs with a high volatility-to-spread ratio (p.461).

**Why mechanical systems fail, in his view**
- Simple "buy on trigger A, sell on B" systems do not work. Filters pile up until the system becomes something else (p.12).
- Indicators only show that price *has* moved. All big moves contain an MA cross, but most MA crosses do not lead to big moves (p.55).
- Signals ignore context: an MA cross straight into resistance, an oscillator fighting a strong trend (p.53-55).
- Probabilities shift between samples, so past edge may not carry forward (p.53-54, p.300).
- Objective trend and S/R definitions break down at critical moments, and "the exceptions themselves change" (p.62-63).
- Fixed 2:1 or 3:1 targets ignore S/R barriers (p.264, p.278).
- **His fair caveat:** a *mechanical* trader with a proven backtest should manage trades exactly as tested, with no discretion. He does not claim mechanical trading is impossible, only that it is not his edge (p.299-302).

## 6. What he says is discretionary, and what traders get wrong

**Explicitly discretionary or "cannot be fixed by rules"**
- Which S/R levels and swing points matter. He prunes choppy levels "if it looks relevant" and draws zone bounds by eye.
- Trend state at the moment of a break (acceptance vs rejection; "if it looks up it is up").
- Strength and weakness, which are visual comparisons of slope, projection and depth with no thresholds.
- Choosing a PB vs waiting for a CPB ("your feel for the market flow", p.239).
- How many bars a BOF may take (no fixed number; ideally 3-5).
- What counts as a stall (at least about 3 bars, "you'll know it when you see it").
- Where the LWP is when price grinds (p.395).
- Limit vs stop entry: unknowable except in hindsight (p.270-272).
- How far beyond a level to put the stop.
- When to scratch, re-enter, extend T2 or reverse.
- Handling session opens, gaps and news.
- The candle-type classification is mechanical, but its *meaning* is purely contextual (p.188-189).
- He presents the checklists as an approximation of an intuitive process that becomes internal after deliberate practice (p.195, p.597-598).

**What traders get wrong with patterns**
- Trading pattern or indicator signals without context: where the signal sits in the higher-TF structure, and whether there is room to the next barrier.
- Entering late. Breakout or "confirmed" entries are **retail** prices, with more risk and less reward. He wants **wholesale** entries at or before the LWP (p.272-277).
- Taking every breakout. False breakouts are common, which is the source of his BOF setup (p.55-56).
- Requiring trend alignment on all timeframes, which cuts opportunity and ignores barriers and ranges (p.80).
- Picking reversals against a strong trend because tempting counter-trend setups look obvious. Those traders are the fuel for his PB and CPB entries (p.250-251).
- Seeing "trapped traders" at levels that are not real S/R. His own failed example: a long at 1.5100 that was not a proven level, against a strong bearish bias (p.222-223).
- Fading strength at S/R instead of weakness. His Ex. 7 loss came from shorting a strong move into resistance (p.410).
- Hunting for setups instead of keeping situational awareness. Setups should "show themselves" (p.222).
- Set-and-forget with fixed R-multiple targets.

## 7. Implications for a mechanical 4h/1d crypto perp backtest

### 7.1 Timeframe mapping

The book itself shows **daily / 4h / 1h** and **weekly / daily / 4h** sets (p.458-460). A faithful mapping is:
- **1d** = structure (S/R zones);
- **4h** = trading TF (trend and setups);
- **1h** = entry trigger.

If the backtest uses only 4h with 1d context and no lower TF, it is his **"simplified entry"** (a stop order at the LWP, only if R:R ≥ 1:1). He endorses this as a valid way to trade, so that is faithful (p.282, p.600). A strategy that trades daily *candles* as signals with 4h fills is a different design.

### 7.2 Codable, with rule sketches

**Swings**
- Pivot high at bar `i` if `high[i] > max(high[i-2:i])` and `high[i] > max(high[i+1:i+3])`. Equal highs are allowed in a run bracketed by two lower highs on each side.
- **Confirmed only 2 bars later.** Use the pivot only from bar `i+2` onward, to avoid lookahead (8h on 4h, 2 days on 1d).

**S/R zones (from 1d pivots)**
- Zone = [body edge, wick extreme] of the pivot candle. If the candle is small relative to ATR, use its full range.
- Merge zones that overlap within k·ATR.
- Rank by departure speed, for example the move in the next N bars divided by ATR. He calls these the "best" levels.
- Decay by age.
- Keep only the top few above and below price. This is a proxy for his "obvious levels only" pruning.

**Trend state machine (on 4h pivots)**
- Up = higher highs and higher lows.
- Flip to down only when the close breaks the pivot low that **preceded the highest high**.
- Range starts when 4 pivots form inside the prior swing's range; it ends on a break of the range bounds.
- *Acceptance filter* (a proxy for his subjective layer): require N closes beyond the level, or no close back inside within M bars.

**Strength/weakness features**, each computed relative to the previous swing(s), not as absolute values:
- swing slope = |Δprice| / bars / ATR;
- projection ratio = (extension beyond prior extreme) / extension length;
- depth ratio = pullback / prior extension;
- deceleration = slope of the last third of a swing vs the first third;
- climax = range > x·ATR plus distance from the EMA(20).

**Nine-type candle classification**
- Close position in thirds of the range, plus close vs the prior bar's high/low.
- Use it to *confirm* weakness in the setup zone, not as the trigger.

**Setups**
- *TST:* price inside a 1d zone, approach not "strong" (slope or projection not increasing), then a 4h reversal bar or stall.
- *BOF:* close beyond the zone, failure back inside within 3-5 bars.
- *BPB:* acceptance beyond the zone, then the first pullback has lower slope and depth than the breakout leg.
- *PB:* trend state up or down, pullback weaker than the prior extension.
- *CPB:* a 3-leg pullback whose third leg takes out the leg-1/leg-2 pivot, then fails. Also slow, extended pullbacks.
- *Environment gating:* use the table in §3.2. Counter-trend TST/BOF is only allowed when the trend is flagged "weakening".

**Orders and stops**
- LWP = stop-entry just beyond the extreme of the last 1-3 bars of the reversal or congestion in the zone.
- Stop = beyond the zone or pullback extreme plus a buffer. The buffer is his "2 pips": use e.g. 0.1-0.25·ATR or a few ticks.
- T1 = just inside the next 4h pivot or zone on the way; T2 = just inside the next 1d zone.
- **Skip if (T1 − entry) < (entry − stop)**: this is his LRP rule.
- Do not chase: cancel when price passes the LWP without a fill, or when the setup is invalidated.

**Management**
- Two halves. Half 1 exits at T1.
- Move the stop to breakeven at T1, or earlier when price has "proven" itself, e.g. after a new pivot in your favour.
- Trail half 2 behind new 4h pivots or wide trend candles.
- **Time stop**: exit if there is no progress (e.g. MFE < 0.5R) within N bars.
- Tighten when remaining reward < remaining risk.
- At most 2 full losses per zone.
- 0.5% risk per half; 1% per trade; total open risk ≤3%, counting correlated alts as one bucket.
- Daily 2% / 3% loss stops, redefined as weekly for this timeframe.

### 7.3 Not codable, only proxied

- Which levels "matter".
- Acceptance vs rejection in real time.
- "Who is trapped".
- Stall recognition.
- Discretionary scratches and re-entries.
- Reversing a BOF into a BPB.
- Extending T2.
- Bar-by-bar "does it support the premise".

Every proxy above is the coder's model, not the author's. **Treat parameter choices (ATR multiples, N bars, ranking weights) as free parameters that carry overfitting risk.**

His own claim is that the edge lives in this discretionary layer, so **a mechanical result, good or bad, does not validate or refute his method**. It tests one rule-based reading of it.

### 7.4 Red flags that a "price action / candle pattern" backtest is NOT his method

1. Signals fire on pin bar, engulfing, inside bar or doji anywhere, with no requirement for an S/R zone, range boundary or trend-pullback location.
2. No higher-TF structure.
3. Candles used as triggers on the *trading* TF without the weakness-at-location condition.
4. Fixed R-multiple targets (2R/3R) instead of structure targets.
5. Entries after confirmation ("retail"), e.g. after the classic double-bottom neckline break. He explicitly refuses this when it is past the LWP (p.292).
6. Trend from an MA cross or slope.
7. No skip rule for R:R < 1 to T1.
8. Hold until stop or target with no time stop or breakeven logic.
9. Inside bars, which he never mentions.

### 7.5 Assumptions that break when moving from 3-min 6B to 4h/1d altcoin perps

**Costs scale differently**
- His risk was 6-12 pips, about 0.04-0.08% of price, at under 1 pip round-trip cost, so costs were well under 0.1R.
- At **0.05% taker + 7 bps slippage per side ≈ 0.24% round trip** (stop/market orders on both legs), a 4h alt stop of 2-6% costs about **0.04-0.12R per round trip**. That is fine for winners, but:
  - **Scratches stop being free.** His +1/+2 "breakeven" exits become −0.05 to −0.1R losses. His 65%/1.5 targets *exclude breakevens*, so a backtest must count scratches with full costs.
  - **Partial exits** cost the same total notional fees, but each extra stop or market exit adds slippage.
  - **Limit-order entries** (his preferred stall entry) would be maker-priced but with uncertain fills. Assume a fill needs a trade *through* the limit price, not a touch; he himself missed fills by 1 pip (p.396).
- **Funding** on perps is a carrying cost (or income) on multi-day holds. His intraday trades never paid financing.

**Stop slippage**
- 7 bps is optimistic for stop-market exits during altcoin liquidation wicks.
- He warns that stop orders can slip badly in panics (p.482).
- Model gap-through fills at the next traded price, or stress the slippage (e.g. 3-5× on volatile bars).

**No sessions**
- Crypto trades 24/7. His session-open logic, Asian-range S/R and "first 3 hours after the UK open" have no direct analogue.
- The daily 00:00 UTC open and funding timestamps are the nearest structural clock.
- His pre-news blackout needs a crypto calendar (CPI, FOMC, token unlocks, listings) or should be dropped and the omission declared.

**Liquidity and microstructure**
- He requires liquid markets with no gappy charts (p.453). Many alt perps fail this at times: thin books, wicks that hit stops by design.
- Universe selection must handle delistings and survivorship.

**Correlation**
- Alts are highly correlated with BTC. His rule (correlated positions = one trade, ≤3% total open risk) means a portfolio backtest that opens 10 alt longs at once violates his risk model.

**Frequency and sample size**
- He gets about 1-2 setups per hour on one instrument. On 4h, one coin gives maybe a few per month.
- He wants at least 20 trades per evaluation window (p.496), so you need many coins or long histories, which brings regime changes.

**Lag of definitions**
- The 2-bar pivot confirmation and "acceptance" filters cost 8-16h on 4h. That lag changes LWP and R:R. On 3-min charts it was trivial.

**Management cadence**
- He reassesses every 3-min bar and manages part 1 on 1-min bars. On 4h, management happens every 4h, or every 1h if you have the lower TF.
- Intrabar order of stop vs target must be resolved conservatively (assume the stop hits first when both are inside one bar), or use 1h/15m data.

**Non-stationarity**
- He argues the probabilities themselves drift. Use walk-forward or out-of-sample by period and by coin, and do not tune thresholds on the full history.

### 7.6 Minimum faithful spec, in one paragraph

On 1d, build S/R zones. On 4h, track trend and range state from 2-bar pivots, with an acceptance filter. Score strength and weakness relative to recent swings using slope, projection, depth and deceleration. Allow only the five setups, each gated by the expected environment, with weakness at the location. Enter with a stop order at the LWP, or a limit at a stall. Skip unless reward to T1 ≥ risk. Put the stop beyond the structure plus a buffer. T1 is the next 4h pivot; T2 is the next 1d zone. Use two halves: breakeven and trail on half 2, a time stop, and premise-invalidation exits approximated by rules. Risk 0.5% per half and cap total risk at 3% across the correlated alt book. Apply full costs, including on scratches, plus funding.
