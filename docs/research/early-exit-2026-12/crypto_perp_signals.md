# Crypto-perpetual signals that a trade's premise is failing (early-exit research)

Scope: signals from derivatives and order flow (open interest, funding, liquidations, CVD and taker flow, basis, depth) for a desk trading Binance USDT-M perps, including small-cap altcoins ($10M-$1B) after attention spikes. The desk has 1h bars with trade count and taker-buy volume, 24h OI change, 8h funding, a liquidation stream and ±1-2% depth.

Research date: 9 Dec 2026. Evidence quality legend used below:
- **[Peer-reviewed]**: journal or central-bank working paper.
- **[Preprint]**: arXiv or SSRN, not yet reviewed.
- **[Open study]**: public GitHub or blog study with stated method and numbers, but not reviewed.
- **[Lore]**: educational, news or practitioner claims with no test behind them.

Most of the hard numbers here come from 2024-2026 open studies and preprints, not peer-reviewed work. I found **no** published Kaiko, Glassnode, Laevitas, Coinalyze, Velo, Amberdata or Block Scholes study that tests whether these signals predict forward returns. Those vendors show up only as data sources in news coverage.

---

## 1. Price vs open interest: short covering (price up, OI down) vs new longs (price up, OI up)

### Takeaway
The best test I found covers about 136k hours of Binance BTC, ETH and SOL perps from 2020 to Sep 2026. In it, the four price/OI quadrants carry **no reliable directional information**: continuation runs 43-53% and none of the 12 contrasts reaches p<0.05. What OI does predict is **volatility**: a big 24h OI build (and, to a lesser degree, a big flush) comes before a wider next-day range. The textbook rule that "price up with OI down is weak short covering, price up with OI up is healthy new longs" is lore, not evidence.

### Cited Findings
- **[Open study] MarketTrace, "Open interest doesn't predict direction" (published 16 Sep 2026, updated 2 Dec 2026).**
  - Data: Binance USDT-M perps, 5-minute OI snapshots aligned to 1h closes, coin-denominated OI. BTC from Oct 2020; ETH and SOL from Dec 2021; all to 15 Sep 2026. Valid hours: BTC 52,125, ETH 41,945, SOL 41,825.
  - Overlapping hours were collapsed into non-overlapping episodes.
  - A "move" means both the price change and the OI change exceed their median absolute size. For BTC on a 24h window that is price ≥1.37% and OI ≥2.09%.
  - Source: [MarketTrace](https://markettrace.ai/blog/open-interest-analysis)
- **BTC, 24h window: median forward return and continuation** — [MarketTrace](https://markettrace.ai/blog/open-interest-analysis)

  | Quadrant | Episodes | Median 24h | Continuation 24h | Median 72h | Continuation 72h |
  |---|---|---|---|---|---|
  | Price up, OI up (new longs) | 544 | +0.09% | 51.1% | +0.40% | 51.9% |
  | Price up, OI down (short covering) | 419 | −0.12% | 47.5% | +0.36% | 52.5% |
  | Price down, OI up (new shorts) | 395 | +0.18% | 45.8% | +0.44% | 45.1% |
  | Price down, OI down (long unwind) | 474 | +0.33% | 44.3% | +0.49% | 44.9% |
  | Baseline, all hours | — | +0.02% | — | +0.25% | — |

- **ETH and SOL, 72h continuation.** — [MarketTrace](https://markettrace.ai/blog/open-interest-analysis)
  - Price up, OI up: ETH 47.3%, SOL 49.1%.
  - Price up, OI down: ETH 52.7%, SOL 43.0% (SOL median 72h −1.29%).
  - The signs do not line up across assets.
- **No significance.** None of the 12 contrasts between OI-up and OI-down reached p=0.05; the smallest p-value was 0.059 (SOL, 4h). Every bootstrap interval contained zero, and the BTC sign flipped from year to year. — [MarketTrace](https://markettrace.ai/blog/open-interest-analysis)
- **OI predicts range, not direction.**
  - Next-24h high-to-low range by decile of 24h OI change is U-shaped. BTC: 4.32% in the biggest-flush decile, 4.85% in the biggest-build decile, 3.35-3.43% in the middle deciles. SOL: 7.42% and 7.94% at the extremes vs 5.81% in the middle.
  - In a regression that controls for prior range, a 10-point 24h OI build multiplies the expected next-day range by 1.16 for BTC (t=6.5), 1.07 for ETH (t=2.6) and 1.05 for SOL (t=2.7).
  - Source: [MarketTrace](https://markettrace.ai/blog/open-interest-analysis)
- **Large OI flushes lean slightly bullish.**
  - A 24h OI drop of ≥5% carries no directional information (hit rate 52-53%).
  - A drop of ≥8%, pooled across assets: 57.2% of 367 non-overlapping 72h windows closed up, median +0.92% (p=0.045).
  - BTC alone, ≥10% flush: 65.8% up over 72h (n=73, median +1.70%).
  - Source: [MarketTrace](https://markettrace.ai/blog/open-interest-analysis)
- **[Lore] A second educational source agrees the edge is near chance.** Tradewize's own figures for its quadrant rule show price higher a week later 44% of the time vs 53%, which is barely different from chance. — [Tradewize](https://tradewize.io/blog/how-to-read-open-interest)
- **[Lore] The standard reading.** Price up with OI down = short covering, seen as weaker. Price up with OI up = new longs, seen as trend confirmation. This appears in educational pieces with no test behind it. — [NIFM Academy](https://www.nifmacademy.com/blog/post/451/crypto-trading/crypto-open-interest-explained-what-rising-and-falling-oi-signal)
- **[Lore/news] Live example, 25 Aug 2026.** CoinDesk described BTC's move above $80k as driven by short covering, citing Glassnode data that crypto-margined OI was at an all-time low of about 52,000 BTC. It did not test continuation. — [CoinDesk](https://www.coindesk.com/markets/2026/08/25/a-bitcoin-short-squeeze-for-the-ages-as-futures-open-interest-collapses)

### Inferences
- For exits, the 24h OI change is better used to **size risk or move the stop** than as a "premise failed" trigger.
  - A large OI build while you hold means a wider expected range, so a fixed stop is more likely to be hit by noise.
  - Either cut size or treat the build as crowding.
- A "short-covering rally" (price up, OI down) is not shown to fail more often than a "new-longs rally" on BTC, ETH or SOL. Exiting a long only because OI is falling has no support in this data.
- Every result above is for large caps. The quadrant reading may behave differently on small-cap alts, where a single cohort dominates OI. That is untested; see Gaps.

### Gaps
- I found no Kaiko, Glassnode, Velo, Laevitas, Coinalyze, Amberdata or Block Scholes study testing forward returns by price/OI quadrant.
- I found no quadrant test on small-cap altcoin perps.
- I found no test of a price/OI divergence **during an open position** as an exit rule, as opposed to an entry signal.

---

## 2. Funding as a crowding and exit signal (extreme funding, funding flips)

### Takeaway
The peer-reviewed evidence (Schmeling, Schrimpf and Todorov, BIS 2023, revised 2025, *Management Science*) says high crypto carry (the futures-over-spot premium, which funding reflects) **predicts future crashes**, and that it is driven by trend-chasing, attention-driven retail leverage. A large 2026 open study on Binance funding finds:
- The **raw funding level** predicts returns only at horizons under 8h, and only since 2024.
- **Z-scored funding has no predictive power at any horizon.**
- Trading around extreme-funding settlements loses money after fees.

Funding is best treated as a **slow crowding and crash-risk gauge**, not an hourly exit trigger.

### Cited Findings
- **[Peer-reviewed] "Crypto carry," Schmeling, Schrimpf and Todorov.**
  - Published as BIS WP 1087 (Apr 2023, revised Oct 2025) and in *Management Science*.
  - Average crypto carry is above 10% a year and reaches up to 60% a year.
  - **High carry predicts future price crashes.** Rising carry goes with a rising price of crash insurance.
  - The variation comes from a convenience yield driven by "trend-chasing and attention by smaller investors seeking leveraged upside exposure," combined with scarce arbitrage capital.
  - Sources: [BIS WP 1087](https://www.bis.org/publ/work1087.htm); [Management Science listing](https://pubsonline.informs.org/doi/references/10.1287/mnsc.2024.05069)
  - Caveat: I could not extract the crash-regression coefficients, horizons or crash definition from the BIS page. The full PDF has them: [PDF](https://www.bis.org/publ/work1087.pdf).
  - Scope: BTC and ETH only.
- **[Open study] "funding-rate-alpha" (GitHub, data to Jun-Jul 2026).** — [GitHub: funding-rate-alpha](https://github.com/OctopusTakopi/funding-rate-alpha)
  - Data:
    - Binance USDT-M, 2020-01 to 2026-06: 791 contracts, 2.43M funding settlements, delisted contracts included.
    - About 6.1M settlements across three venues in total.
    - Filtered to a trailing 90-day mean daily volume ≥$5M, which leaves 671 contracts.
  - Raw funding level, pooled:
    - Information coefficient (IC) at 1h is +1.89% (t=6.26).
    - IC at 8h is +1.04%; at 24h it is +0.23% (t=0.79).
    - With the first hour removed, 2-8h effects are not significant pooled.
  - Regime split:
    - **2020-2023:** no effect at 1-8h, and a **significantly negative** effect at 24h (t=−3.0).
    - **2024-2026:** a significant positive effect at every horizon, including 24h (t=8.8).
    - The pooled figure averages two opposite regimes.
  - **90-day z-score of funding: no predictive power at any horizon.** IC at 1h is 0.00%; at 24h it is −0.0007 (t=−0.3).
  - Economics:
    - The 1h decile spread is 3.66 bps vs an 8 bps round-trip cost.
    - In 2025-26 the spread nets +11.4 bps per round trip.
    - The study links the change to funding no longer being pinned at the interest-rate peg: the share of pinned contract-days fell from 61% in 2023 to 7% in 2026.
  - Extreme settlements:
    - Contracts paying ≥8 bps to shorts see price **rise** 24.7 bps over 2h.
    - Contracts paying ≥8 bps to longs see price fall only 4.1 bps, which is not significant.
    - Capturing the settlement loses 9.6-23.7 bps per settlement after taker fees at every threshold tested.
  - By liquidity:
    - The effect is concentrated in less liquid contracts. The 1h IC by volume tercile is +2.38% (smallest), +3.59% (middle), +0.69% (largest).
    - On the 36 largest contracts the 1h effect reverses to −1.32% (t=−2.13).
    - Raising the liquidity floor to $100M turns the price leg negative (−0.5 bps a day).
- **[Preprint] Zamani and Goyal, "Crowded Carry: Crash Risk in Currency and Crypto Markets" (SSRN).**
  - The paper covers Binance perp funding carry.
  - In the FX half, crowding does not predict carry crashes. I could not see the crypto results.
  - Source: [SSRN](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=7731378)
- **[Preprint] Liu, "What Funding Does to Crypto Factor Returns" (SSRN, Nov 2026).** Under 1x isolated margin, liquidations make the perp low-volatility premium insignificant. — [SSRN](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=7736138)
- **[Lore/blog] Delphic Alpha.** A blog backtest says out of sample, most crypto funding-carry PnL comes from the price leg, and funding income is the smaller part. — [Delphic Alpha](https://delphicalpha.substack.com/p/strategy-crypto-funding-carry-makes)
- **[News] Funding during a capitulation.** Around the 10 Oct 2025 crash, Glassnode flagged aggregate funding at its lowest reading since the 2022 bear market. — [CryptoSlate](https://cryptoslate.com/weekend-crypto-black-friday-liquidation-cascade-what-actually-happened/)
- **[Background] He, Manela, Ross and von Wachter, "Fundamentals of Perpetual Futures" (arXiv 2212.06888).** The core theory paper on perp-spot gaps and funding. I did not extract numbers from it. — [arXiv](https://arxiv.org/html/2212.06888v7)

### Inferences
- **The desk's 8h funding, if z-scored, is probably useless as a return predictor.** The one large survivorship-free test finds no z-score signal. Use the **raw level**, and treat it as risk context.
- High positive funding on a long means crowded leverage and higher crash risk (the BIS finding), and the carry is paid against you. That supports **tighter stops or smaller size**, not an immediate exit. The open study finds the short-horizon sign is *positive* for small caps since 2024: high funding goes with continued drift up over the next hours.
- Funding flips (positive to negative): I found **no tested evidence** on flips as an exit trigger. Treat any "flip = reversal" rule as lore.
- The positive short-horizon funding effect lives mostly in **small, illiquid contracts**. That is the desk's altcoin universe, so funding behaviour there will differ from BTC and ETH.

### Gaps
- I could not get the BIS crash-prediction coefficients or horizons (the PDF was not parsed).
- I found no study of funding *flips* or of funding *as an exit rule during an open position*.
- I found no vendor research (Velo, Laevitas, Block Scholes) on forward returns after extreme funding.

---

## 3. CVD and taker-buy-ratio divergence (price makes higher highs while CVD falls)

### Takeaway
**I found no empirical test of CVD/price divergence as a failure signal. It remains practitioner lore.** The closest rigorous work (Binance, 2021-2026) points the *other* way at short horizons:
- Price moves driven by **heavy taker flow** are the ones that partly reverse over 15 minutes, more so as flow intensity rises.
- The gross edge, about 1.3 bp, is too small to trade after a 5 bp cost.

Other work finds that short-horizon order-flow imbalance carries little predictive power beyond minutes.

### Cited Findings
- **[Preprint] Kitron and Wengrowicz, "Short-horizon mean reversion in cryptocurrency markets" (arXiv 2608.21888, Aug 2026).** — [arXiv abstract](https://arxiv.org/abs/2608.21888v1)
  - About 90% of 183 Binance pairs show significant 15-minute directional reversal, vs 2.7% of 187 US stocks and ETFs. This holds in every coin-year since 2021 and on a frozen 6-month holdout.
  - **The reversal concentrates after moves driven by aggressive taker flow and grows with flow intensity.** The order-book depth a move consumed does **not** condition the reversal.
  - The gross edge peaks near 1.3 bp per trade vs a 5 bp round trip. The conservative-accounting AUC gap is +0.011 (95% CI +0.008 to +0.014).
- **[Preprint] arXiv 2607.09426, "The Quarter-Hour Effect".**
  - Short-horizon order-flow imbalance shows little predictive power.
  - The quarter-hour opening imbalance predicts returns over 4-12h.
  - Source: [arXiv](https://arxiv.org/html/2607.09426v2)
- **[Preprint] arXiv 2602.00776, "Explainable Patterns in Cryptocurrency Microstructure".** On tick data for five coins, order-flow imbalance has a monotone effect on returns that **flattens at extremes**. Wider spreads weaken predictability. — [arXiv](https://arxiv.org/html/2602.00776v1)
- **[Preprint/review] Vafin, "Order-Flow Imbalance and Short-Horizon Return Predictability in Cryptocurrency Markets" (SSRN, Jun 2026).**
  - A design and review paper with no new estimates.
  - It notes that crypto's aggressor side is *reported* by the venue rather than estimated, which makes taker-buy volume a clean input.
  - Source: [SSRN](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=6938742)

### Inferences
- Taker-buy volume from Binance klines is the same raw input as CVD, so the desk can **test divergence itself** on its 1h bars.
- The only rigorous evidence describes minute-scale effects that are too small to trade. It does not support the lore that "a rally on weak taker buying is fragile." If anything, *strong*-flow bursts are the ones that partly revert.
- Treat divergence as a **hypothesis to backtest**, not a validated exit rule.

### Gaps
- I found no study on hourly or daily CVD divergence, on taker-buy-ratio divergence on altcoin perps, or on spot-vs-perp CVD divergence (perp-led vs spot-led rallies).
- I found no named, verifiable 2024-2026 practitioner thread on X with numbers on CVD divergence. I did not invent attributions.

---

## 4. Liquidation cascades: what happens next, and their use as exit triggers

### Takeaway
After a cascade, the evidence leans toward a **partial bounce whose size scales with beta**, not a reliable, tradable mean reversion:
- A plain fade of liquidation cascades loses money after fees in two independent practitioner tests.
- Very large OI flushes (≥8-10% in 24h) show a modest upward lean over 72h.

For exits, a cascade **against** your position is mainly a liquidity and gap-risk event. Liquidity in altcoins recovers far more slowly than in BTC and ETH.

### Cited Findings
- **[Open study] Large OI flushes (Binance, 2020-2026).** — [MarketTrace](https://markettrace.ai/blog/open-interest-analysis)
  - ≥8% 24h OI drop: 57.2% of 367 windows up over 72h, median +0.92% (p=0.045).
  - ≥10% drop, 7-day window: 59.0% up, median +1.51% (n=173, p=0.067).
  - BTC alone, ≥10%: 65.8% up over 72h.
  - 8 of the 12 largest BTC daily flushes since 2020 were higher 72h later.
- **[Lore/practitioner test] @stacyonchain on X: eight months fading Hyperliquid liquidation cascades.**
  - The plain fade makes nothing after fees. A filtered version was positive.
  - Control test: the same price move *without* a cascade did worse on most coins, so liquidations themselves carry information.
  - Median lag of the liquidation feed: about 12 minutes.
  - Source: [X article](https://x.com/stacyonchain/article/2122685212962218374)
- **[Blog/walk-forward] Medium/Coinmonks, "Chasing Liquidation Cascade Alpha".**
  - The apparent cross-sectional "alpha" was mostly beta: higher-beta alts crash more in cascades and bounce more afterwards.
  - The out-of-sample BTC cascade-fade **failed**.
  - Source: [Medium](https://medium.com/coinmonks/chasing-liquidation-cascade-alpha-in-crypto-how-to-get-299-return-with-sharpe-3-58-322ef625a8d1)
- **[Open study notes] Open-Alpha-Lab.** Notes that short-horizon crypto reversal is weak or absent after costs. It cites the theory base: Coval and Stafford (2007) on fire sales and Brunnermeier and Pedersen (2009) on margin spirals. — [GitHub](https://github.com/Guillain-RDCDE/Open-Alpha-Lab/blob/main/studies/586-liquidation-cascade/docs/references.md)
- **[Preprint] arXiv 2608.03616.** Models the liquidation-cascade "engine" as subcritical branching inside a first-order transition. This is mechanism work, not return prediction. — [arXiv](https://arxiv.org/pdf/2608.03616)
- **[News] The 10 Oct 2025 cascade, the largest on record.**
  - About $19B of forced liquidations in 24h. KuCoin's brief splits it as $16.69B longs and $2.46B shorts. Sources: [KuCoin](https://www.kucoin.com/news/flash/crypto-market-sees-19-15b-liquidation-event-on-october-10-2025); [CoinGecko](https://www.coingecko.com/learn/october-10-crypto-crash-explained)
  - Kaiko data showed bid-side liquidity nearly disappearing across major exchanges at peak selling. — [CryptoSlate](https://cryptoslate.com/weekend-crypto-black-friday-liquidation-cascade-what-actually-happened/)
  - Amberdata, cited by CoinShares: OI across futures markets fell from $175B to $125B in under a day. — [CoinShares](https://coinshares.com/fr/insights/knowledge/billions-in-liquidations-what-happened)
  - **Altcoin OI fell from about $70B before the crash to about $30B by mid-Dec 2025. A year later, BTC and ETH liquidity had come back while altcoins lagged.** — [Crypto Briefing](https://cryptobriefing.com/bitcoin-ether-liquidity-rebounds-altcoins-lag/)
  - Realized trader losses were estimated at only 5-15% of the headline liquidation figure. — [Cryptonews](https://cryptonews.com/exclusives/19b-crypto-liquidations-didnt-mean-19b-in-losses/)

### Inferences
- **As an exit trigger, a liquidation burst on your own side** (long liquidations while you are long) means the move is mechanical and liquidity is thin.
  - Stops will slip; the ±1-2% depth can vanish, as the Kaiko observation on 10 Oct shows.
  - The evidence that price partly bounces afterwards argues against panic-selling *into* the cascade's tail. The rule can be: exit early, while the burst starts, or wait for the flush to finish.
  - The desk's liquidation stream may lag by minutes (about 12 minutes on Hyperliquid per the X test), so on 1h bars it confirms a cascade more than it anticipates one.
- **A short-liquidation burst on your long** (a squeeze in your favour) followed by an OI flush is the setup where gains are most at risk of retracing, since the bounce is beta-like and partial. This is inference only; I found no direct test.
- Small-cap altcoins take the largest, slowest liquidity hit after systemic cascades, as the 10 Oct 2025 aftermath shows.

### Gaps
- I found no peer-reviewed study of forward returns after liquidations on Binance perps.
- I found no study specific to small caps, and no test of "exit on a burst on the same side" vs "hold" as a rule.
- Half-life figures of "3-5 days" for post-cascade reversion appear in a Zenodo chapter and a blog with no method I could verify ([Zenodo](https://zenodo.org/records/19132841/files/main.pdf)). They are not used as evidence here.

---

## 5. Small-cap altcoin pumps and attention spikes: half-life and fade evidence

### Takeaway
The evidence that attention spikes fade is the **strongest and most consistent** in this research. It is strongest for the most-watched events.
- Binance listings (470 events, 2021-2026): the median token is down at every horizon from the listing-day close: −4.5% at 1 day, −11.5% at 7 days, −21.5% at 30 days.
- The fade is **steepest in the highest-attention (turnover) quintile**: −23.5% in week one, vs −0.6% for the quietest quintile.
- Coordinated pumps peak within minutes and reverse.
- Abnormal Twitter attention predicts weak returns after the initial jump.

No study I found reports an explicit "half-life". The fade is front-loaded in the first 1-7 days and keeps going to 30 days.

### Cited Findings
- **[Open study] Binance listing event study (GitHub, 2021-2026).** — [GitHub: binance-listing-study](https://github.com/Asalio123/binance-listing-study)
  - Sample: 470 Binance USDT listings. Delisted tokens are kept, rebuilt point-in-time from data.binance.vision. Returns are measured from the listing-day close.
  - Median return: +1d −4.45% (33% positive); +3d −8.87% (27%); +7d −11.45% (29%); +14d −14.51% (29%); +30d −21.53% (29%). Bootstrap intervals exclude zero at every horizon.
  - Week one weighted by day-0 turnover: −28.72%; BTC-adjusted −35.46%.
  - **Median week-one return by day-0 turnover (attention) quintile: −0.6%, −5.0%, −14.5%, −16.8%, −23.5%.** The gradient of −22.9 pp has an interval that excludes zero.
  - Pre-announcement run-up: +24.4% median over the 3 days before the announcement on venues where the token already traded.
  - A Bybit holdout (415 events) reproduces the fade (−10.34%, adjusted p=8×10⁻¹⁴). But "first-week extremes predict continuation" there (r=+0.37), and the gradient from volatility to fade failed.
  - Delisting announcements: −28.5% on the day.
- **[News/vendor] CryptoRank, as cited by Yahoo Finance.** Of 100 tokens Binance listed in 2025, 93 traded in the red. Median ROI was 0.22x. The pattern was similar on Hyperliquid perps. — [Yahoo Finance](https://finance.yahoo.com/news/weak-2025-token-listing-returns-075654664.html)
- **[Blog] FMZ.** Newly listed Binance **perpetual** contracts (2023) tended to decline over long periods. The author suggests gains were realized before the listing. — [FMZ](https://www.fmz.com/bbs-topic/10292)
- **[Vendor] The TIE counterpoint.** Of 14 tokens already on three or more major exchanges, a Binance listing produced a peak of about +7% around day 9 and a milder decline afterwards. The sample is small and selection is likely. — [The TIE](https://www.thetie.io/insights/what-a-binance-listing-delivers-for-already-listed-tokens)
- **[Peer-reviewed/working paper] Li, Shin and Wang, "Cryptocurrency Pump-and-Dump Schemes".** Prices peak within minutes and reverse quickly. The data is from 2017-2018. — [ABFER PDF](https://abfer.org/media/abfer-events-2019/annual-conference/investment-finance/AC19P3078_Cryptocurrency_Pump-and-Dump_Schemes.pdf)
- **[Working paper] Hamrick, Gandal et al., "An examination of the cryptocurrency pump and dump ecosystem".**
  - Median price change from pre-pump to post-pump of −38% for Telegram pumps, as quoted in a search excerpt that I did not verify in the full text.
  - 45% of Telegram pumps ran on Binance, Bittrex or both. Data from 2017-2018.
  - Source: [UChicago BFI PDF](https://bfi.uchicago.edu/wp-content/uploads/Gandal-Neil-etal-An-examination-of-the-cryptocurrency-pump-and-dump-ecosystem.pdf)
- **[Preprint] arXiv 2609.01176, "Don't You Know, Pump it Up!" (2026).**
  - The mean pump phase lasts 14.6 min and the mean dump phase 32.1 min.
  - Caveat: a reviewer notes that the event definition uses reversal thresholds, so a sharp reversal is partly built in by construction.
  - Sources: [arXiv](https://arxiv.org/html/2609.01176v1); [Pith critique](https://pith.science/paper/2609.01176)
- **[Peer-reviewed/working paper] La Morgia et al., "The Doge of Wall Street".** Analysis and detection of crypto pump-and-dumps. — [ACM](https://dl.acm.org/doi/fullHtml/10.1145/3561300)
- **[Preprint] Maître, Weigert and Pugachyov, "Twitter-Based Attention and the Cross-Section of Cryptocurrency Returns" (SSRN, data 2018-2022).**
  - Abnormal Twitter attention goes with higher same-day and next-day returns.
  - But coins with high abnormal attention earn **low future returns after the initial increase**, which the authors read as overreaction.
  - Sources: [SSRN](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=5010136); [PDF](http://wp.lancs.ac.uk/fofi2024/files/2024/04/FoFI-2024-148-Nikolay-Pugachyov.pdf)
- **[Peer-reviewed/NBER] Liu and Tsyvinski, "Risks and Returns of Cryptocurrency".**
  - The counterpoint for majors: high Google-search attention predicts *higher* returns over 1-2 weeks for BTC, 1 week for XRP, and 1-6 weeks for ETH.
  - This is about large caps and slow-moving attention, not spikes in small caps.
  - Source: [NBER w24877](https://www.nber.org/system/files/working_papers/w24877/w24877.pdf)
- **[Link to section 2] The attention mechanism behind carry.** BIS finds carry and crash risk are driven by "attention by smaller investors seeking leveraged upside". The same retail-attention leverage that inflates funding on pumped alts is the documented source of crash risk. — [BIS WP 1087](https://www.bis.org/publ/work1087.htm)

### Inferences
- For a long entered on an attention spike, the **base rate is against holding.** About 70% of listing-type spikes are lower at every horizon from day 1 to day 30, and the more attention, the worse.
  - A **time-based exit**, or a stop that tightens through the first 1-7 days, is better supported than waiting for a derivatives signal.
- The Bybit result that "first-week extremes predict continuation" is a caution: a minority of spikes trend. The fade is a base rate, not a certainty.
- Day-0 turnover (or the desk's trade count and volume vs baseline) is a **tested proxy** for how hard a spike is likely to fade.
- The pump-and-dump literature uses minute-scale data, mostly from 2017-2019, on spot exchanges. It applies to perps only by analogy.

### Gaps
- I found no study of attention-spike decay specifically on **perps** for $10M-$1B caps (as opposed to listings or spot P&Ds).
- I found no explicitly estimated half-life.
- I found no study combining an attention spike with funding/OI build to separate continuations from fades.

---

## 6. Regime signals (BTC trend and volatility) for holding altcoin longs

### Takeaway
I found **thin direct evidence** on conditioning altcoin-long holds on BTC trend or volatility.
- Time-series momentum in crypto (including BTC) is documented, and crypto factor betas are strongly regime-dependent.
- The clearest recent regime fact: after the 10 Oct 2025 systemic deleveraging, altcoin OI fell by more than half and liquidity had still not recovered a year later, while BTC and ETH had.

### Cited Findings
- **[Peer-reviewed/NBER] Liu and Tsyvinski.** Crypto returns show time-series momentum, and attention predicts returns over 1-6 weeks for majors. — [NBER w24877](https://www.nber.org/system/files/working_papers/w24877/w24877.pdf)
- **[Thesis] Aalborg University master's thesis (2026).** Crypto factor market beta was positive in the COVID recovery and turned negative in the 2022 crash. Factor relationships are "highly regime-dependent and unstable". — [AAU thesis](https://projekter.aau.dk/projekter/files/839386480/master_thesis_final2026.pdf)
- **[Preprint] Kakushadze and Yu (arXiv 1903.06033).** A strategy that holds alts long only when their momentum is positive, against a constant BTC short. They identify which part of the cross-section carries significant altcoin-vs-BTC alpha. — [arXiv](https://www.arxiv.org/pdf/1903.06033)
- **[Working paper] Zarattini, Pagani and Barbon, "Catching Crypto Trends" (SFI 25-80).** Trend-following on BTC and alts with volatility-based sizing. I did not extract its BTC-conditioning results. — [IDEAS/RePEc](https://ideas.repec.org/p/chf/rpseri/rp2580.html)
- **[Peer-reviewed] CTREND (JFQA).** A cross-sectional trend factor across more than 3,000 coins. — [Cambridge](https://www.cambridge.org/core/product/4C1509ACBA33D5DCAF0AC24379148178)
- **[Blog] Beta drives the cascade bounce.** Higher-beta alts crash more in cascades and bounce more afterwards. Altcoin exposure is effectively levered BTC exposure in stress. — [Medium](https://medium.com/coinmonks/chasing-liquidation-cascade-alpha-in-crypto-how-to-get-299-return-with-sharpe-3-58-322ef625a8d1)
- **[News] Post-10 Oct 2025 regime.** Altcoin OI went from about $70B to about $30B by mid-Dec 2025. A year on, BTC and ETH liquidity was back while altcoins lagged. — [Crypto Briefing](https://cryptobriefing.com/bitcoin-ether-liquidity-rebounds-altcoins-lag/)
- **[Open study] Funding regimes can reverse a signal.** The same funding signal flipped sign between 2020-23 and 2024-26. Any regime rule must be re-validated by period. — [GitHub: funding-rate-alpha](https://github.com/OctopusTakopi/funding-rate-alpha)
- **[Open study] OI builds widen BTC ranges.** A big BTC OI build multiplies next-day BTC range by 1.16 per 10 pts (t=6.5). This is a usable leading indicator of BTC volatility, which spills into alts through beta. — [MarketTrace](https://markettrace.ai/blog/open-interest-analysis)

### Inferences
- A defensible, though not directly tested, rule set: hold altcoin longs only while BTC's time-series trend is up.
  - Tighten or exit when BTC volatility, or the leading proxy of a BTC 24h OI build, spikes.
  - Altcoin drawdowns in BTC stress are beta-amplified, and their liquidity recovers slowly.
- Signal behaviour itself changes by regime (the funding sign flip around 2024). Any exit rule needs to be validated separately on 2024-2026 data.

### Gaps
- I found no study that measures altcoin-perp forward returns conditioned on BTC trend or volatility state. In particular, nothing on small caps, nothing on 2024-2026, and nothing on BTC dominance as a regime switch.
- I found no data-vendor research (Kaiko, Glassnode, Block Scholes) on altcoin beta to BTC in stress that I could verify.
- **Order-book depth (±1-2%) and basis** as exit signals: apart from the Kaiko bid-depth observation on 10 Oct 2025 and the Kitron and Wengrowicz finding that consumed depth does *not* condition reversal, I found no tested evidence. Both remain untested for this desk.
