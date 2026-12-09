# Trade thesis, invalidation and early exit: how discretionary practitioners frame them

Labels used throughout:
- **[EVIDENCE]**: a measured result, such as a backtest or pattern statistics.
- **[PRACTITIONER]**: a named trader's stated rule or opinion, from their own material.
- **[SECONDARY]**: a third-party summary or paraphrase, not verified against the original.
- **[INFERENCE]**: my own synthesis.

Several primary pages could not be fetched (TraderFeed, thepatternsite, mql5 all returned 403). For those, the finding comes from search-result text and is flagged as such.

---

## 1. Trade-plan templates used by prop firms and coaches: which fields they require

### Takeaway
- No named practitioner publishes a single "thesis / trigger / invalidation / target / time" form.
- SMB's PlayBook, the closest thing to one, is a **post-trade archive** with seven headings and a separate personal "Reasons2Sell" exit list.
- Steenbarger supplies the most useful pre-trade questions:
  - What market behaviour would show the rationale is wrong?
  - What would make you add, scale out, or tighten?
- Brandt supplies the most concrete mechanical fields: the Last Day Rule stop, break-even within about a week, and the weekend rule.

### Cited Findings
- **[PRACTITIONER] SMB PlayBook headings.** Every archived trade in Bellafiore's *The PlayBook* is broken down as:
  - The Big Picture
  - Intraday Fundamentals
  - Technical Analysis
  - Reading the Tape
  - Trade Management
  - Trade Strategy
  - Trade Review

  Traders archive "a trading setup that made the most sense to them" after each session, in a shared template. — [The PlayBook sample pages, Pearson](https://ptgmedia.pearsoncmg.com/images/9780132937641/samplepages/0132937646.pdf)
- **[PRACTITIONER] Reasons2Sell is a separate chapter.** The same book has a chapter introducing "Reasons2Sell", described as "a guideline for how to exit your winning trades". So SMB separates the entry thesis from a pre-written list of exit triggers. — [The PlayBook sample pages](https://ptgmedia.pearsoncmg.com/images/9780132937641/samplepages/0132937646.pdf)
- **[PRACTITIONER/SECONDARY] SMB blog on Reasons2Sell.** The list is meant to be personal, not a fixed list. Example triggers:
  - technical resistance
  - a fading selling pattern
  - breaking news
  - a stock that breaks its uptrend line
  - a stock that repeatedly fails to trade above an intraday price (a reason to sell or trim)

  Traders should set exit rules before entry, and hold a working position until a Reason2Sell appears. — [SMB Training blog posts via search summary](https://www.smbtraining.com/blog/wp-json/wp/v2/posts/30935). Individual post IDs were not verified one by one.
- **[SECONDARY] PlayBook five-factor filter (third-party summaries).** Big Picture, Intraday Fundamentals, Technical Analysis, Reading the Tape, Intuition. — [TraderLion summary](https://traderlion.com/trading-books/the-playbook-summary/); [Trade That Swing](https://tradethatswing.com/key-lessons-for-day-traders-from-the-playbook-by-mike-bellafiore/)
- **[PRACTITIONER, search snippet] Steenbarger, 2021.** "Knowing exactly what will tell me I'm wrong and where I would exit is essential to sound risk management of the position." — [TraderFeed 2021](https://traderfeed.blogspot.com/2021/)
- **[PRACTITIONER, search snippet] Steenbarger, 2008: the plan checklist.** The plan should cover rationale, size, entry, exit criteria, and management rules. It should answer: "What would have to happen to convince you to add to the trade, scale out of it, and/or tighten your stop loss?" — [TraderFeed, "Trading With A Plan: The Importance of Intentionality"](https://traderfeed.blogspot.com/2008/12/trading-with-plan-importance-of.html). The page returned 403; the text is from the search snippet.
- **[PRACTITIONER, search snippet] Steenbarger, 2006: invalidation is market behaviour, not a pain-tolerance dollar stop.** In his example, the trade rests on exhaustion, and "any expansion of volume at the bid at that 1337.75 region takes me out of the trade." — [TraderFeed, "When Do I Get Out of a Trade?"](http://traderfeed.blogspot.com/2006/10/when-do-i-get-out-of-trade.html)
- **[PRACTITIONER, search snippet] Steenbarger, 2022: stop-out is not the same as thesis invalidation.** "A trade that doesn't work doesn't necessarily mean that the idea is invalid." The question is whether something has actually invalidated the idea, such as a catalyst. — [TraderFeed 2022](https://traderfeed.blogspot.com/2022/02/common-mistakes-traders-make-1-losing.html)
- **[PRACTITIONER] Brandt: initial stop by the Last Day Rule (LDR).**
  - The stop is the low of the breakout day, provided at least half of that bar is below the boundary line.
  - Otherwise, the low of the last full day inside the pattern.
  - Modifications since his book *Diary*:
    - On an extreme wide-bodied breakout bar, he will not risk to that bar's low; he uses an intraday reaction low instead.
    - He often uses the open of the breakout day as a tighter stop.
  - He also writes: "My goal is to adjust protective stops to insure a break-even trade within a week after trade entry," using the "Retest Failure Rule".

  — [Brandt member Q&A, 2016 (PDF)](https://peterlbrandt.com/wp-content/uploads/2016/03/3-Day-Trailing-Stop-Rule-3DTSR.pdf)
- **[PRACTITIONER, inferred from question wording] Brandt Factor webinar (Sept 2026).** Members' questions show these working fields:
  - entry at a "0.5 ATR breakout level"
  - a "70–100 BP first profit"
  - "aggressively remove risk by moving your protective stop"
  - trailing methods "3DTSR, jammed stops, daily-pivot stops, the 8-DMA Factor Move exit"
  - a question on whether a setup is negated when it "stalls, takes too long, or the pattern loses its shape" without hitting the stop

  The answers are not on the page. — [peterlbrandt.com Factor Q&A](https://www.peterlbrandt.com/?p=11601)
- **[SECONDARY] Brandt weekend rule.** Close any position not in profit by Friday's close. The rule is attributed to Brandt by a secondary article that quotes a third party, not Brandt. — [Finer Market Points](https://www.finermarketpoints.com/post/weekend-loss-rule-friday-exit-asx)
- **[PRACTITIONER] Grimes: targets and stops always in place.** "You should have targets in place at all times." He works first targets at 1R, "Always. Without exception." — [Grimes, "Trade management lessons from a nasty reversal"](https://www.adamhgrimes.com/trade-management-lessons-from-a-nasty-reversal/)
- **[SECONDARY] Tom Dante.** He says that in prop "they had to fill in a daily sheet every day they traded" and calls it one of the most useful things they did. The sheet's fields were not found. — [Thread Reader, @Trader_Dante](https://threadreaderapp.com/user/Trader_Dante)
- **[SECONDARY] Crypto education template.** The thesis is written as a testable statement: "If [condition], then I expect [target]; I am wrong if [invalidation]." — [The Right Trader, "Invalidation Level"](https://therighttrader.com/learn/trading-basics/invalidation-level)

### Inferences
- **[INFERENCE] Field schema.** Combining the sources, a per-trade record a program can check needs these fields:
  1. `setup_type` (an enum: breakout / pullback / failure-test-or-deviation / range / squeeze), from the SMB "Trade Strategy" heading and Grimes' pattern taxonomy.
  2. `thesis` (free text, plus a structured "because" field).
  3. `trigger` (the entry condition).
  4. `hard_invalidation`: a price plus a rule (close vs. touch, and on which timeframe). Brandt's LDR, or Grimes' "beyond the failure extreme".
  5. `soft_invalidations`: behavioural conditions, in Steenbarger's sense. For example, "volume expansion against us at level X" or "fails to hold above level Y N times" (an SMB Reason2Sell).
  6. `working_definition`: the "what working looks like" test, for example +0.5R or +1R within N bars.
  7. `time_budget`: maximum bars before reaching the working threshold. Brandt aims for break-even within about a week; Raschke and Grimes expect immediate reward.
  8. `targets` (a 1R first target, as Grimes does).
  9. `management_actions`: rules for add / scale / tighten, from the Steenbarger 2008 question.
  10. `review`: a post-trade field, from the SMB Trade Review heading.
- **[INFERENCE] Two levels of exit.** Steenbarger's 2022 distinction ("trade stopped" vs. "idea invalid") argues for separating the **position stop** from the **thesis invalidation**:
  - A stop-out may still allow re-entry.
  - A thesis invalidation forbids re-entry on the same idea.

### Gaps
- I found no published SMB PlayBook form showing explicit "invalidation" or "time-to-work" fields. The book sample shows only the seven section headings; the scanned template image could not be read.
- I could not read Brandt's own definition of the "Retest Failure Rule" (in *Diary*, pp. 48–51, scanned).
- I did not find Tom Dante's daily sheet fields.
- Linda Raschke's own trade-plan form was not found. Only *Street Smarts* rules surfaced (see section 3).
- The Grimes book's trade-plan chapter was not read directly; only blog posts and an interview.

---

## 2. Invalidation by setup type: concrete candle rules

### Takeaway
- **Breakout:** practitioners invalidate on any of:
  - a close back inside the pattern
  - a break of the breakout bar's low (Brandt LDR)
  - a "breakout with no follow-through" (BO-NFT): a wide-range bar, then inside or narrow bars, then a break of their low
- **Failure test, deviation or swing failure:** invalidate when price trades back beyond the failure extreme.
- **Pullback:** invalidate on price working back into the entry bar (Grimes), a close below the swing low, or a close back below the moving average.
- **Statistics for breakouts:** Bulkowski's data show throwbacks are common, and *more* common after high-volume breakouts. So a retest alone is not invalidation.

### Cited Findings
**Breakout**
- **[PRACTITIONER] Brandt LDR.** The stop is the breakout-day low if at least half of that bar is below the boundary; otherwise, the last full day inside the pattern. — [Brandt 2016 Q&A PDF](https://peterlbrandt.com/wp-content/uploads/2016/03/3-Day-Trailing-Stop-Rule-3DTSR.pdf)
- **[PRACTITIONER] Brandt's open question on close vs. full bar.** One question asks whether "the close inside the pattern define[s] LFD, or must the whole bar, including the wick, be inside?" This shows that even Brandt's members find close-vs-wick ambiguous. — [peterlbrandt.com Factor Q&A](https://www.peterlbrandt.com/?p=11601)
- **[PRACTITIONER] T3 Live "Exit Rule" (BO-NFT).**
  - The sequence: "The stock puts in a wide range bar followed by one or more inside, narrow range bars. The stock then breaks under the low of the inside bar(s)".
  - The author applies it the same way on daily and intraday charts.
  - The claim that this is how "90% of all trends end" is unsupported opinion; no data is given.

  — [T3 Live, "The Exit Rule" (PDF)](https://www.t3live.com/wp-content/uploads/2019/04/3.-The-Exit-Rule.pdf)
- **[EVIDENCE, Bulkowski's own site, via search snippets; pages returned 403 to fetch]**
  - Upward breakouts on above-average volume were followed by a throwback 74% of the time. — [thepatternsite Volume](https://thepatternsite.com/Volume.html)
  - Price was about 3× as likely to throw back or pull back after an above-average-volume breakout. — [thepatternsite Volume Study](https://thepatternsite.com/VolumeStudy.html)
  - The snippet's failure-rate figures (a 5% failure rate for low-volume breakouts; failures "nearly tripled") are ambiguous about direction, so they should not be relied on without reading the page.
- **[EVIDENCE/SECONDARY] Bulkowski's failure definitions.**
  - A "5% failure" is a breakout that moves less than 5% before reversing.
  - A "busted" pattern moves no more than 10% and then reverses through the other side.
  - A throwback or pullback usually hurts performance.

  — [Tradeify summary of Bulkowski](https://tradeify.co/education/wedges-rising-and-falling)

**Failure test, deviation, swing failure (mean reversion at a level)**
- **[PRACTITIONER] Grimes failure test.**
  - Preferred entry: the bar that "trades above resistance and immediately fails back below on the same bar", going short at that bar's close. Alternatively, the next bar if it reverses after a close beyond the level.
  - Stop: "the stop must go at or just beyond the new high set on the movement."
  - Risk: losses come from "gap and go" moves. He recommends smaller size for these trades.

  — [Grimes, "Trading Pattern: the Failure Test"](https://www.adamhgrimes.com/trading-pattern-the-failure-test/)
- **[SECONDARY] Grimes book, via search snippet.** "If the failure test trade is successful, price should move sharply away from the level." — [Grimes blog search result](https://www.adamhgrimes.com/failure-test-2/)
- **[PRACTITIONER, from unofficial book copies] Raschke/Connors Turtle Soup.**
  - Setup: a new 20-day high or low that fails to follow through.
  - Entry: the opposite direction, with a tight stop.
  - Target: a snap back into the prior range.

  — [Complete Trader's Edge on Raschke](https://completetradersedge.com/linda-raschke-turtle-soup-pattern-trader/)
- **[SECONDARY, crypto vocabulary]**
  - A *deviation* leaves a range, fails to find acceptance, and is confirmed only when price closes back inside the range on the timeframe that defined it.
  - Invalidation is the deviation's extreme: price trading back beyond it means the rejection read was wrong.
  - A swing failure pattern (SFP) is the same logic applied to a single swing point.

  — [LuxAlgo, Deviation Above/Below Range](https://www.luxalgo.com/library/concept/deviation-above-below-range/)
- **[SECONDARY]** Confirm a reclaim with a 4h or daily close back inside. If the reclaim fails on the retest, step aside. — [Cointelegraph, bull/bear traps](https://cointelegraph.com/news/how-to-spot-bull-and-bear-market-traps-in-crypto-before-they-catch-you)
- **[SECONDARY]** SFPs "are not always reliable". — [CoinGecko SFP guide](https://www.coingecko.com/learn/swing-failure-pattern-trading)

**Trend pullback**
- **[PRACTITIONER, interview transcript]** "If this trade works, it's going to work pretty quickly. If we start to work back up into that bar, we really should not be there." The pullback itself can take "multiple bars and can take 20 bars". — [Trading with Rayner, Grimes interview](https://www.tradingwithrayner.com/art-and-science-of-technical-analysis-with-adam-grimes/)
- **[PRACTITIONER]** A midday reversal was "a clear indication that the trade was wrong." A pullback that "ran out of steam less than 50% of the day's range down" was read as a higher-timeframe bear flag, not a long. — [Grimes, "Context in Pullbacks: What Should Happen?"](https://www.adamhgrimes.com/context-in-pullbacks-what-should-happen/)
- **[SECONDARY, crypto education]**
  - Invalidation is "a daily close below support, or a break of the last swing low".
  - The pullback thesis is void on "a daily close back below the 50-period moving average", independent of where the stop sits.
  - Take bias from a higher timeframe than entry (daily bias, 4h entries).

  — [Coin360 swing guide](https://coin360.com/learn/how-to-swing-trade-crypto); [The Right Trader](https://therighttrader.com/learn/trading-basics/invalidation-level)
- **[PRACTITIONER] SMB.** Exit an intraday long when the stock breaks its uptrend line. — [SMB Training blog via search summary](https://www.smbtraining.com/blog/wp-json/wp/v2/posts/30935)

**Squeeze and positioning trades (perps)**
- **[SECONDARY]** The squeeze setup is negative funding plus rising open interest (OI). Shorts paying longs signals crowding. — [Cointelegraph, OI near $25B](https://cointelegraph.com/news/bitcoin-price-analysis-sees-new-short-squeeze-as-open-interest-nears-25b); [Bybit wiki](https://www.bybit.com/en/wiki/article/short-squeeze-in-crypto-complete-trading-guide/)
- **[SECONDARY]** A squeeze exhausts itself "when short interest is depleted or buyers step back". A small OI dip "does not yet indicate a meaningful deleveraging phase". — [Bybit wiki](https://www.bybit.com/en/wiki/article/what-is-a-short-squeeze-crypto-mechanics/); [Cointelegraph](https://cointelegraph.com/news/bitcoin-price-analysis-sees-new-short-squeeze-as-open-interest-nears-25b)

### Inferences
**[INFERENCE] Candidate checkable rules on 1h/4h bars, per setup type.** These are not validated. Parameters are guesses for backtesting.

**Breakout (long):**
- **Hard invalidation:** a 4h close back inside the range, below the breakout level. Option: require 2 consecutive 1h closes inside.
- **LDR-style stop:** the low of the breakout bar if at least 50% of its body is above the level; otherwise, the low of the last bar fully inside the range.
- **BO-NFT soft invalidation:** a wide-range breakout bar (range > 1.5× ATR(14)), then 1–3 inside or narrow bars, then a close below the low of those bars → reduce or exit.
- **No-follow-through rule:** after N bars (for example, 3–6 bars on 4h), MFE is under 0.5R and price is within 0.25 ATR of the breakout level → time invalidation.
- **Do not treat a retest of the level as failure.** Bulkowski's throwback data show retests are normal, even more so after high-volume breakouts. Invalidate only on a *close* back inside and a failure to reclaim.

**Failure test, deviation or SFP (short at range high):**
- Hard invalidation: a trade (wick) beyond the deviation extreme. Grimes and LuxAlgo both use the extreme, not a close.
- Expected behaviour: a sharp move away. If there is no close back toward mid-range within K bars, treat it as time failure.

**Pullback long:**
- Hard invalidation: a close below the pullback swing low, or a 4h close below the trend MA used for the setup.
- Soft invalidation (Grimes): price works back down into the entry or trigger bar's range after entry → exit or reduce.
- Context check: if the pullback has retraced more than the prior impulse, the setup is no longer a pullback.

**Range trade:** invalidation is a close outside the range on the defining timeframe, *not* a wick. A wick is a deviation and may even support the trade.

**Squeeze (long into crowded shorts):** invalidation candidates are:
- funding normalises to ≥0 *and* OI falls (shorts covered) without the price target being reached
- price makes a new low with OI rising (shorts winning)

No source gives thresholds.

### Gaps
- I found no source that quantifies "no follow-through within N bars" for breakouts on intraday or crypto timeframes.
- Bulkowski's failure-rate direction by volume needs direct page reading; the fetch was blocked.
- No measured rules were found for squeeze or funding invalidation. They must come from own backtests.
- Mean-reversion invalidation beyond "trades beyond the extreme" (for example, a time-in-extreme rule) was not found from a named practitioner.

---

## 3. Time invalidation: expected time-to-work per setup

### Takeaway
- Short-term practitioners say a good trade "should reward you immediately":
  - Raschke: exit a trade that goes dull and quiet without waiting for the stop.
  - Grimes: pullbacks that work, work quickly.
  - Brandt: break-even stop within a week; out of non-profitable positions by Friday.
- Concrete bar counts in circulation come from **secondary** sources (Grimes summary: 5–8 bars on 1h, 2–4 on daily). They are illustrative, not tested.

### Cited Findings
- **[PRACTITIONER, from unofficial book copies] Raschke, *Street Smarts*.**
  - "All of the strategies in this book should reward you immediately. If they don't, it is likely your trade will turn into a losing one."
  - "If the market goes dull and quiet after you enter a trade and makes no progress in the direction of your entry, do not wait until your stop is hit. Just get out!"

  — [Street Smarts study copy, studylib](https://studylib.net/doc/26089396/linda-raschke---street-smarts.-high-probability-short-ter...); [SoBrief summary](https://sobrief.com/books/street-smarts)
- **[SECONDARY]** Trades are expected to resolve in "two to three hours to a few days", with one re-entry allowed. This is the summary's paraphrase. — [SoBrief](https://sobrief.com/books/street-smarts)
- **[PRACTITIONER] Grimes.** "If this trade works, it's going to work pretty quickly." — [Rayner interview](https://www.tradingwithrayner.com/art-and-science-of-technical-analysis-with-adam-grimes/)
- **[SECONDARY]** A pullback that doesn't quickly show right or wrong, and pauses into a range, "is often a lousy trade". — [Topstep on Grimes](https://www.topstep.com/blog/going-deep-on-adam-grimes-approach)
- **[SECONDARY, unverified numbers]** "Time stop: if no favorable progress after N bars (e.g., 5–8 on 1h, 2–4 on daily), exit at market." This is attributed to Grimes' approach, not his own text. — [forex.in.rs on Grimes](https://www.forex.in.rs/grimes-edge-swing/)
- **[PRACTITIONER] Brandt.** "My goal is to adjust protective stops to insure a break-even trade within a week after trade entry." — [Brandt 2016 PDF](https://peterlbrandt.com/wp-content/uploads/2016/03/3-Day-Trailing-Stop-Rule-3DTSR.pdf)
- **[SECONDARY] Brandt weekend rule:** not in profit by Friday's close → close. — [Finer Market Points](https://www.finermarketpoints.com/post/weekend-loss-rule-friday-exit-asx)
- **[PRACTITIONER, question only] Brandt members.** They ask whether a setup is negated if it "stalls, takes too long, or the pattern loses its shape". This is evidence that time-negation is discussed in his community; his answer is unknown. — [peterlbrandt.com Factor Q&A](https://www.peterlbrandt.com/?p=11601)
- **[SECONDARY] "Working" threshold.** A trade that reaches +0.5R counts as working, which disarms the time stop. The source advises logging every time-stop exit and reviewing the rule over many trades, because time stops sometimes exit just before the move. — [BabyPips, time stops](https://www.babypips.com/trading/explainer-time-stops-exit-trades-not-working)
- **[SECONDARY]** A time stop answers a different question from a price stop ("wrong in time or premise"). Most complete plans use both. — [LuxAlgo, Non-price exits](https://www.luxalgo.com/library/concept/non-price-exits.md); [IBKR Campus, "Exiting your trades"](https://www.interactivebrokers.com/campus/ibkr-quant-news/exiting-your-trades-what-works-best/)
- **[EVIDENCE framework] Sweeney's MAE premise.** Eventual winners and losers separate early: winners rarely go far below entry, while losers frequently go past any reasonable threshold.
  - An "edge ratio" variant measures average MFE ÷ average MAE over the first 10 bars.
  - A time stop can be tested as, for example, "the MFE on losers dies after 40 bars".
  - Caveat: MFE/MAE summaries don't show which came first, so bar-ordered paths are needed.

  — Sweeney, *Maximum Adverse Excursion* (Wiley, 1996), via [Kieran Duff](https://kieranduff.substack.com/p/the-hidden-hero), [LuxAlgo MAE/MFE](https://www.luxalgo.com/library/concept/mae-mfe-distributions/), [Forex Mechanics](https://forexmechanics.com/traders-workshop/journal-metrics/). Which of these pages states which sub-claim was not verified individually.
- **[PRACTITIONER] CryptoCred.** "HTF levels require patience". Manage on the timeframe of entry. "Stop monitoring immediately on LTFs". A single hourly candle should not undo a multi-week thesis. — [Thread Reader, CryptoCred](https://threadreaderapp.com/thread/1147894052693729282.html)

### Inferences
- **[INFERENCE] The time budget should scale with setup and timeframe:**
  - Failure test or deviation: shortest. "Should move sharply away", so a few bars of the entry timeframe.
  - Pullback: short (quick follow-through expected).
  - Breakout from a large pattern: longer. Brandt allows about a week to reach break-even.
  - Range and squeeze trades: the window depends on catalyst and funding cycles.
- **[INFERENCE]** The right way to set N per setup for this desk is to fit it from its own trade log:
  1. For each setup, plot the share of eventual winners that have reached +0.5R by bar k.
  2. Set the time stop where losers' conditional MFE flattens (Sweeney's method).
- **[INFERENCE]** CryptoCred's warning applies to a 4h or daily thesis: 1h noise should not trigger thesis exits. Time and structure checks should run on the timeframe that defined the setup.

### Gaps
- I found no peer-reviewed or large-sample evidence that time stops improve expectancy for discretionary setups, and none crypto-specific.
- I could not obtain Grimes' own bar-count rules from his text. The search snippet says he used specific bar counts earlier in his career and later extended his patience by "a few days", but the page was not verified.
- Raschke quotes come from unofficial copies; exact wording and setup-specific time windows are unverified.

---

## 4. Market-structure, volume and momentum-divergence invalidation: reliable or noise?

### Takeaway
- **Structure-based invalidation** (close below the last swing low or pattern boundary) is the consensus among practitioners. But I found **no empirical study** of BOS/CHoCH (break of structure / change of character) reliability, and results depend on how swings are defined.
- **"Breakout on declining volume = invalid"** is not supported by Bulkowski's data as found. High-volume breakouts throw back *more* often.
- **Volume as a behavioural signal** (Steenbarger's volume expansion against you at your level) is a practitioner rule without stats.
- **Divergence as invalidation:** no usable source found.

### Cited Findings
- **[SECONDARY] CHoCH definition.** "The first candle close that breaks structure against the current move". The source is educational and makes no performance claim. — [TradingView eBacktesting CHoCH](https://www.tradingview.com/script/ng8lXWJE-eBacktesting-Learning-Change-of-Character/)
- **[SECONDARY]** No backtest statistics for BOS/CHoCH were found. Vendor guides only contrast BOS (continuation) with CHoCH (reversal) and say CHoCH is rarer. — [Backtrex guide](https://backtrex.com/pt/blog/choch-ict-change-of-character-trading-strategy)
- **[EVIDENCE, methodology]** Searching many parameter combinations is "virtually certain to produce an overfitted backtest" unless controlled for. This is directly relevant to tuning swing-detection lookbacks. — [Bailey et al., escholarship PDF](https://escholarship.org/content/qt4w1110bb/qt4w1110bb.pdf)
- **[EVIDENCE, Bulkowski via snippet] Volume.** Above-average-volume breakouts throw back or pull back about 3× as often (74% throwback rate in one study). So a retest after a strong-volume breakout is normal behaviour, not failure. — [thepatternsite Volume Study](https://thepatternsite.com/VolumeStudy.html); [thepatternsite Volume](https://thepatternsite.com/Volume.html)
- **[PRACTITIONER] Steenbarger.** Volume is used as a thesis-specific invalidation (expansion at the bid at the level the trade depends on), not as a generic filter. — [TraderFeed 2006](http://traderfeed.blogspot.com/2006/10/when-do-i-get-out-of-trade.html)
- **[PRACTITIONER] CryptoCred.** Long-standing trends need "evidence of reversal on HTFs" before acting. Stops should be "technical and adjusted on technicals". — [Thread Reader, CryptoCred](https://threadreaderapp.com/thread/1147894052693729282.html)
- **[PRACTITIONER] SMB.** Repeated failure to trade above a level is a Reason2Sell or trim. This is a structure-based soft invalidation. — [SMB Training blog via search summary](https://www.smbtraining.com/blog/wp-json/wp/v2/posts/30935)
- **[PRACTITIONER, opinion]** The BO-NFT pattern (a wide-range bar, then inside bars, then a break) is called "how most breakouts fail", with no data. — [T3 Live PDF](https://www.t3live.com/wp-content/uploads/2019/04/3.-The-Exit-Rule.pdf)

### Inferences
- **[INFERENCE] Ranking for software flags, most to least reliable:**
  1. **Hard structural close rules tied to the setup's own levels.** These are objective and match practitioner consensus. Use them as "premise broken, exit".
  2. **Setup-specific behavioural rules** (BO-NFT; repeated failure at a level; working back into the entry bar). Use them as "reduce or tighten" warnings.
  3. **Generic volume-decline or RSI-divergence flags.** These are noise until backtested on the desk's data. At most, show them as informational.
- **[INFERENCE]** Any BOS/CHoCH check must fix one swing definition (for example, a fractal pivot with k bars each side on the setup timeframe) *before* testing, to avoid the overfitting trap above.

### Gaps
- I found no sourced evidence, for or against, on momentum divergence as an exit or invalidation rule.
- I found no empirical study of BOS/CHoCH, either in crypto or generally.
- I found no crypto-specific study of breakout-volume behaviour; perp volume also includes wash and liquidation volume.

---

## 5. Exit actions beyond all-or-nothing: scale out, breakeven, tighten to the last swing

### Takeaway
Practitioners split on when to protect a trade:
- **Early protection:**
  - Brandt: break-even within about a week.
  - Grimes: a 1R first target, always; tightened to entry at +0.8R in one example.
- **Later protection:** CryptoCred: "Don't move to break even for the sake of it".

The limited backtests (small samples, vendor or blog quality) lean towards **early break-even not improving expectancy**. Partial exits and trailing are management choices tied to setup and timeframe, not universal improvements.

### Cited Findings
- **[PRACTITIONER] Grimes.**
  - "As a matter of course, I work first targets at 1R. Always. Without exception." He also says you "might even be better off exiting the whole trade at 1R!"
  - In one trade at about +0.8R he "tightened the stop to the entry price". It was stopped at entry, netting 0.5R on an equal-size two-exit plan.

  — [Grimes, nasty reversal](https://www.adamhgrimes.com/trade-management-lessons-from-a-nasty-reversal/)
- **[PRACTITIONER] Brandt.** Break-even within a week via the Retest Failure Rule. On wide-bodied breakout bars, use a tighter intraday reaction-low stop. — [Brandt 2016 PDF](https://peterlbrandt.com/wp-content/uploads/2016/03/3-Day-Trailing-Stop-Rule-3DTSR.pdf)
- **[PRACTITIONER, from question wording]** Brandt's methods include a "70–100 BP first profit", moving the stop "aggressively" as the trade moves, and trailing via 3DTSR, jammed stops, daily-pivot stops, or the 8-DMA exit. — [peterlbrandt.com Factor Q&A](https://www.peterlbrandt.com/?p=11601)
- **[SECONDARY] Brandt's 3-Day Trailing Stop Rule (3DTSR), long side.**
  - Day 1: a new high (the "high day").
  - Day 2: closes below Day 1's low (the "setup day").
  - Day 3: trades below Day 2's low → exit (the "trigger").
  - The days need not be consecutive.
  - One script version activates it only once the trade is about 70% of the way to target.

  — [TradingView 3DTSR education post](https://www.tradingview.com/chart/KC1!/qS4qmfJ0-Education-Three-Day-Trailing-Stop-Rule-3DTSR); [TradingView 3DTSR script](https://www.tradingview.com/script/MBYW84lZ-3-Day-Trailing-Stop-Rule); [TradingView script cdWMkpxz](https://in.tradingview.com/script/cdWMkpxz)
- **[PRACTITIONER, search snippet] Steenbarger.** The plan must pre-state what would prompt adding, scaling out, or tightening the stop. — [TraderFeed 2008](https://traderfeed.blogspot.com/2008/12/trading-with-plan-importance-of.html)
- **[PRACTITIONER] SMB.** Trim, rather than fully exit, when the stock repeatedly fails at an intraday level. A full exit is for a broken trend line. — [SMB Training blog via search summary](https://www.smbtraining.com/blog/wp-json/wp/v2/posts/30935)
- **[PRACTITIONER] CryptoCred.**
  - "Don't move to break even for the sake of it." A break-even stop is a psychological cushion, not a free trade.
  - "Stop moving to break even ASAP" on higher-timeframe trades, which get retests.
  - "Bad management is what turns 10R into a break even stop out."
  - "Manage a trade on the same TF that you entered it."
  - On a daily trade, intraday levels are for management, rarely for closing.

  — [Thread Reader, CryptoCred](https://threadreaderapp.com/thread/1147894052693729282.html); [CryptoCred on X, "room to breathe"](https://x.com/CryptoCred/status/1800082290770395475)
- **[PRACTITIONER, search summary of a 2025 X post] CryptoCred.** "Predefined invalidation": set a wider invalidation up front and size down for it, rather than sizing on a tight stop and widening it after entry. Higher "proximity to invalidation" means faster resolution. — [CryptoCred on X](https://x.com/CryptoCred/status/1879201483905749238). Exact post content not verified.
- **[EVIDENCE, blog backtest; page 403, from search snippet]** Across 3 symbols × 8 trigger levels, moving the stop to break-even "did not improve the expectancy of this entry" on any symbol at any trigger. The title reports gold: saved losers +264.6R vs. cut winners −260.9R. Break-even pays only if more than about 2/3 of trades that return to entry would otherwise have hit the stop. — [MQL5 blog, Dec 2026](https://www.mql5.com/en/blogs/post/783337)
- **[EVIDENCE, small sample, vendor]** On 490 E-mini trades, break-even results were mixed by arming level, and none was statistically reliable. In the scale-out version, half of every trade reaching 1R was capped at 1R. — [Tradeify, break-even stops](https://tradeify.co/education/break-even-stops)
- **[SECONDARY, worked example, not measured]** Break-even stops can cut expectancy from +0.60R to +0.45R by scratching eventual winners. — [Prop Firm Scan](https://propfirmscan.com/blog/stop-moving-your-stop-loss-to-breakeven-too-early)

### Inferences
- **[INFERENCE] Map flag severity to an action:**
  - **Hard invalidation** (structure close or failure extreme breached) → **close all**, and lock the thesis against re-entry.
  - **Soft or behavioural invalidation** (BO-NFT, failure at a level, back into the entry bar, time budget exceeded below the working threshold) → **reduce** (for example by 50%) or **tighten** the stop to the last swing on the entry timeframe.
  - **Working with a profit** (≥1R, or about 70% to target) → **scale out** the first portion (Grimes at 1R) and/or arm a trailing rule (3DTSR-style on the setup timeframe).
- **[INFERENCE] Break-even should be a per-setup parameter tested on the desk's own logs, not a default:**
  - The evidence above leans against early break-even.
  - Brandt's "break-even within a week" goes with a breakout style where failed breakouts retest quickly.
  - CryptoCred's objection is strongest for higher-timeframe trades in volatile coins.

### Gaps
- I found no rigorous comparison of scale-out vs. all-in/all-out, or of trailing methods (3DTSR vs. swing-low trailing vs. ATR trailing), on crypto perps.
- Brandt's own text for 3DTSR was not readable; definitions are third-party.

---

## 6. Practitioner content on crypto trade invalidation (X and blogs, 2024–2026)

### Takeaway
Common crypto patterns:
- Invalidation is defined first, and position size is derived from it.
- Invalidation is a **candle close** (often 4h or daily) through a swing or level, not a wick.
- Range "deviations" and SFPs are reclaimed or invalidated at the wick extreme.
- Manage on the entry timeframe; avoid break-even reflexes.

Most 2024–2026 crypto content found is education or exchange marketing. Few verifiable trader threads surfaced.

### Cited Findings
- **[PRACTITIONER] CryptoCred, the most cited crypto trader on this topic.**
  - Stops have two jobs: "fixing your risk" and "reflecting new invalidation levels".
  - "If you're worried that your stop is too tight, it almost certainly is."
  - Never widen a losing stop or add to losers.
  - A brief adverse move is "very seldom a reason to pull your order".
  - Overextension setups make stops "logical and, more importantly, replicable".

  — [Thread Reader, CryptoCred](https://threadreaderapp.com/thread/1147894052693729282.html)
- **[PRACTITIONER, search summary] CryptoCred, 2024.** In conditions where alts move 10–20%+ a day, a common mistake is leverage that introduces liquidation risk. "Let the volatility do the heavy lifting, not the leverage". — [CryptoCred on X](https://x.com/CryptoCred/status/1767875376468922724)
- **[SECONDARY]** Invalidation is a close-based structural event: "a daily close below support, or a break of the last swing low". Bias comes from daily, entries and stops from 4h. — [Coin360](https://coin360.com/learn/how-to-swing-trade-crypto); [The Right Trader](https://therighttrader.com/learn/trading-basics/invalidation-level)
- **[SECONDARY]** Size the position from the invalidation distance. — [Blofin pre-trade checklist](https://blofin.com/en/academy/education/pre-trade-checklist); [The Right Trader](https://therighttrader.com/learn/trading-basics/invalidation-level)
- **[SECONDARY]** Deviation/SFP reclaim logic: a close back inside the range on the range's timeframe confirms; the extreme invalidates; a failed retest of the reclaim means step aside. — [LuxAlgo](https://www.luxalgo.com/library/concept/deviation-above-below-range/); [Cointelegraph](https://cointelegraph.com/news/how-to-spot-bull-and-bear-market-traps-in-crypto-before-they-catch-you)
- **[SECONDARY]** Squeeze theses rest on negative funding plus rising OI. No source gives an explicit "exit when funding flips" rule. — [Cointelegraph](https://cointelegraph.com/news/bitcoin-price-analysis-sees-new-short-squeeze-as-open-interest-nears-25b); [Bybit wiki](https://www.bybit.com/en/wiki/article/short-squeeze-in-crypto-complete-trading-guide/)

### Inferences
- **[INFERENCE] Small-cap alt perps need close-based rules on the setup timeframe.** Wick-based invalidation on 1h will fire on liquidation wicks. The exception is deviation or failure-test trades, where the wick extreme *is* the invalidation by construction.
- **[INFERENCE] Mechanical consensus for this desk, ready to encode:**
  1. invalidation level chosen before entry, and size derived from it
  2. hard exit on a close beyond the level on the setup timeframe
  3. no stop widening
  4. no break-even move without a structural reason (a new swing formed)
  5. thesis-level flags evaluated on the setup timeframe only

### Gaps
- Few verifiable 2024–2026 X threads were retrievable. X pages mostly can't be fetched, and much "crypto invalidation" content is exchange or vendor education.
- Other well-known crypto traders' threads (for example Pentoshi or Ansem) were not searched or verified.
- I found no measured evidence on crypto-perp-specific invalidation behaviour, such as how often 4h closes back inside a range follow a breakout on small caps.
