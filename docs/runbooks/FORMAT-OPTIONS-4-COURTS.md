# Pool play + playoff options, 4 to 16 teams on 4 courts

Minutes = pool rounds x slot + 5 min to seed + playoff rounds x slot. A round is up to 4 games at once,
no team twice in a round (searched by script; every row meets its lower bound).

Slot per round, turnover included, measured from past events (production `matches` timings):

| Game | Slot used | Evidence |
|---|---|---|
| to 7, win by 1 | 10 min | Linwood middle school: 21 games, 3 courts, 61 min (8.7/round) |
| to 9, win by 1 | 14 min | Black Mountain Burger: 20 games, 4 courts, 69 min (13.8/round) |
| to 11, win by 2 | 22 min | Leaf Peeper: 20 games on 4 courts took 106-142 min (21-28/round); one 7-team pool ran about 18/round |

The app's default of 15 min per game to 11 is too short for planning.

Cells: medal games only / semifinals + medal games (top 4).

| Teams | Pools | Pool games each | To 7 | To 9 | To 11 |
|---|---|---|---|---|---|
| 4 | 1, play once | 3 | 45 / 55 | 61 / 75 | 93 / 115 |
| 4 | 1, play twice | 6 | 75 / 85 | 103 / 117 | 159 / 181 |
| 5 | 1 | 4 | 65 / 75 | 89 / 103 | 137 / 159 |
| 6 | 1 | 5 | 65 / 75 | 89 / 103 | 137 / 159 |
| 7 | 1 | 6 | 85 / 95 | 117 / 131 | 181 / 203 |
| 8 | 4+4 | 3* | 45 / 55 | 61 / 75 | 93 / 115 |
| 8 | 1 | 7 | 85 / 95 | 117 / 131 | 181 / 203 |
| 9 | 5+4 | 3*-4 | 65 / 75 | 89 / 103 | 137 / 159 |
| 10 | 5+5 | 4 | 65 / 75 | 89 / 103 | 137 / 159 |
| 11 | 6+5 | 4-5 | 85 / 95 | 117 / 131 | 181 / 203 |
| 12 | 4+4+4 | 3* | 75 / 75 | 103 / 103 | 159 / 159 |
| 12 | 6+6 | 5 | 95 / 105 | 131 / 145 | 203 / 225 |
| 13 | 5+4+4 | 3*-4 | 85 / 85 | 117 / 117 | 181 / 181 |
| 13 | 7+6 | 5-6 | 105 / 115 | 145 / 159 | 225 / 247 |
| 14 | 5+5+4 | 3*-4 | 85 / 95 | 117 / 131 | 181 / 203 |
| 14 | 7+7 | 6 | 125 / 135 | 173 / 187 | 269 / 291 |
| 15 | 5+5+5 | 4 | 95 / 105 | 131 / 145 | 203 / 225 |
| 16 | 4+4+4+4 | 3* | 85 / 95** | 117 / 131** | 181 / 203** |

\* A team in a pool of 4 that misses the playoffs needs one consolation game to reach 4. With semifinals,
two courts are free in each playoff round, so up to 4 such games add no time. With medal games only, 12 (4+4+4) and
13 (5+4+4) need one extra round for them, which is included. The app cannot
create consolation games beside semifinals: run those on paper. With one playoff round it can: set playoff
rounds to 1 and teams advancing to 8, and overall seeds play 1v2 (gold), 3v4 (bronze), 5v6, 7v8. That covers 8
teams (4+4) in the "medal games only" time, though two teams from the same pool can meet again.
\** 16 teams needs 6 consolation games, so one extra round is included.

Uneven pools: take playoff spots by pool finish, not overall wins (the app sorts by wins). The app's
cross-pool seeding covers 2 pools, top 4, one round only.

Three pools: the playoff four are the 3 pool winners plus the best second place (win percentage, then point
difference per game). Pick them by hand.

Playoff games are costed at the pool score. A longer final adds time.

LRT windows: Social 2:00-4:30 and Competitive 6:30-9:00 are 150 min, so plan for 135. Kids 4:30-6:30 is 120,
so plan for 105. That keeps 15 min for changeover. Courts are booked until 9 PM.
