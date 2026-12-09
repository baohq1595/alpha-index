# Quantitative evidence on early-exit and stop rules (discretionary and systematic trades)

Scope note: 19 tool calls of searching and fetching. Several primary PDFs were blocked (MIT DSpace 429, core.ac.uk 403, City University Anubis block, a Bolivian central-bank mirror timed out). Where a number comes from a secondary summary (CXO Advisory, Alpha Architect, a blog quoting the paper) rather than the paper itself, it says so. Nothing below comes from memory without a source. Anything unsourced sits in the Gaps sections.

## 1. What the stop-loss literature says, and when stops help or hurt

### Takeaway
The theory is settled. Under a random walk, a stop-loss always lowers expected return. A stop can add return only when returns have momentum (positive serial correlation) or switch between regimes. The equity evidence gives a big stop-loss gain on momentum portfolios (gross of costs). On single stocks after costs it gives a small loss or a draw. So the gain is in tail and drawdown control, not in average return, unless the asset trends.

### Cited Findings
**Kaminski & Lo, "When Do Stop-Loss Rules Stop Losses?" (Journal of Financial Markets 18, 2014, pp. 234-254; working-paper drafts from 2008)**
- Method: compares a portfolio's expected return with and without a simple 0/1 stop-loss rule. The difference is the "stopping premium." — [MIT DSpace record](https://dspace.mit.edu/handle/1721.1/114876); [IDEAS/RePEc](https://ideas.repec.org/a/eee/finmar/v18y2014icp234-254.html)
- Under the Random Walk Hypothesis (i.i.d. returns), the stopping premium is always negative: a simple stop-loss always lowers expected return. — [CXO Advisory summary](https://www.cxoadvisory.com/technical-trading/do-stop-losses-work/); [MIT DSpace thesis record](https://dspace.mit.edu/handle/1721.1/40384)
- With momentum and/or regime switching, the stopping premium can be positive. — [CXO Advisory](https://www.cxoadvisory.com/technical-trading/do-stop-losses-work/)
- Empirical result: on monthly US stock and bond index returns, Jan 1950 to Dec 2004, the rule switched from equities to long-term bonds when it stopped out. It added 50-100 bp per month (0.5-1.0%/month) vs buy-and-hold during the stopped-out periods, excluding frictions. The rule seemed to pick periods when long bonds clearly beat equities. — [Kaminski MIT thesis record](https://dspace.mit.edu/handle/1721.1/40384); [CXO Advisory](https://www.cxoadvisory.com/technical-trading/do-stop-losses-work/)
- The 2014 journal abstract (daily futures data) says that at longer sampling frequencies, some stop-loss rules can raise expected return while cutting volatility a lot. — [search summary of DSpace/RePEc abstracts](https://dspace.mit.edu/handle/1721.1/114876). Caution: the 1950-2004 figure is from the thesis and working paper. I could not open the journal PDF to confirm the final-version numbers.

**Lo & Remorov, "Stop-Loss Strategies with Serial Correlation, Regime Switching, and Transaction Costs" (Journal of Financial Markets 34, 2017, pp. 1-15; working paper Nov 2015)**
- Data: daily returns on US common stocks, 1964-2014, using actual half bid-ask spreads where available. Simulations assume 0.2% per trade, the average half spread in 2013-14. — [CXO Advisory in-depth summary](https://www.cxoadvisory.com/equity-premium/stop-losses-on-stock-positions-in-depth)
- Thresholds tested: daily stops from 0% to -6%; 10-day cumulative stops from 0% to -14%; re-entry when cumulative return goes back above a level. — [CXO Advisory](https://www.cxoadvisory.com/equity-premium/stop-losses-on-stock-positions-in-depth)
- Tight daily stops cut returns a lot vs buy-and-hold, mainly because of trading costs. — [MIT DSpace](https://dspace.mit.edu/handle/1721.1/107017); [CXO Advisory](https://www.cxoadvisory.com/equity-premium/stop-losses-on-stock-positions-in-depth)
- Wide stops had lower raw returns than buy-and-hold. Wide 10-day stops roughly matched buy-and-hold on a risk-adjusted basis, mainly through lower downside volatility. They consistently raised skewness and cut max drawdown (no numbers given in the summary). — [CXO Advisory](https://www.cxoadvisory.com/equity-premium/stop-losses-on-stock-positions-in-depth)
- Stops can beat buy-and-hold for stocks with high enough serial correlation. In simulation the break-even is roughly linear in volatility and autocorrelation. Stock return autocorrelation was positive in the first half of the sample and significantly negative in the second half, so tight stops lose in the recent regime. — [CXO Advisory](https://www.cxoadvisory.com/equity-premium/stop-losses-on-stock-positions-in-depth); [econbiz record](https://econbiz.de/Record/stop-loss-strategies-with-serial-correlation-regime-switching-and-transactions-costs-andrew/10013011284)
- Regime switching: wide stops pay when bull-regime volatility is low, bear-regime volatility is high, and switches are rare. — [CXO Advisory](https://www.cxoadvisory.com/equity-premium/stop-losses-on-stock-positions-in-depth)
- Execution detail that matters: acting on the prior close's signal (delayed execution) was marginally better for most settings and clearly better for tight stops, because of one-day reversal. Quick re-entry usually helped tight stops. Spreads widen in crashes, exactly when stops fire. — [CXO Advisory](https://www.cxoadvisory.com/equity-premium/stop-losses-on-stock-positions-in-depth)

**Han, Zhou & Zhu, "Taming Momentum Crashes: A Simple Stop-Loss Strategy" (SSRN 2014, revised 2016)**
- Data: US common stocks, Jan 1926 to Dec 2013. Six-month formation, one-month skip, one-month hold, decile long-short. A stock-level stop-loss is set from the formation price, with the liquidation limit order at 1.5x the threshold (15% gives 22.5%). — [CXO Advisory](https://www.cxoadvisory.com/technical-trading/stop-losses-to-avoid-stock-momentum-crashes/)
- Equal-weighted momentum, gross: 0.99%/month mean, 6.01% std, monthly Sharpe 0.17, worst month -49.8%. — [CXO Advisory](https://www.cxoadvisory.com/technical-trading/stop-losses-to-avoid-stock-momentum-crashes/)
- With a 15% stop: 1.93%/month, 4.61% std, Sharpe 0.40, 3-factor alpha 2.01% (vs 1.27%), worst month -17.4%. About 10-11% of stocks were stopped out per month. Turnover rose from 39% to 49% (winners) and from 45% to 59% (losers). — [CXO Advisory](https://www.cxoadvisory.com/technical-trading/stop-losses-to-avoid-stock-momentum-crashes/)
- 10% stop: Sharpe 0.50, worst month -15.4%. 20% stop: Sharpe 0.32, worst month -16.79%. — [CXO Advisory](https://www.cxoadvisory.com/technical-trading/stop-losses-to-avoid-stock-momentum-crashes/)
- Value-weighted worst month: -65.34% (plain momentum) vs -23.69% (10% stop). — [HVST summary, via search](https://www.hvst.com/posts/momentum-and-stop-losses-oNRTmKm1)
- Caveats, as stated by CXO: all gross of costs; frictions for stopped-out illiquid stocks may be very high; shorting losers may be infeasible; possible data snooping across thresholds and execution variants; results may hinge on a few crashes. — [CXO Advisory](https://www.cxoadvisory.com/technical-trading/stop-losses-to-avoid-stock-momentum-crashes/); [Alpha Architect review](https://alphaarchitect.com/2016/08/taming-the-momentum-roller-coaster-fact-or-fiction/)

**Detko, Ma & Morita, "Re-examining the Hidden Costs of the Stop-Loss" (2008)**
- Stops cut volatility, but the opportunity cost of exiting losers that later reverse offsets much of that benefit. Trailing stops lower expected return in uptrending markets and raise it in downtrending markets. Profit-taking stops behave similarly. Frictions excluded; no numbers in the summary. — [CXO Advisory](https://www.cxoadvisory.com/technical-trading/do-stop-losses-work/)

### Inferences
- For the desk: a stop or early exit is a bet that losses predict more losses (positive conditional autocorrelation) over the holding horizon. Before adding any invalidation rule, measure the autocorrelation of returns after a trade goes against you, per bar size (1h/4h/1d). If it is negative (mean-reverting), early exits will lose money the way tight daily stops did in Lo & Remorov.
- The robust benefit across these papers is tail control (worst month, drawdown, skew). Average return gains appear mainly in momentum or regime settings and are gross of costs. Crypto perps carry taker fees, funding and slippage, which hit a tight exit rule hardest.
- Han/Zhou/Zhu's "trigger at X, fill at 1.5X" assumption is a reminder: in fast markets the realized exit is worse than the trigger. A backtest should model gap-through fills, especially on small-cap altcoins.

### Gaps
- Could not open the Kaminski & Lo 2014 journal PDF (HTTP 429/403). The final paper's exact parameters (gamma, delta, J) and futures-data numbers are unverified.
- The Lo & Remorov numbers (Sharpe values, drawdown figures) were not in the summary; only qualitative direction is confirmed.
- "Breaking into the Blackbox: Trend Following, Stop Losses and the Frequency of Trading" (Clare, Seaton, Smith & Thomas, SSRN 2126476) turned up in search, but the PDF was blocked by bot protection. Its findings on trailing stops vs monthly trend rules are not captured.

## 2. Time stops and MAE/MFE ("edge ratio") analysis

### Takeaway
I found no peer-reviewed or out-of-sample study showing that "close trades that haven't worked after N bars" improves net returns in general. The evidence is practitioner heuristics: MAE/MFE histograms, and an "edge ratio" of ATR-normalized MFE over MAE. They are useful diagnostics for placing stops and time limits, but they overfit easily and need 50-100+ trades per setup.

### Cited Findings
- Edge ratio is defined as ATR-normalized MFE divided by ATR-normalized MAE, averaged over trades (or over N bars after entry). A value above 1 means favorable excursion beats adverse excursion on average. It is used to compare entries and to guide stop/target placement. — [daytrading.com](https://www.daytrading.com/edge-ratio); [journalplus](https://journalplus.co/metrics/edge-ratio)
- StrategyQuant reports that a pseudo edge ratio (MFE/MAE) was a useful filter for picking strategies in its own testing. This is a vendor claim with no published numbers. — [StrategyQuant blog](https://strategyquant.com/blog/edge-ratio-in-strategyquant-x/)
- Time-stop heuristic: find when winners usually reach their MFE peak and set the time stop just past that cluster (e.g. peak at ~20 min, stop at 25 min). It only helps when MFE timing clusters; otherwise price exits are preferred. TradesViz recommends at least 50-100 trades per setup to avoid overfitting. Opinion and practice guidance, no test results. — [TradesViz time stop](https://www.tradesviz.com/glossary/time-stop/); [TradesViz MFE/MAE duration](https://www.tradesviz.com/glossary/mfe-mae-duration/)
- Excursion analysis is path-dependent. With bar data you must decide whether the stop or the target was touched first inside a bar. — [signal_analyzer docs](https://alihaskar.github.io/signal_analyzer/concepts)
- One practitioner who forward-tested strategies ranked by MFE/MAE statistics reports the backtest's information held only about 60% of the time out of sample. Anecdotal. — [Automated Trading Strategies substack](https://automatedtradingstrategies.substack.com/p/strategies-with-the-best-entry-and)
- An MQL5 practitioner post argues that 5% of trades produced all of the profit on a gold EA, so it dropped the take-profit. This illustrates that fixed targets and early exits can cut the fat right tail in trend systems. Anecdotal. — [MQL5 blog](https://www.mql5.com/en/blogs/post/774899)
- The triple-barrier method builds the time stop in as a "vertical barrier" (see section 4). In the Hudson & Thames replication it was set to one day for the trend-following model. — [Hudson & Thames](https://hudsonthames.org/does-meta-labeling-add-to-signal-efficacy/)

### Inferences
- A defensible desk procedure (my inference, not a published result): for each strategy, plot the share of eventual winners vs losers that are still in loss after k bars, and the conditional expected remaining P&L given "no MFE above x ATR by bar k." A time stop is justified only where the conditional expected remaining P&L, net of exit cost, is below zero. Confirm it on held-out data.
- Edge ratio by bar k (e-ratio curve) is a cheap way to see whether a signal's edge decays by bar k. Where the curve flattens or drops is a candidate horizon for the vertical barrier.

### Gaps
- No primary source for Sweeney's "Maximum Adverse Excursion" (1997) numbers was retrieved. Its specific claims (e.g. that winners rarely go beyond a given MAE) are unverified here.
- No Van Tharp or Kevin Davey quantitative results on time stops were found in this search.
- No academic study of time stops (close after N bars without progress) on any asset class was found.

## 3. Trailing exits (ATR/Chandelier, Parabolic SAR, breakeven moves)

### Takeaway
The evidence is mixed and mostly weak. Academic work says trailing stops help in downtrends and hurt in uptrends (Detko et al.), and that they cut drawdown more reliably than they raise return. Crypto-specific claims of large gains come from preprints, vendors or single-developer tests, and they conflict. I found no rigorous test of Chandelier, Parabolic SAR or breakeven moves.

### Cited Findings
- Trailing stops lower expected return in uptrending markets and raise it in downtrending markets (gross of frictions). — [CXO Advisory on Detko, Ma & Morita 2008](https://www.cxoadvisory.com/technical-trading/do-stop-losses-work/)
- Palazzi et al. (Journal of Futures Markets, 2025), pairs trading on ten major cryptocurrencies, 2019-2024: adding an adaptive trailing stop-loss and a volatility filter reduced max drawdown and gave better risk-adjusted returns than buy-and-hold and momentum. Per-component ablation numbers not retrieved. — [Wiley: Trading Games](https://onlinelibrary.wiley.com/doi/full/10.1002/fut.70018)
- Bui & Nguyen (arXiv 2602.11708, Feb 2026, not peer-reviewed): trend following on 150+ crypto pairs, 6-hour bars, monthly rebalance, out-of-sample 2022-2024. The full strategy reports Sharpe 2.41, max drawdown -12.7%, Calmar 3.18. A search snippet says the dynamic trailing stop (calibrated to intraday volatility regimes) adds +0.73 Sharpe and cuts MDD by 9.7 pp in ablation. I could not confirm that against the paper body, and it is unclear whether the figures are net of costs. — [arXiv abstract](https://arxiv.org/abs/2602.11708)
- Vendor claim: Altrady says trailing stops gave 23.7% better risk-adjusted returns than fixed stops during Bitcoin's 2022 bull run. No method shown; treat as marketing. — [search summary; vendor source not opened](https://dev.to/trendrider/i-tested-4-stop-loss-methods-on-my-crypto-bot-heres-what-actually-works-47i0)
- Single-developer crypto bot test: trailing stops made about 8% less total profit than a fixed -3.5% stop. ATR-based stops did better, and the gain was largest on altcoins. Anecdotal, small sample. — [DEV Community post](https://dev.to/trendrider/i-tested-4-stop-loss-methods-on-my-crypto-bot-heres-what-actually-works-47i0)
- Contradiction: the vendor claim and the preprint favor trailing stops; the developer test and Detko et al. (in uptrends) do not. — sources above.

### Inferences
- The Detko result plus the momentum results in section 1 suggest that a trailing stop is in effect a trend or regime bet. On a long-biased altcoin book in a bull phase it will mostly cut winners. On perps where you trade both sides, its value depends on whether the trade's direction keeps trending after entry.
- Volatility-scaled (ATR) widths look more robust than fixed-percent widths across coins of different volatility. This rests on practitioner evidence only.

### Gaps
- No quantitative study found on the Chandelier exit, Parabolic SAR or breakeven-stop moves.
- Clare et al. ("Breaking into the Blackbox," SSRN 2126476) probably addresses trailing stops vs trend rules, but it was inaccessible.

## 4. Triple-barrier method and meta-labeling (López de Prado)

### Takeaway
The triple-barrier method labels each trade by which comes first: a profit barrier, a loss barrier (both scaled to volatility), or a time (vertical) barrier. Meta-labeling trains a second model to decide whether to act on a primary signal, and how big. In one public replication on E-mini futures it raised out-of-sample precision modestly (trend 0.48 to 0.54; mean-reversion 0.17 to 0.20). I found no peer-reviewed evidence that a meta-model used as an in-trade exit decider improves net returns.

### Cited Findings
- Setup in the Hudson & Thames replication: S&P 500 E-mini tick data turned into dollar bars, CUSUM-filter event sampling, horizontal barriers at a multiple of daily volatility, vertical barrier one day for trend following. Primary models: 20/50 SMA crossover and Bollinger bands (1.5 sd). Meta-model: random forest with up-sampling, features of volatility, 1-5 day autocorrelation, 1-5 day momentum, RSI. — [Hudson & Thames](https://hudsonthames.org/does-meta-labeling-add-to-signal-efficacy/)
- Out-of-sample (2018-01 to 2019-01), primary vs meta. Mean reversion: accuracy 17% vs 63%, precision 0.17 vs 0.20. Trend following: accuracy 48% vs 55%, precision 0.48 vs 0.54. The article says all out-of-sample metrics improved for mean reversion. For trend following not every metric improved, but risk-adjusted results did. Sharpe values are only in tables or figures not captured; no bet sizing was applied. — [Hudson & Thames](https://hudsonthames.org/does-meta-labeling-add-to-signal-efficacy/)
- Note: the accuracy jump (17% to 63%) partly comes from the meta-model filtering out trades (saying "no"), not from better precision. Precision moved only 0.17 to 0.20. — derived from the [Hudson & Thames](https://hudsonthames.org/does-meta-labeling-add-to-signal-efficacy/) table
- The meta-labeling architecture: Joubert (2022) set out the general design, and follow-on work uses sigmoid "optimal position sizing" fitted to maximize risk-adjusted return (Meyer 2023). — [Wikipedia: Meta-Labeling](https://en.wikipedia.org/wiki/Meta-Labeling)
- Recommended evaluation: measure the secondary model's value as the improvement in full-strategy Sharpe over the primary alone, and report both. — [5x5x5x5 quant lessons](https://5x5x5x5.github.io/quant-lessons/ml/meta-labeling/)
- Warning: a large search over barrier parameters can produce a convincing winner by chance. — [quantt triple-barrier guide](https://www.quantt.co.uk/resources/triple-barrier-method)

### Inferences
- For "close early when the premise is invalidated," the natural extension is a meta-model evaluated at each bar of an open trade (P(trade hits profit barrier before loss/time barrier | info at bar t)). Exit when that probability falls below the break-even level implied by the remaining barrier distances and costs. This is an inference; no source tested it.
- Labels for such a model come straight from triple-barrier outcomes re-computed from each bar t of the trade. Overlapping labels require purged/embargoed cross-validation (see section 6).

### Gaps
- Joubert's own paper (Journal of Financial Data Science, 2022) and the Meyer/Joubert/Alfeus follow-ups were not opened, so their reported Sharpe uplifts are not captured.
- López de Prado's AFML chapter 3 text was not fetched; the method description here relies on the Hudson & Thames replication.
- No crypto meta-labeling study with net-of-cost numbers was found.

## 5. Crypto-specific evidence (2020-2026)

### Takeaway
The crypto evidence is thin but points the same way as equities: stop-loss rules on crypto momentum cut downside risk sharply and, in one study, turned a losing cross-sectional momentum strategy into a winning one. Crypto momentum crashes badly, which is exactly the setting where stops add value.

### Cited Findings
- Sadaqat & Butt, "Stop-loss rules and momentum payoffs in cryptocurrencies" (Journal of Behavioral and Experimental Finance 39, 2023): 147 cryptocurrencies, Jan 2015 to Jun 2022. Stop-loss momentum beats benchmark momentum on returns, Sharpe and alpha, and robustness checks support stops for managing crypto downside risk. Framed as a cure for the disposition effect. — [IDEAS/RePEc](https://ideas.repec.org/a/eee/beexfi/v39y2023ics2214635023000473.html); [IBA summary](https://sbs.iba.edu.pk/stop-loss-rules-momentum-payoffs-cryptocurrencies.php)
- Monthly returns as quoted by a blog: cross-sectional momentum -8.024% (t = -2.221), time-series momentum 3.340% (t = 0.802), stop-loss momentum 9.127% (t = 4.054). Not checked against the paper (the PDF mirror timed out); cost treatment unknown. — [Harbourfront Technologies blog](https://harbourfronttechnologies.blogspot.com/2023/09/are-stop-loss-orders-effective-in.html?m=0)
- A later study of large-cap crypto (2016-2023) finds crypto momentum is subject to severe crashes (no stop-loss test). — [Springer, FMPM 2025](https://link.springer.com/article/10.1007/s11408-025-00474-9)
- Pairs trading on 10 major coins with an adaptive trailing stop (2019-2024) and a trend-following preprint on 150+ pairs (2022-2024, 6h bars) both report lower drawdown and better risk-adjusted returns. — [Palazzi et al. 2025, JFM](https://onlinelibrary.wiley.com/doi/full/10.1002/fut.70018); [arXiv 2602.11708](https://arxiv.org/abs/2602.11708)

### Inferences
- A 9%/month stop-loss momentum return on 147 coins, many illiquid, is very likely inflated by fills at the stop price and by costs. Treat it as directional evidence only.
- For USDT-M perps, funding payments add a holding cost, which shifts the time-stop trade-off toward earlier exits on trades with no progress, especially when funding runs against the position. This is an inference; I found no study measuring it.

### Gaps
- No study found on time stops or invalidation exits specifically on Binance perps or on 1h/4h bars.
- No study found that includes funding costs in exit-rule evaluation.
- Sadaqat & Butt's stop thresholds, rebalancing frequency and cost assumptions are not captured.

## 6. Statistical pitfalls and how to validate an exit rule

### Takeaway
Exit rules are easy to overfit because there are many free parameters (width, trail, N bars, breakeven trigger), and the best one picked from many trials looks good by chance. Validate with a count of trials and a Deflated Sharpe or PBO correction. Use walk-forward or purged CV. Compare against random or matched-time exits and against hold-to-original-stop/target, all net of costs and slippage.

### Cited Findings
- Probability of Backtest Overfitting (Bailey, Borwein, López de Prado, Zhu; Journal of Computational Finance): published backtests almost never report how many trials led to the discovery, and the chance of picking an overfit strategy rises fast with the number of trials. — [SSRN 2326253](https://papers.ssrn.com/abstract=2326253); [eScholarship PDF](https://escholarship.org/content/qt4w1110bb/qt4w1110bb.pdf)
- Deflated Sharpe Ratio (Bailey & López de Prado): corrects a reported Sharpe for selection bias under multiple testing and for non-normal returns (skew, kurtosis). The expected maximum Sharpe across trials rises with the trial count, so the best trial must be judged against that maximum. — [SSRN 2460551](https://papers.ssrn.com/abstract=2460551)
- The R package `pbo` computes PBO, performance degradation and stochastic dominance from a matrix of backtest trials. — [CRAN pbo vignette](https://cran.r-project.org/web/packages/pbo/vignettes/pbo.html)
- Random-entry/exit benchmarking: run many random-entry (or random-exit) simulations with the same stops, targets and sizing, then report where the strategy sits in the percentile distribution (25th/median/75th). A profitable backtest alone does not prove edge. — [TradingView Random Entry Benchmark](https://www.tradingview.com/script/ObbtMmcy-Random-Entry-Benchmark/)
- Lo & Remorov caveats: testing many stop settings on one dataset creates data-snooping bias, and immediate-switch assumptions ignore settlement delay, which matters most for tight stops. — [CXO Advisory](https://www.cxoadvisory.com/equity-premium/stop-losses-on-stock-positions-in-depth)
- Han/Zhou/Zhu caveat: results may depend on a few crash months and on threshold and execution choices. — [CXO Advisory](https://www.cxoadvisory.com/technical-trading/stop-losses-to-avoid-stock-momentum-crashes/)
- MAE/MFE-derived rules carry the same backtest-evidence limits. — [LuxAlgo](https://www.luxalgo.com/library/concept/mae-mfe-informed-management.md)

### Inferences
Recommended validation protocol for the desk. This is my synthesis, not a single source.
1. Fix the entry signal. Compare exit variants on the same trade set: baseline fixed stop/target, plus time stop, trailing stop and invalidation rule.
2. Matched random-exit control: for every trade the rule closed early at bar k, compare with closing a random other trade at the same bar k (or the same trade at a random bar). This separates "the rule knows something" from "shorter holding was better in this sample."
3. Count every parameter combination tried. Report Deflated Sharpe or PBO, not the best Sharpe.
4. Walk-forward, or purged/embargoed CV for overlapping trades. Report net of taker fees, slippage modelled as gap-through on stop fills, and funding for perps.
5. Report the tail metrics (worst month, max drawdown, skew) separately from mean return, since that is where the literature says stops really help.

### Gaps
- No published crypto study applying Deflated Sharpe or PBO to exit-rule selection was found.
- Kevin Davey's specific random-exit or exit-robustness procedures were not found in this search.
