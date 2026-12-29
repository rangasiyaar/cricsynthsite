# MY_OWN_VOICE for CricSynthesis

Set up 29 December 2026. Voice chosen by the founder: the calm expert. The samples are drafts in that voice, not the
founder's own writing; replace them when a real sample is available.

## Voice samples
> CricSynthesis produces ball-by-ball forecasts for international, league and domestic cricket. We cover men's and
> women's matches, and publish most forecasts three days before play.

> Each forecast sets out how likely either side is to win, the score they can expect to make, and how the innings may
> develop. It also covers individual players: the runs a batter is likely to score, the wickets a bowler may take, and
> the contests between them that carry the most weight.

> After the match we compare the forecast with the scorecard and publish both.

## Reader
- Cricket followers, many of whom play fantasy cricket: they want a clear, trustworthy read on a match before it starts.
- Developers, publishers and broadcasters: they want cricket forecasts and analysis without building a model.

## Product truth
CricSynthesis forecasts cricket matches before they start and compares each forecast with the scorecard afterwards.
Mechanism: each match is simulated many times, ball by ball, from the players' records and how the ground tends to play.

## Verified proof
- Favourites won 139 of 238 matches reviewed, 17 November to 11 December 2026 (source: results/index.json; use the live
  figure on the site, and always give the period when quoting this one).
- The Overview is free for every match we cover, with no account (source: app/lib/pro.ts).
- Pro is ₹349 a month or ₹3,769 a year, with one free day per new account (source: app/lib/pro.ts).
- API: 53 hosted endpoints; 200 calls a day free, 20,000 on API Plus at ₹4,999 a month (source: app/lib/plans.ts,
  app/data-static/api-reference.json).
- MCP server: 41 read-only tools (source: app/app/mcp/page.tsx).
- Founded by Saurav Kumar, based in Bengaluru, independent of boards, leagues, teams and broadcasters (source: About page).

## Posture and register
A calm expert: measured, precise and courteous. Complete sentences, moderate length, no jokes and no slogans. "We" for
CricSynthesis. British spelling as used in Indian English. Explain cricket numbers in plain words; assume the reader
knows cricket, not statistics. Buttons, errors and prices stay short and direct. API pages may be more technical.
Terms: win chance, projected score, likely range, batter v bowler, venue, match page.

## Never say
- Betting words: odds, bet, punt, tip, sure thing, guaranteed. Exception: saying that we don't publish odds or advice.
- Accuracy promises, or "X% came true" without saying what was counted.
- How many times a match is simulated, model names, weights or any other method detail.
- That AI picks the MatchSynth Lab suggestions; they come from fixed rules.
- "Company", until CricSynthesis is registered; the Terms say an individual operates it.
- Clients, users, quotes or third-party use that we can't show.
- Advice to enter several fantasy contests, or "small league" and "mega league" (pending a lawyer's view).
- Competitor names, and data source names outside /credits/.
- AI-Powered, unlock, full picture, insights as a vague noun, mottos, contrast lines ("not X but Y"), teasing questions.

## Always keep
- "Every match we cover", never "every match".
- Forecasts are chances, not certainties.
- Accounts are for people aged 18 and over.
- MatchSynth Lab needs Pro whenever it is described as a benefit.
- Price, free day and "cancel any time" together wherever we ask for payment.
