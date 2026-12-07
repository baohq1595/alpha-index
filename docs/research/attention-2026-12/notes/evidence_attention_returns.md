# Evidence: do crypto "market attention" signals (volume shocks, search/social spikes, OI/flow surges, trending lists) predict returns net of costs?

Scope: what happens to a coin's price after a sudden rise in trading activity or attention, by horizon, direction, coin size and venue. The desk trades Binance USDT-M perps and spot on 1h-1d bars. Already known, not re-researched here: post-listing fade, delisting crash, extreme funding (small and decaying), and cross-sectional alt momentum failing net of costs.

Reading guide:
- **IS** = in-sample (full-sample regression or sort).
- **OOS** = out-of-sample (rolling refit or holdout).
- **Gross** = before costs.
- Unless stated otherwise, every academic result below is IS and gross.

---

## Q1. Abnormal volume / volume shocks: continuation or reversal? Is there a crypto high-volume return premium? How do volume and momentum interact?

### Takeaway
- There is no crypto high-volume return premium. In the cross-section, the best evidence points the other way: high abnormal volume predicts lower next-day returns.
- That negative effect exists only for coins that cannot be shorted on Binance. It goes to zero once margin (shorting) is enabled. Every Binance USDT-M perp is shortable by construction, so this signal should be roughly null for the desk's universe.
- Volume works mainly as a conditioner of short-term reversal:
  - Reversal is concentrated in low-volume, small, illiquid pairs.
  - Large, liquid coins show weekly momentum instead.
- In the one study that applied costs, value-weighted versions do not survive them.

### Cited Findings
**Garfinkel, Hsiao & Hu (2025), *Financial Management* 54(3), "Disagreement and returns: The case of cryptocurrencies"**
- Data: Binance trade data (via CoinAPI). Effective sample August 2018 to December 2021. 356 crypto assets, starting with 138.
- Prices are BTC-quoted pairs converted to USD. Shortability is measured by whether the coin has Binance margin trading.
- Signal (DISAGREE): daily turnover minus its prior-30-day average, divided by the 30-day standard deviation. This is a standard "volume shock" z-score. — [Garfinkel et al. PDF](https://biz.uiowa.edu/faculty/jgarfinkel/pubs/crypto_divop.pdf)
- Next-day quintile sort (IS, gross):
  - Lowest-DISAGREE quintile: +0.542% excess return per day.
  - Highest quintile: +0.044% per day.
  - High-minus-low: −0.498% per day (Newey-West t = −7.20).
  - Alternative definitions give −0.459% to −0.491% per day (t from −7.0 to −7.3). — [Garfinkel et al. PDF](https://biz.uiowa.edu/faculty/jgarfinkel/pubs/crypto_divop.pdf)
- When short-selling is restricted, a one-standard-deviation rise in abnormal volume lowers the next-day return by 0.319%, with controls. Once margin trading is available, high abnormal volume no longer predicts lower returns. — [Garfinkel et al. PDF](https://biz.uiowa.edu/faculty/jgarfinkel/pubs/crypto_divop.pdf)
- Event test on 153 "mover" coins (shortability switched on during the sample):
  - Before margin activation: DISAGREE coefficients range from −0.098 to −0.053 (t from −2.99 to −2.32).
  - Interaction DISAGREE × CONSTRAINT: −0.080 (t = −3.27).
  - The DISAGREE coefficient alone is indistinguishable from zero. — [Garfinkel et al. PDF](https://biz.uiowa.edu/faculty/jgarfinkel/pubs/crypto_divop.pdf)
- Horizon: the high-minus-low spread stays negative and significant for holding periods up to 19 days. "The strongest underperformance appears in the first day (or two)." — [Garfinkel et al. PDF](https://biz.uiowa.edu/faculty/jgarfinkel/pubs/crypto_divop.pdf)
- The authors note that over 90% of coins listed on Binance from January 2022 to October 2024 had margin trading at listing. In other words, the short-constrained regime that drives the effect has mostly disappeared on Binance. — [Garfinkel et al. PDF](https://biz.uiowa.edu/faculty/jgarfinkel/pubs/crypto_divop.pdf)
- No transaction-cost or OOS test is reported. The effect is a daily-rebalanced long-short on mostly short-constrained coins, which is not tradable on the short side by definition.

**Bianchi, Babiak & Dickerson (2022), *Journal of Banking & Finance* 142, 106547**
- Data: USD pairs across multiple centralised exchanges, 1 March 2017 to 1 March 2022, daily.
- Volume shock: log deviation of volume from a rolling trend. — [CERGE-EI WP 730 version](https://www.cerge-ei.cz/pdf/wp/Wp730.pdf); [published-version metadata](https://econpapers.repec.org/RePEc:eee:jbfina:v:142:y:2022:i:c:s0378426622001418)
- Single sort on de-trended volume: only the top decile (highest volume versus trend) has a negative, significant return. The low-minus-high volume portfolio is significant only when equal-weighted. Value-weighted, it has "a mildly negative Sharpe ratio." The authors read this as evidence against a crypto high-volume return premium (Gervais et al. 2001). — [WP 730](https://www.cerge-ei.cz/pdf/wp/Wp730.pdf)
- Plain short-term reversal, gross:
  - Equal-weighted: 2.2% per day, daily Sharpe 0.37.
  - Value-weighted: 0.6% per day, daily Sharpe 0.06. — [WP 730](https://www.cerge-ei.cz/pdf/wp/Wp730.pdf)
- Reversal conditioned on volume (equal-weighted):
  - In low-volume pairs: 1.22% per day (p = 0.002).
  - In high-volume pairs: 0.54% per day (p = 0.003).
  - Value-weighted, there is a 0.6% per day reversal only in low-abnormal-volume pairs. — [WP 730](https://www.cerge-ei.cz/pdf/wp/Wp730.pdf)
- With costs (text says 30 bps long and 40 bps short; the Table 5 caption says 20/30 bps, which is inconsistent within the paper):
  - Equal-weighted reversal stays positive, at 1.68% per day.
  - The volume long-short "not different from zero."
  - Value-weighted: "none of the strategies generate positive and statistically significant returns." The volume strategy's return turns negative and significant.
  - Value-weighted alphas "are no longer statistically significant" after costs. — [WP 730](https://www.cerge-ei.cz/pdf/wp/Wp730.pdf)

**Bianchi & Dickerson (2018 draft), "Trading Volume in Cryptocurrency Markets" (older, short sample)**
- 26 assets, January 2017 to May 2018, 10-minute data, returns in BTC.
- Volume alone "has little predictive power." The predictability comes from the volume × past-return interaction.
- A reversal following low-volume intervals reached a gross annualised Sharpe of up to 2.96 at 12-hour rebalancing. Outperformance was concentrated early in the sample.
- No OOS test, no costs, and a data-snooping risk from many window and sort choices. — [CXO Advisory summary](https://www.cxoadvisory.com/technical-trading/predicting-crypto-asset-returns-with-past-returns-volume/)

**Liu, Tsyvinski & Wu (2022), *Journal of Finance* 77(2), "Common Risk Factors in Cryptocurrency" (older data, ends around 2018)**
- A level-of-volume strategy, long the lowest-volume coins and short the highest, earns about 3% excess per week (3.2% for dollar volume). — [NBER w25882](https://www.nber.org/papers/w25882.pdf); [JF listing](https://econpapers.repec.org/RePEc:bla:jfinan:v:77:y:2022:i:2:p:1133-1177)
- This is a size/illiquidity effect, not a volume-shock effect.

**Fičura (2023), FFA Working Paper 3/2023 (June 2017 to December 2022)**
- The "previously reported weekly return reversal occurs for small and illiquid coins only" (t = −7.31). Large, liquid coins show weekly momentum (t = 2.33).
- Distance from the 1-week high predicts negative returns for small, illiquid coins (t = −9.03) and positive returns for large, liquid coins (t = 4.93).
- Small-coin reversal is "driven mostly by their low trading volumes." Large-coin momentum is driven mostly by market cap and "to a lower degree by high trading volumes." — [Fičura 2023 PDF](https://wp.ffu.vse.cz/pdfs/wps/2023/01/03.pdf)

**Volume-momentum interaction, other sources (conflicting)**
- Momentum is "mostly pronounced in highly-liquid cryptocurrencies" (herding), and Fracassi & Kogan find the effect stronger for more liquid coins. One AUT sample instead reports that momentum among higher-volume coins underperforms momentum among lower-volume coins. — [search summary of arXiv 1904.00890 and Fracassi & Kogan](https://arxiv.org/pdf/1904.00890); [Fracassi & Kogan, "Pure Momentum"](https://assets.ctfassets.net/c5bd0wqjc7v0/4RzmvaUG64ixNPXWuZGXbo/7115cc7bef963d2ff5abbacf879f5b1e/SSRN-id4138685.pdf); [AUT paper](https://acfr.aut.ac.nz/__data/assets/pdf_file/0009/918729/Time_Series_and_Cross_Sectional_Momentum_in_the_Cryptocurrency_Market_with_IA.pdf)
- Bitcoin intraday time-series momentum (Shen, Urquhart & Wang, *Financial Review* 2022): the first half-hour return (sessions defined by volume) predicts the last half-hour. The effect is stronger when opening sessions have the highest volume or volatility. — [Birmingham repository](https://research.birmingham.ac.uk/en/publications/bitcoin-intraday-time-series-momentum/); [accepted manuscript](https://centaur.reading.ac.uk/100181/3/21Sep2021Bitcoin%20Intraday%20Time-Series%20Momentum.R2.pdf)

### Inferences
- **Direction by coin type:**
  - For shortable coins (all USDT-M perps), the best-identified cross-sectional evidence says an abnormal-volume spike carries no reliable next-day directional signal.
  - For short-constrained spot-only small caps, a spike predicts underperformance. The desk can only act on that by avoiding or exiting the coin, not by shorting it.
- **Direction by size:**
  - Majors: high volume pairs with continuation, at most weakly (weekly momentum, intraday BTC momentum on high-volume sessions).
  - Small caps: low volume pairs with reversal.
  - There is no evidence for "volume spike ⇒ buy" in small caps.
- **Costs:** every volume-conditioned effect that survives in these papers is equal-weighted and driven by tiny pairs, where the paper's 30-40 bps cost assumption probably understates real slippage. Value-weighted versions die after costs.
- **Data quality:** all samples end in or before December 2022, and several use aggregated multi-exchange data with inflated volume (see Q4).

### Gaps
- I found no peer-reviewed study of volume-shock events on Binance USDT-M perps at 1h-1d horizons, and none covering 2023-2026.
- I found no event study of "volume ≥ k× normal" with cumulative returns at +1h, +1d, +1w and +1m split by size. The papers use cross-sectional sorts, not threshold events.
- I found no OOS evaluation of any volume-shock signal in crypto.
- A GitHub reproducibility study of hourly BTC-futures volume-delta reversals reports roughly zero net edge, but it is unreviewed. — [GitHub oi-volume-signal-research](https://github.com/Zettnq/oi-volume-signal-research)

---

## Q2. Search and social attention (Google Trends, Wikipedia, Twitter/X, Reddit, Telegram): short-term gains, then reversal?

### Takeaway
- The time-series evidence for Bitcoin is pre-2019: higher Google/Twitter attention predicted higher 1-2 week returns. Later robust and out-of-sample tests largely fail to confirm it.
- Cross-sectionally, attention spikes come with same-day gains and are then partly reversed.
- The cleanest Twitter study (2018-2022) finds:
  - a reversal of about −0.08% per day on a long-short.
  - the reversal is significant only for large coins.
  - costs are not modelled.
- There is no net-of-cost evidence, and decay looks likely.

### Cited Findings
**Liu & Tsyvinski, "Risks and Returns of Cryptocurrency," *RFS* 34(6), 2021 (older data, pre-2019)**
- A one-standard-deviation rise in Google searches for "Bitcoin" predicts 2.50% higher 1-week-ahead Bitcoin returns. High attention predicts higher returns at 1-2 week horizons. — [NBER w24877](https://www.nber.org/system/files/working_papers/w24877/w24877.pdf)
- The authors' VoxEU column gives a different figure, 1.84% next week per one SD, using Google plus Twitter. — [VoxEU/CEPR column](https://cepr.org/voxeu/columns/risks-and-returns-cryptocurrencies)
- A rise in "Bitcoin hack" searches relative to "Bitcoin" searches negatively predicts returns. — [NBER w24877](https://www.nber.org/system/files/working_papers/w24877/w24877.pdf)
- All of this is IS time-series, not a cross-sectional factor.

**Maître, Pugachyov & Weigert (Feb 2024 working paper), "Twitter-Based Attention and the Cross-Section of Cryptocurrency Returns"**
- Data: 2018-2022, 161 cryptocurrencies (150 in some tables). Survivorship-bias-free CoinMarketCap daily data. Twitter academic API, top 100 tweets per day per coin.
- Abnormal attention is built Da-Engelberg-Gao style from log changes in daily tweet counts. — [FoFI 2024 PDF](http://wp.lancs.ac.uk/fofi2024/files/2024/04/FoFI-2024-148-Nikolay-Pugachyov.pdf)
- Abnormal attention is positively associated with same-day returns. Coins with high abnormal attention "earn low future performance after the initial increase," which the authors read as overreaction. — [FoFI 2024 PDF](http://wp.lancs.ac.uk/fofi2024/files/2024/04/FoFI-2024-148-Nikolay-Pugachyov.pdf)
- Daily tercile long-short (high minus low change in tweets) at t+1: alpha of −0.08% per day, about −29% annualised. Signs are not consistent across sorts. In double sorts, the t+1 alpha is significant only in the high-beta, high-size and high-momentum groups. — [FoFI 2024 PDF](http://wp.lancs.ac.uk/fofi2024/files/2024/04/FoFI-2024-148-Nikolay-Pugachyov.pdf)
- Size split: "the reversal is statistically significant for large coins but not for small coins." The authors' explanation is limits to arbitrage, since large coins are easier to short. Raw (non-abnormal) attention predicts no reversal. — [FoFI 2024 PDF](http://wp.lancs.ac.uk/fofi2024/files/2024/04/FoFI-2024-148-Nikolay-Pugachyov.pdf)
- The authors state the strategy is unlikely to be implementable: shorting is hard, and alphas "do not account for transaction costs which are likely to be large given the frequent re-balancing." Attention itself mean-reverts the day after spikes. — [FoFI 2024 PDF](http://wp.lancs.ac.uk/fofi2024/files/2024/04/FoFI-2024-148-Nikolay-Pugachyov.pdf)
- They cite prior work as mixed: Benedetti & Kostovetsky (2021) support overreaction, while Borri et al. (2022) find a negative cross-sectional risk premium for attention. — [FoFI 2024 PDF](http://wp.lancs.ac.uk/fofi2024/files/2024/04/FoFI-2024-148-Nikolay-Pugachyov.pdf)

**Hoang & Vo (2024), *Journal of Behavioral and Experimental Finance* 44, 100991, "Google search and cross-section of cryptocurrency returns and trading activities"**
- Coins with higher abnormal Google search volume later show higher returns, volatility and volume, consistent with attention-induced price pressure.
- The effect is stronger among larger cryptocurrencies, and only part of it reverses.
- The abstract gives no sample size, period, horizon or effect size. — [UWA repository](https://research-repository.uwa.edu.au/en/publications/google-search-and-cross-section-of-cryptocurrency-returns-and-tra)

**Garfinkel et al. (2025)** control for abnormal Google search volume (ASVI) and still find the abnormal-volume effect. That means abnormal volume is not just proxying for search attention in their Binance sample. — [Garfinkel et al. PDF](https://biz.uiowa.edu/faculty/jgarfinkel/pubs/crypto_divop.pdf)

**Robustness and OOS**
- Early work found Google search volume tracks volatility while returns are "in general unpredictable," with mixed OOS results. — [Int. Review of Financial Analysis paper](https://www.sciencedirect.com/science/article/abs/pii/S1057521918304198)
- Robust-inference tests find no significance for Google Trends in weekly Bitcoin return prediction. — [De Gruyter, "Predictability of cryptocurrency returns: evidence from robust tests"](https://www.degruyterbrill.com/document/doi/10.1515/demo-2022-0111/html?lang=en)
- A review of 141 Bitcoin predictors finds 67 with IS value but only 29 with significant OOS gains. "Well-known in-sample predictors" (including attention and volume) fail OOS per Yae & Tian (2022). — [ResearchGate, "A Comprehensive Look at Bitcoin Return Predictability"](https://www.researchgate.net/publication/396908181_A_Comprehensive_Look_at_Bitcoin_Return_Predictability)
- Weak source (unreviewed GitHub replication of Nasir et al. 2019): the Google-search effect was significant in 2013-2017 but not in 2020-2025 (p ≈ 0.94). — [GitHub replication](https://github.com/Adeline117/Reproducing-Quantitative-Research)

**Other attention proxies**
- Tweet counts beat Google Trends as an attention proxy for GameFi tokens, with a larger effect in less liquid tokens. — [Finance Research Letters, GameFi](https://www.sciencedirect.com/science/article/abs/pii/S1544612324000771)
- When a narrative gains prevalence, returns of related coins rise. — [Finance Research Letters, narrative attention](https://www.sciencedirect.com/science/article/abs/pii/S1544612323005469)
- During COVID, attention positively affected small and mid-cap crypto returns. — [PLOS ONE 2024](https://journals.plos.org/plosone/article?id=10.1371%2Fjournal.pone.0304377)

### Inferences
- **Pattern:** across studies, an attention spike comes with a same-day price jump (largely contemporaneous, partly caused by returns themselves), followed by a small, partial reversal over the next day to week.
- **Magnitude:** about −8 bps per day on a tercile long-short. That is well below a perp round trip of about 8-10 bps taker plus spread and funding, so the edge is roughly gone after costs even on majors.
- **Where the reversal shows up:** it is significant for large, shortable coins. On a perp-only universe it could in principle be shorted, but the edge is tiny.
- **Bitcoin time-series attention:** the result rests on pre-2019 data and fails robust and OOS tests. Treat it as decayed.

### Gaps
- I found no study measuring Twitter/Google/Reddit/Telegram attention signals net of trading costs, or OOS, on perps.
- I found no 2023-2026 cross-sectional attention study. Twitter/X academic API access ended in 2023, which plausibly explains the lack of newer work (this is my inference, not something a source states).
- I found no Wikipedia-views crypto result with effect sizes.
- I could not obtain Hoang & Vo's numbers (horizon, effect size, period).

---

## Q3. Open interest, funding surges and taker buy/sell imbalance as 1h-1d predictors on perps

### Takeaway
- **Taker order-flow imbalance:** it has statistically real, OOS-validated predictive content on Binance USDT-M perps (2021-2024). The predictable component is about 0.5 bp per signal, roughly 1/10 of one taker fee, so it is not a standalone strategy.
- **Open-interest changes:** I found no peer-reviewed return-predictability study. A large practitioner test (Binance perps, 2020-2026) finds OI changes do not predict direction, though they do predict next-day range (volatility).
- **OI "flushes":** large OI drops show weak, marginally significant positive drift for BTC (non-peer-reviewed).

### Cited Findings
**"The Quarter-Hour Effect: Periodic Algorithmic Trading and Return Predictability in Cryptocurrency Futures" (arXiv 2607.09426, 2026)**
- Data: Binance USDT-M perps for BTC, ETH, XRP, SOL, DOGE and ADA. 1 January 2021 to 31 October 2024.
- Order imbalance: signed taker volume divided by total volume (isBuyerMaker). — [arXiv 2607.09426v2](https://arxiv.org/html/2607.09426v2)
- Imbalance at quarter-hour boundaries is negative at very short horizons (first half hour), then positive at 4-12 hours. Four of six contracts are significant at 95% at every horizon between 4 and 12 hours, with a peak around 8-12 hours. Baseline, 1-minute and 5-minute openings show "little predictive association."
- The interquartile effect from lagged flow is 5-6 bp. The public-signal component is under 1 bp at 4 hours, 9.8 bp at 8 hours and 16.9 bp at 12 hours. These horizon regressions are full-sample IS. — [arXiv 2607.09426v2](https://arxiv.org/html/2607.09426v2)
- OOS (July 2021 to October 2024, monthly refits on trailing 6-month windows, about 117k observations per asset):
  - Mean OOS R² 2.464% (lag predictors) and 3.367% (lag plus 28 technical predictors).
  - AUC about 0.59-0.60; accuracy 56.5-57.1%.
  - Diebold-Mariano t from 4.78 to 22.95 versus a zero forecast. — [arXiv 2607.09426v2](https://arxiv.org/html/2607.09426v2)
- Costs: standard-tier taker fee 5.0 bp, maker 2.0 bp. The sign-weighted realised forecast target averages about 0.5 bp per boundary, about one tenth of one taker fee and one twentieth of a round trip.
- The authors say the predictable component is "small relative to trading costs" and should be used "as an input to execution and liquidity provision rather than as a standalone trading strategy." No net-of-cost strategy is evaluated. — [arXiv 2607.09426v2](https://arxiv.org/html/2607.09426v2)

**He, Manela, Ross & von Wachter, "Fundamentals of Perpetual Futures" (arXiv 2212.06888, v7)**
- Perp taker order flow has much larger price impact when the futures-spot deviation is already large. In the low-deviation tercile, a unit of taker imbalance moves the premium index by 0.031 bp (8-hour funding intervals). — [arXiv 2212.06888](https://arxiv.org/pdf/2212.06888)
- This is a price-impact (contemporaneous) result, not a forecast of returns.

**Garfinkel et al. (2025):** for short-constrained coins on Binance spot, high abnormal volume comes with higher same-day buyer-initiated order imbalance, followed by falls in both buying and selling the next day. — [Garfinkel et al. PDF](https://biz.uiowa.edu/faculty/jgarfinkel/pubs/crypto_divop.pdf)

**MarketTrace (2026), "Open interest doesn't predict direction" (practitioner blog, not peer-reviewed)**
- Data: Binance USDT-M BTC (October 2020 to September 2026), ETH and SOL (December 2021 to September 2026). 1-hour bars, OI in coins (not dollars). Episodes de-overlapped; about 90 tests. — [MarketTrace](https://markettrace.ai/blog/open-interest-analysis)
- Continuation was 43-53% in every price/OI cell, across windows (1h, 4h, 24h) and horizons (4h to 168h). For example, BTC 24h-window long buildup gave 51.9% continuation at 72h (n = 351).
- None of 12 OI-up versus OI-down contrasts reached p = 0.05. — [MarketTrace](https://markettrace.ai/blog/open-interest-analysis)
- Volatility: a 10 percentage-point 24h OI build multiplied next-day expected range by 1.16 for BTC (t = 6.5), 1.07 for ETH and 1.05 for SOL. Absolute OI change added nothing once prior range was known. — [MarketTrace](https://markettrace.ai/blog/open-interest-analysis)
- Flushes (OI drops):
  - 8%+ flush, pooled, 72h: 57.2% up, median +0.92% (n = 367, p = 0.045).
  - 10%+ flush, 7 days: 59.0% up, median +1.51% (n = 173, p = 0.067).
  - BTC-only 10%+ flush: 65.8% up at 72h (n = 73, median +1.70%).
  - With about 90 tests run, the p = 0.045 result is not robust to multiple testing (my inference). — [MarketTrace](https://markettrace.ai/blog/open-interest-analysis)
- Dollar OI has a 0.67 correlation with BTC price over 24h, versus 0.19 for coin OI. Dollar-OI "records" are largely price artefacts. — [MarketTrace](https://markettrace.ai/blog/open-interest-analysis)
- Peer-reviewed OI work found (CEX perps on Binance and Bybit) concerns volatility, not return direction: expected and unexpected OI coefficients are negative and significant for volatility. — [arXiv 2402.03953](https://arxiv.org/pdf/2402.03953)

### Inferences
- **Taker imbalance:** at 1h-1d on Binance perps it carries a few bps of gross predictable return. That is below the cost of a taker round trip (about 10 bp plus spread) for a human-approved, market-order desk. Its realistic use is timing entries chosen for other reasons, such as waiting for opposing flow or using limit orders.
- **OI surges:** they should be read as volatility or regime information, not direction. A rise in OI does not tell you which way price goes.
- **Possible exception:** large OI flushes on BTC. The evidence is a single non-peer-reviewed source with marginal significance after many tests.

### Gaps
- I found no peer-reviewed paper testing OI-change direction predictability on crypto perps, and none testing OI × volume-spike interactions.
- I found no study of taker-imbalance signals on small-cap perps, where per-signal moves are larger but so are costs.
- Funding was excluded per the brief.

---

## Q4. Top-gainer / trending-list effects, pump-and-dump contamination of volume spikes, wash trading

### Takeaway
- I found no systematic study of Binance "top movers" or CoinGecko/CMC trending-list effects.
- Pump-and-dump studies show the extreme small-cap version of a volume spike:
  - Volume jumps more than 100×.
  - Price peaks within about 70 seconds and mostly reverses within an hour.
  - Outsiders who buy after the first ~20 seconds lose money on average.
- Wash trading inflated reported volume on unregulated exchanges by more than 70% on average (2019-2020 data). Volume-based signals on small caps and aggregated data are contaminated.

### Cited Findings
**Li, Shin & Wang, "Cryptocurrency Pump-and-Dump Schemes" (working paper, January 2019 draft; older, 2017-2018 events)**
- Data: 500 hand-collected Telegram-announced pumps (Binance, Bittrex, Yobit). — [ABFER 2019 PDF](https://abfer.org/media/abfer-events-2019/annual-conference/investment-finance/AC19P3078_Cryptocurrency_Pump-and-Dump_Schemes.pdf)
- In the first 70 seconds, price rises 25% on average, volume rises 148×, and the 10-second absolute return reaches 15%. Reversal begins after 70 seconds, and "after an hour, most of the initial effects disappear." Effects are stronger in illiquid tokens. — [ABFER 2019 PDF](https://abfer.org/media/abfer-events-2019/annual-conference/investment-finance/AC19P3078_Cryptocurrency_Pump-and-Dump_Schemes.pdf)
- Prices run up about 5% with abnormal volume in the 5 minutes before the announcement (insider buying). Insiders can earn up to 18.44%, far above round-trip costs of 20-50 bps. — [ABFER 2019 PDF](https://abfer.org/media/abfer-events-2019/annual-conference/investment-finance/AC19P3078_Cryptocurrency_Pump-and-Dump_Schemes.pdf)
- After accounting for real-time liquidity, only investors who buy in the first 20 seconds profit on average:
  - Buying 10-20 seconds in and selling a minute later loses 0.72%.
  - Buying one minute in loses more than 1% even when selling immediately. — [ABFER 2019 PDF](https://abfer.org/media/abfer-events-2019/annual-conference/investment-finance/AC19P3078_Cryptocurrency_Pump-and-Dump_Schemes.pdf)
- Mean (median) maximum pump return is 68.94% (24.39%). Advertised target returns average 212%: 69% on Binance versus 233% on Yobit. Target tokens' market caps are comparable to the 10th percentile of US stocks, and their volatility to the 99th percentile. — [ABFER 2019 PDF](https://abfer.org/media/abfer-events-2019/annual-conference/investment-finance/AC19P3078_Cryptocurrency_Pump-and-Dump_Schemes.pdf)
- A difference-in-differences test around Bittrex's November 2017 pump ban finds pumps hurt the liquidity and price of target coins. — [ABFER 2019 PDF](https://abfer.org/media/abfer-events-2019/annual-conference/investment-finance/AC19P3078_Cryptocurrency_Pump-and-Dump_Schemes.pdf)

**Xu & Livshits (USENIX Security 2019), "The Anatomy of a Cryptocurrency Pump-and-Dump Scheme"**
- Data: June 2018 to February 2019. Event counts differ across versions (220 versus 412).
- Price can rise several-fold in the first minute and peaks within minutes. Price and volume return to roughly pre-pump levels a few minutes later.
- Binance and Bittrex accounted for 86% of pumps that named an exchange. — [USENIX page](https://www.usenix.org/conference/usenixsecurity19/presentation/xu-jiahua); [arXiv 1811.10109](https://arxiv.org/abs/1811.10109)
- A 2026 Telegram-detection paper reports price spikes above 60% within minutes. — [arXiv 2605.09431](https://arxiv.org/html/2605.09431)

**Detection**
- Kamps & Kleinberg (2018) flag pump-and-dumps from hourly candles when both price and volume exceed rolling thresholds. — [Crime Science 2018](https://crimesciencejournal.biomedcentral.com/track/pdf/10.1186/s40163-018-0093-5)
- La Morgia et al. argue price and volume alone produce many false positives in volatile crypto. They use abnormal growth in market buy orders instead and cut detection time from 30 minutes to 25 seconds. — [arXiv 2105.00733](https://arxiv.org/pdf/2105.00733)

**Wash trading: Cong, Li, Tang & Yang, "Crypto Wash Trading," *Management Science* 69(11), 2023**
- Data: 29 exchanges.
- Wash trading on unregulated exchanges averaged over 70% of reported volume. No wash trading was detected on regulated exchanges.
- The estimate is inferred from trade-size patterns (first-digit, rounding, tails), not observed directly. — [Management Science](https://pubsonline.informs.org/doi/10.1287/mnsc.2021.02709); [NBER w30783](https://nber.org/papers/w30783)

**Trending lists**
- The only "study" found is a blog that began archiving CoinGecko's trending endpoint in December 2026. It has no statistical events yet, only two measurable hand-picked anecdotes, and explicitly calls itself "not statistical."
- Its search-result snippet (−36%) differs from the fetched page (−10% median vs peak), so it is unusable as evidence. — [Charlie Quant Lab](https://charliequantlab.com/Trending_Is_Topping)

### Inferences
- **Pump contamination:** a sudden volume spike on a Binance small cap at an hourly bar is plausibly a coordinated pump. By the time a 1h bar closes and a human approves, the pump-and-dump literature says the reversal is usually already under way. Chasing hourly volume spikes in small caps is the losing outsider trade the papers quantify.
- **Wash trading:** volume levels and shocks from aggregated multi-exchange feeds (CoinMarketCap/CryptoCompare-style), which several cross-sectional papers use, are inflated. Binance own-venue volume is cleaner but not proven clean. This weakens any small-cap volume-signal backtest.
- **Trending lists:** whether a "trending" or "top gainer" appearance predicts a fade is plausible by analogy to the pump-and-dump and attention-reversal results, but it is untested.

### Gaps
- I found no systematic event study of Binance "top movers" or "top gainers", CoinGecko or CMC trending lists. This is the main missing piece for the desk.
- I found no pump-and-dump study after 2021 on Binance perps specifically. Perp listings require some liquidity, so pump incidence on perps is unknown.
- I found no quantification of wash-trading share on Binance itself in 2023-2026.

---

## Q5. Net of realistic costs, and 2023-2026 versus earlier (decay)

### Takeaway
- Almost no attention or volume study reports net-of-cost results. The few that do find:
  - Value-weighted volume and conditional-reversal strategies lose significance after costs.
  - Taker-imbalance predictability on Binance perps is about 1/20 of a round-trip fee.
- Nearly all academic samples end by December 2022 (Twitter, December 2022; volume, December 2021 to December 2022). The only 2021-2024 perp study finds the edge is too small to trade.
- Signs of decay: Google-attention predictability failing after 2018-2020, the disappearance of the short-constrained regime on Binance, and narrowing perp spreads.

### Cited Findings
**Cost benchmarks**
- Binance USDT-M standard fees over 2021-2024: taker 5.0 bp, maker 2.0 bp, so a taker round trip is 10 bp. — [arXiv 2607.09426v2](https://arxiv.org/html/2607.09426v2)
- Median daily effective spread on Binance perps (January 2020 to March 2024): BTC 0.11 bp, ETH 0.18 bp, BNB 0.44 bp, DOGE 1.35 bp, ADA 2.12 bp. Perp mean spreads fell 48-73% after 2022 for BTC, ETH, BNB and DOGE. Spreads widen sharply in stress; on 12 March 2020 the BTC perp spread hit 5.95 bp, more than 10× its median. — [He et al., arXiv 2212.06888](https://arxiv.org/pdf/2212.06888)
- Pump-era round trips on small-cap spot venues were 20-50 bps. — [Li, Shin & Wang](https://abfer.org/media/abfer-events-2019/annual-conference/investment-finance/AC19P3078_Cryptocurrency_Pump-and-Dump_Schemes.pdf)
- Bianchi et al. assumed 30 bps long and 40 bps short (Table 5 caption says 20/30) for multi-exchange USD pairs. — [WP 730](https://www.cerge-ei.cz/pdf/wp/Wp730.pdf)

**Net results found**
- Bianchi, Babiak & Dickerson (2017-2022): after costs, value-weighted volume and volume-conditioned reversal strategies are not significant, and the volume long-short turns negative and significant. Only equal-weighted (tiny-pair-driven) reversal survives. — [WP 730](https://www.cerge-ei.cz/pdf/wp/Wp730.pdf)
- Quarter-hour taker imbalance (2021-2024, Binance perps): OOS-valid (R² of about 2.5-3.4%), but the average predictable move is about 0.5 bp versus a 10 bp round trip. Not tradable standalone. — [arXiv 2607.09426v2](https://arxiv.org/html/2607.09426v2)
- Twitter attention (2018-2022): authors explicitly say transaction costs would likely be large and shorting is hard. Gross t+1 alpha is −0.08% per day. — [FoFI 2024 PDF](http://wp.lancs.ac.uk/fofi2024/files/2024/04/FoFI-2024-148-Nikolay-Pugachyov.pdf)
- Pump-and-dump outsiders lose money after real-time liquidity, even before fees, unless they buy within 20 seconds. — [Li, Shin & Wang](https://abfer.org/media/abfer-events-2019/annual-conference/investment-finance/AC19P3078_Cryptocurrency_Pump-and-Dump_Schemes.pdf)

**Decay and OOS signals**
- Binance moved to margin-at-listing for over 90% of new coins from 2022 to 2024, which removes the short constraint the abnormal-volume effect relies on. — [Garfinkel et al. PDF](https://biz.uiowa.edu/faculty/jgarfinkel/pubs/crypto_divop.pdf)
- Bianchi & Dickerson's low-volume reversal outperformance was "concentrated in the first few months" of the 2017-2018 sample. — [CXO Advisory](https://www.cxoadvisory.com/technical-trading/predicting-crypto-asset-returns-with-past-returns-volume/)
- Bitcoin predictor review: 67 of 141 predictors work IS, only 29 OOS. Attention and volume are among the IS predictors that fail OOS per Yae & Tian (2022). — [ResearchGate review](https://www.researchgate.net/publication/396908181_A_Comprehensive_Look_at_Bitcoin_Return_Predictability)
- Google-search effect: significant 2013-2017, not 2020-2025 (weak source). — [GitHub replication](https://github.com/Adeline117/Reproducing-Quantitative-Research)
- BTC perp volume/OI ratio fell from 8.0× in 2021 to 1.5× in 2026, a large change in market structure. — [MarketTrace](https://markettrace.ai/blog/open-interest-analysis)

### Inferences
- **No positive net-of-cost evidence:** for a 1h-1d, human-approved, mostly taker desk on Binance, there is no published evidence that any attention or volume-surge signal is profitable net of costs in 2023-2026.
- **What survives:**
  - Defensive use: avoid or exit short-constrained small caps after volume or attention spikes.
  - Execution or timing use of taker imbalance.
  - Volatility sizing from OI builds.
- **Where to look if the desk tests anything itself:** large, shortable coins, where reversal after attention shocks is statistically significant but only about 8 bps per day gross. It would need maker execution and multi-day holding to beat about 10 bp round-trip plus funding, and the published magnitude suggests it will not.

### Gaps
- I found no 2023-2026 out-of-sample replication of any abnormal-volume or social-attention signal in crypto.
- I found no study that combines fees, small-cap slippage and funding in one P&L for these signals.
- I found no practitioner research from Kaiko, Amberdata, Glassnode, Coin Metrics, Robot Wealth, Quantpedia or Alpha Architect with net-of-cost numbers on volume-spike or attention signals; searches did not surface any. Alpha Architect has only a summary of Liu-Tsyvinski-Wu factors. — [Alpha Architect](https://alphaarchitect.com/factors-investing-in-cryptocurrency/)
