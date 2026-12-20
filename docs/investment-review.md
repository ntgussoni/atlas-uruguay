# Dónde invertir · decision review

Atlas can screen areas for further investigation. A score measures modeled proximity to points in the chosen inventory. It cannot establish unmet need, emergency response times, the number of eligible people, or the feasibility of a particular parcel.

## Review process

Claude Opus 5.5 reviewed two isolated packets using [this adversarial prompt](investment-review-prompt.md). Each contained source excerpts, summaries of the public inputs, tests and screenshots. The second included independent counts and the initial findings. The reviewer reasoned from the packets. Local checks used the actual snapshots, a production build, Chromium and MCP. The simplified controls and final health default were implemented after the second review.

## Reproducible examples

These are scenario outputs for walking snapshot `53f946f58af8` and vehicle snapshot `9aaf2f2e1a51`. Run `consultar_calor` with `mapa=inversion`, `orden=acceso` and the filters below. Use the same query parameters in `/calor`. Leading zeroes in zone IDs matter.

| Service and scenario | Newly within range | Rank |
| --- | ---: | ---: |
| `salud` · `0118107001` · 15 min walking · `primaria` | 65,732 | 1 |
| Same location · `general` (all listed ASSE sites) | 26,258 | 137 |
| `policia` · `0117207852` · 5 min vehicle | 42,433 | 1 |
| Same location · 4 min vehicle | 27,452 | 193 |
| `policia` · `0117107004` · 5 min vehicle | 42,114 | 2 |
| Same location · after `base=0117207852` | 398 | 10,527 |
| `policia` · `0199050601` · 5 min vehicle · after `base=0117207852` | 32,140 | 1 |

The first two police sites share 41,716 newly covered residents. Their combined count is 42,831. Choosing the highest marginal gain with the first site fixed gives 74,573 in total. The first ten police sites at five minutes and at four minutes have no sites in common. A five-minute ranking alone would be a poor basis for a decision.

## Changes and residual risks

- Existing and proposed services start on the street. Counting the destination connector for existing sites alone changed baseline recycling coverage at five minutes by 11,046 residents. A synthetic test now puts the same service 150 m off the street and directly on its projection. Both give the same distance. The separate walking and gap maps retain the final walk to the facility.
- All listed ASSE points are the default reference for the generic health question. A specialized facility can be unsuitable for primary care. Use both comparisons, investigate other providers and verify actual eligibility and capacity. CAIF and education counts include all ages.
- The model includes national routes for vehicles. A constant speed and bidirectional roads are strong simplifications. Do not use station proximity to estimate dispatch or select emergency sites. The police inventory is dated 2020-04-02. The airport fire station lies 3,367.4 m from the nearest modeled vehicle axis and is omitted. Query `vista=excluidos` for the individual records.
- One interior point represents everyone in a census zone. The model omits 10,708 residents from walking and 10,458 from vehicle scenarios. Border effects and missing inventory entries can inflate gains. A single census zone accounts for the entire 4,886-person result at recycling site `0116030007` at five minutes.
- The scoring rule counts crossing the cutoff even by one meter. Check neighboring thresholds. Time savings use one hypothetical outbound journey per resident inside the proposed cutoff and cap the previous journey at 15 walking or 5 vehicle minutes. This can assign zero capped savings to a newly covered resident exactly at the outer limit.
- Site comparisons support one fixed site and one additional site. Combining more proposals requires recomputing the union. Adding individual scores counts people repeatedly.
- The raw snapshots are large. Browser tests covered desktop and mobile layouts, without a low-memory device benchmark. Each network revision includes both data and calculation code hashes.
