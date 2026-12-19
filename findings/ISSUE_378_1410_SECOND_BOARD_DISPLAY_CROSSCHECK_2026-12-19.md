# Cross-check: issue #378 second-board `display="auto"` / WEAKPTR_SHAPE_FIRST (offline, 2026-12-19)

Date: 2026-12-19
Type: offline cross-check of upstream issue #378 comments (LNKtwo, 2026-12-19 00:02:44Z) against the committed WebKit source and the local 14.00 measurement record.
Grades: static source conclusions **[S]**; the second board's on-device numbers stay external **[R]** and attributed to LNKtwo. No local grade is promoted and no capture is manufactured.

## 1. External claim [R]

The reporter instrumented `String(target.display)` and a 192-byte CSSFontFace struct dump on their 14.10 second board:

- `target.display` returns `"auto"` (len=4); `decode_css_string("auto")` returns `null`, so `weak_ref=0` and the chain throws `WEAKPTR_SHAPE_FIRST`. The escaped font-display descriptors are normalized away by the CSS parser on that unit.
- Struct dump at the WEAKPTR stage: `+0x00=0x103`, `+0x08=0x10011b91e4` (pointer near the winner table), `+0x18` and `+0x50` pointers, `+0x58` two u32 fields, `+0x38` zeros, `+0x60=0x100101acc0` matching their early WINNER wrapper measurement.
- Refined question: where does the working flow store the `weak_ref`/`weak_face` values the decode consumes — in font-display descriptors (if that WebKit returns raw text), or in a different carrier?

These are the reporter's bench data, not local measurements.

## 2. What the committed flow actually does [S]

`exploit/webkit/arw.js` (pinned at `fe107848e`):

| Site | Fact |
|---|---|
| `:27-29` | `FACE_REF_OFFSET=0`, `PROPERTY_POINTER_OFFSET=8`, `PROPERTY_TAG_OFFSET=16` |
| `:38`, `:41` | `TABLE_OFFSET=88` (`+0x58`), `WRAPPER_OFFSET=104` (`+0x68`) |
| `:481-485` | `configure_map_face(DP)` writes `+0x00=0x100`, `+0x08=DP`, `+0x10=0`, plus family/source/range/behavior fields |
| `:418-429` | `pack_read_graph` builds the packed CSS-value graph whose node at `+0x00` is the `0x100 / 0x00100008` face-ref pair |
| `:1264-1268` | The dash carrier is verified, then `configure_map_face(packed_properties)` writes the forged property pointer into the overlapping CSSFontFace |
| `:1270` | `font_css = '1em "' + family_name + '"'` — a plain font shorthand; **no font-display descriptor is written by this flow** |
| `:1316-1318` | `decoded_1 = decode_css_string(String(target.display))`; `weak_ref` = first u32 of the 16-byte decode, `weak_face` = qword at decode `+8` |
| `:376-379` | `decode_css_string` requires a quoted string (`"` at both ends) and returns `null` otherwise |
| `:1319-1320` | Shape guard rejects `weak_ref < 1`, `weak_ref > 0x100000`, or a non-8-aligned/out-of-band `weak_face` with `WEAKPTR_SHAPE_FIRST` |

Answer to the reporter's question: **neither of the proposed options.** Our flow does not encode the weak pointer in font-display descriptors, and it does not use a separate carrier for the final decode. It forges a `MutableStyleProperties`-style packed value graph *inside the overlapping CSSFontFace itself* (`+0x00/+0x08/+0x10` via `configure_map_face(plan.packed_properties)`), then reads it back through the CSS `display` accessor as a quoted 16-byte escaped string. The font shorthand is only `1em "<family>"`. Their font-display carrier is a different injection route; its normalization explains their symptom without implying our carrier is broken.

## 3. Limits of the cross-check

- On the repo's local 14.00 bench the *same* symptom is already recorded: `findings/state/STATUS.md:648-653` reports `display` returning `"auto"` for all 128 ClassType bytes and `WEAKPTR_SHAPE_FIRST` / `PACKED_CLEANUP_UNSAFE`, with the note that 14.00 WebKit diverges in how unicode-range / CSS-value reads resolve. The working chain in this repo is the 14.10 path; this cross-check does **not** claim the display read works on 14.00.
- Their originally reported `+0x60` WINNER wrapper was a table-alignment artifact, not a firmware offset difference. In their 2026-12-19 16:01Z follow-up (`issuecomment-7870166997`, external **[R]**) they re-decoded the raw STRUCT beacons and found their hand-built table misaligned by 8 bytes from `+0x50` onward: the wrapper is at `+0x68`, exactly the repo's `WRAPPER_OFFSET` (`exploit/webkit/arw.js:41`). Five 192-byte dumps across two boots and both branches agree.
- Their `+0x38` is zero in the dump; that is fire_blob's `m_table` candidate (`findings/kernel/css_read_alternative.md:9-20`), not this flow's `TABLE_OFFSET=+0x58`. The repo's `+0x58` reads as valid table data in the recorded flow.
- Their corrected dumps now supply the raw values needed for partial identity checking (**[R]**, external): `+0x00=0x103`, `+0x10=0`, wrapper at `+0x68`, and `String(target.display)="auto"` in all five dumps. This matches the `configure_map_face` head pattern (`exploit/webkit/arw.js:481-485`), but the 16-byte escaped display payload itself is still absent, so full carrier identity and the weak-field offsets remain unproven here.

## 4. Bookkeeping

- No INDEX grade changes: the local weak-pointer row is already grade M (`details/INDEX.md:3479`), and no grade-`?` row corresponds to this decode.
- One grade-S crosscheck row appended to `details/INDEX.md`; this doc is its citation.
- Unposted reply draft: `.local/issue378-reply-2026-12-19.md` (gitignored). Posting it requires separate explicit approval.
- No console contact, no PR opened by this change.

## 5. Follow-up from the reporter (issue #378, 2026-12-19 16:01Z)

External **[R]** facts from `issuecomment-7870166997`, not local measurements:

- Five 192-byte dumps across two boots and both string/dash branches agree on `+0x00=0x103`, `+0x10=0`, `+0x60=0x20000000002`, and a wrapper pointer at `+0x68`; `display` remains `"auto"`. The old `+0x60` wrapper reading was a hand-built-table error.
- New hypothesis: `STAGE_VALIDATE A1` (`loc[2].payload`, `exploit/webkit/arw.js:1247`, written to `PROPERTY_POINTER_OFFSET` at `:1313`) equals the dumped `+0x08` in every attempt, but `payload − winner_base` is `0x11e4/0x1324/0x11e4/0x1234/0x2094`, all ≡20 (mod 80). The face-field spacing `+0x08 → +0x58` is also 0x50 = 80, so the reporter proposes that predicted graph slots collide with the face's own fields, making the display walk read face bytes and fall back to `"auto"`. Their +10 index correction resolved the scan but not WEAKPTR, which they read as consistent with a slot-level rather than index-level error.
- Their direct alias read at the assumed weak-field offsets returned `ref=16`, `face=0`; those offsets/open-item remain unresolved.
- They ask whether this reference flow's `payloads[2]/[3]` land outside the winner/face region (in string slots) and which invariant pins the page0-vs-`winner_base` distance. Those questions are recorded here as open; any answer derived from committed source must be labelled **[S]** and must not infer runtime values.
- They note the crosscheck doc was not visible at master tip `ea5c5fd`; it is on open PR #387 with green CI, awaiting code-owner review.

No grade is promoted by this follow-up and no console action was taken.
