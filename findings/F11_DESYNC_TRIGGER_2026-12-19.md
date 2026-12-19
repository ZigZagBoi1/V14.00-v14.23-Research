# f11 — desync-getter reentrant trigger: confirmed on 14.23 (2026-12-19)

Run: 18:10:09–~18:11, console 192.168.2.197 (FW 14.23), probe
`probes/fw1423/f11-desync-trigger.html`, capture session 18:10. Trigger spelling
ported verbatim from Kerlapse_Beta 14.22 (`Registry.trigger_uaf_real`):
reentrant `getContext("2d")` inside a `desynchronized` opts getter on the SAME
canvas (2d+2d pair).

## Result: CONFIRMED, ~53 replications

| Event | Count | Reading |
|---|---|---|
| `F11-UAF {uaf:true, runs:1, inner:true, diff:true}` | 55/55 runs | pair forms every load; getter fires once (runs=1) |
| `F11-ALIAS {aliasIdx:k, staleDash:[k+0.1, k+0.2]}` | 53/53 scans | dangling handle reads the reclaiming member's exact dash fingerprint (member varies per run: 9 in first run) |
| `F11-PROP {memberLwAfter:9.75, memberDashAfter:[7.77,8.88]}` | 53/53 | writes through the dangling handle land in the reclaiming member — **bidi R/W proven at the correct index** (the check 14.23-security 09 mis-tested) |
| `verdict=ALIAS-READ` | 53 | run-1 excerpt above |

`staleLw:1, staleGa:1` in the alias event = the reclaiming member's own
never-set defaults — fully consistent with field-level reclaim readback.

## What this changes

1. **Second independent trigger spelling for the f3 primitive family.** f3 used
   the alpha getter on a bitmaprenderer settings object (2d+bitmaprenderer pair);
   f11 uses the desynchronized getter on a 2d opts object (2d+2d same-canvas
   pair). Both form the dangling pair on 14.23; f11 formed it 55/55 loads.
2. **Write propagation now proven end-to-end at the reclaiming index** — closes
   the propagation question left open by the external 09 probe's wrong-index
   check.
3. **Primitive picture unchanged in kind**: constrained same-type field R/W
   through the dangling handle. No pointer channel (dash/lw/ga are float fields);
   the leak-blocked verdict is untouched.

## What this does not change

- No address-arbitrary R/W, no leak, no offset derivation. The primitive remains
  constrained to the reclaimed object's fields.
- Verdict table: leak milestone stays 0; chain remains gated.

## Cross-repo note

Kerlapse (FW 14.22) shipped this trigger as PROVEN and blocked all primitives on
top of it — our 14.23 measurement now supplies exactly what their console
declined to test: alias read + correct-index propagation. The two 14.2x benches
(complementary, not redundant) agree that the UAF is real and the chain past it
is the hard part.