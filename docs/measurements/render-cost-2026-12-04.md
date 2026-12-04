# Render cost, render_v=4, 2026-12-04T08:30:22.368Z

Real snapshots of 10 USDT-M perps: last 1000 + 400 closed bars per timeframe from Binance's public API, the analysis worker run bar by bar over the last 400. Tokens: o200k tokenizer (a stand-in for Gemini's).

| view | n | min | median | mean | max | input $ per call (3.1 Flash-Lite, $0.25/M) |
|---|---|---|---|---|---|---|
| plan | 10 | 697 | 752 | 752 | 795 | $0.000188 |
| triage | 10 | 506 | 554 | 571 | 621 | $0.000143 |
| brief (10 coins) | 1 | | | 480 | | $0.000120 |

Plan view, mean tokens: analysis-engine lines (mtf table, levels, structure) 539; L/E ids 112. Triage: analysis lines 298, ids 53.

| symbol | view | chars | tokens | analysis lines | ids | levels | events |
|---|---|---|---|---|---|---|---|
| 1000PEPEUSDT | plan | 1541 | 763 | 548 | 124 | 8 | 7 |
| 1000PEPEUSDT | triage | 1281 | 614 | 321 | 72 | 2 | 3 |
| BTCUSDT | plan | 1520 | 743 | 530 | 105 | 8 | 7 |
| BTCUSDT | triage | 1069 | 506 | 293 | 28 | 1 | 3 |
| DOGEUSDT | plan | 1553 | 758 | 544 | 114 | 8 | 7 |
| DOGEUSDT | triage | 1280 | 601 | 315 | 60 | 2 | 3 |
| ENAUSDT | plan | 1598 | 779 | 567 | 120 | 8 | 8 |
| ENAUSDT | triage | 1133 | 530 | 241 | 42 | 2 | 0 |
| ETHUSDT | plan | 1566 | 772 | 559 | 120 | 8 | 8 |
| ETHUSDT | triage | 1174 | 554 | 264 | 50 | 2 | 1 |
| LINKUSDT | plan | 1422 | 697 | 485 | 96 | 8 | 5 |
| LINKUSDT | triage | 1274 | 605 | 315 | 65 | 2 | 3 |
| SOLUSDT | plan | 1500 | 735 | 523 | 104 | 8 | 7 |
| SOLUSDT | triage | 1317 | 621 | 335 | 66 | 2 | 4 |
| SUIUSDT | plan | 1635 | 795 | 583 | 119 | 8 | 9 |
| SUIUSDT | triage | 1268 | 605 | 316 | 67 | 2 | 3 |
| WIFUSDT | plan | 1510 | 725 | 515 | 100 | 8 | 6 |
| WIFUSDT | triage | 1184 | 543 | 261 | 40 | 3 | 0 |
| XRPUSDT | plan | 1513 | 752 | 540 | 118 | 8 | 7 |
| XRPUSDT | triage | 1116 | 531 | 319 | 38 | 1 | 4 |
| all 10 | brief | 936 | 480 | 0 | 0 | 0 | 0 |
