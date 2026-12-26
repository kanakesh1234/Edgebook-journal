# Edgebook Learn — Autonomous Lesson Playbook (`LESSON-PLAYBOOK.md`)

End-to-end build guide for creating any new Edgebook ICT story lesson without page-by-page human review. Built directly from the finalized **Month 1, Lesson 1 (*The Mango Santha*)** implementation.

---

## 1. HOW TO START

- **Trigger**: The user says: `"Build Month X Lesson Y using LESSON-PLAYBOOK.md"`.
- **Scope**: Build **that one lesson only**. Never start another lesson automatically.
- **Hard Boundaries**:
  - **Do NOT** `git commit`, `git push`, or deploy.
  - **Do NOT** touch Journal (`src/app/(workspace)/journal/...` or Journal components/data).
  - **Do NOT** delete legacy Practice code or stored user data (`edgebook:learn:v2` or legacy keys).
  - Keep **Analytics > Strategies > Practice** strictly two tabs: **`Learn | Practice`**. Spell `"Practice"` everywhere. Never re-add Weekly Practice or the legacy 5-card arena UI.

---

## 2. INPUTS

Read these files **before** designing or writing a single line of code:

1. **This playbook**: `/Users/nandigamkanakeswararao/ox-test/LESSON-PLAYBOOK.md`
2. **Art & tone bible**: `/Users/nandigamkanakeswararao/ox-test/STORY-STYLE.md`
3. **Locked character sheet**: `/Users/nandigamkanakeswararao/ox-test/public/learn/mango-santha/character-sheet.png`
4. **Real-chart detection rules** (if extending Practice): `/Users/nandigamkanakeswararao/ox-test/concept-rules.md`
5. **Reference implementation** (Month 1 Lesson 1):
   - Reader component: `src/components/practice/mango-santha-reader.tsx`
   - Shared icons: `src/components/practice/learn-icons.tsx`
   - Theme tokens: `src/app/globals.css`
   - Lesson progress & Practice queue store: `src/lib/practice/learn-store.ts`
   - Practice workspace & tabs: `src/app/(workspace)/practice/page.tsx`, `src/components/practice/learn-tab.tsx`, `src/components/practice/unified-practice-tab.tsx`
   - Real-chart candidate review & chart: `src/app/(workspace)/practice/review/page.tsx`, `src/components/practice/candidate-review-chart.tsx`
6. **Target lesson transcript & notes**:
   - Located under `/Users/nandigamkanakeswararao/Pictures/AI-Learning-Environment/courses/2016-ict-private-mentorship-core-content-month-0X/` (e.g., Month 1 Lesson 1 transcript: `.../2016-ict-private-mentorship-core-content-month-01/transcripts/01_ict-mentorship-core-content-month-1-elem.md`).
   - **Mandatory Stop Rule**: If the target lesson's transcript or notes are missing, unreadable, or ambiguous on any core rule, **STOP and ask the user**. Never invent ICT teaching or fill gaps from memory.
   - **Extra Caution Rule**: If you add a helpful realism note that is not taught in that lesson's transcript (such as a continuation breakout alongside a reversal), label it explicitly on-screen as **`"Extra: not from this lesson"`** / **`"అదనపు: ఈ పాఠంలో లేదు"`**.

---

## 3. LESSON MAP

Before writing the story, build a **Lesson Map** directly from the transcript:

| Idea # | ICT Term | Transcript Timestamp | Paired Tool / Reference Point | Student Action (2–4 words) |
| --- | --- | --- | --- | --- |
| 1 | *(exact term)* | `[MM:SS]–[MM:SS]` | *(exact tool from transcript)* | *(e.g. Wait.)* |

- **Dynamic Page Count**: The number of story pages equals **1 page per core idea + 1 Ending page** — never force a fixed five pages.
- **Exact Reference Example (M1L1)**:
  - Page 1: Consolidation & Equilibrium `[08:25]–[10:25]` → Use: Middle (Equilibrium) · Do: Wait.
  - Page 2: Expansion & Order Block `[10:25]–[12:53]` → Use: Order Block (last push down) · Do: Wait for return.
  - Page 3: Retracement & Fair Value Gap `[13:01]–[15:36]` → Use: Fair Value Gap first · Do: Wait in the gap.
  - Page 4: Reversal & Liquidity Pools (stops above old high / below old low) `[15:46]–[17:01]` → Use: Liquidity Pool (stops) · Do: Wait for the turn.
  - Page 5: Ending (Under the Banyan Tree + Moral + Visual Recap + 4 Mixed Questions + `"Let's practice"`).

---

## 4. STORY

- **New Village Story Every Lesson**: Invent a fresh, realistic Andhra Pradesh village setting for each lesson (e.g., *The Mango Santha* for M1L1; future ideas: paddy harvest yard, silk weaver's loom, Godavari ferry crossing, village temple fair, jaggery mill, spice cart, brass-pot bazaar).
- **Same Locked Cast** (from `public/learn/mango-santha/character-sheet.png` — never redesign faces, hair, builds, or outfits):
  1. **Paramanandayya** (*పరమానందయ్య గురువు*) — Calm guru, white hair in *jata*, white beard, tilak, saffron *pancha*, rudraksha mala, walking stick, no cloth over left shoulder.
  2. **Chinna** (*చిన్న*) — Youngest (~11 yrs), *pilaka*, cream kurta & *pancha*, amber shoulder bag. Watches calmly and learns.
  3. **Raju** (*రాజు*) — Tall, impatient, messy dark hair, mustard-brown kurta & cream *pancha*.
  4. **Bheemudu** (*భీముడు*) — Stocky, loud, round face, olive-green kurta & cream *pancha*.
  5. **Subbu** (*సుబ్బు*) — Lanky, eager/greedy, brick-red kurta & cream *pancha*.
  6. **Venkayya** (*వెంకయ్య*) — Broad-shouldered wholesale merchant, moustache, white shirt, gold-bordered *pancha*, red shoulder towel (represents smart money / institutional flow).
- **Narrative Arc**: Warm village humour, never preachy. One sishya makes a vivid, relatable mistake per idea; Chinna watches with Paramanandayya and learns; the ending ties every mistake into one memorable moral.
- **Language**:
  - **English**: Simple words a 5-year-old knows, short sentences (`<= 8` words where possible).
  - **Telugu (`తెలుగు` toggle)**: Natural everyday Andhra spoken Telugu (*మాట్లాడే తెలుగు*), never stiff textbook or Sanskritized phrasing.
- **Consistent Price Ladder**: Use concrete rupee prices (or relevant village units) that flow continuously from Page 1 through the last story page (e.g., M1L1: `₹40–₹50` box → `₹43` OB → `₹76` jump → `₹56–₹64` FVG → `₹84` climb → `₹90` yesterday's high with stops → `₹94` sweep → `₹74` drop).
- **Storyboard First Gate**: Write the **entire storyboard** (every page's panel compositions, exact English & Telugu bubbles, price ladder, diagram states, and 3-choice questions) **before generating any image**.

---

## 5. PAGE PATTERN

Each teaching page follows this exact vertical webtoon rhythm (matching `src/components/practice/mango-santha-reader.tsx`):

### A. Manga Panels (Story First)
- Alternate full-width `16:9` establishing/mentor panels with 2-column `4:3` action/reaction panels.
- **Image Generation Rules**:
  - Pass `public/learn/mango-santha/character-sheet.png` as visual reference (`image_references`) for every panel featuring cast members.
  - Explicitly instruct: **zero text, zero words, zero numbers, zero speech bubbles** inside generated artwork.
  - Reserve clean sky/foliage/wall negative space at top corners for HTML overlays.
  - Save generated PNGs into `public/learn/<lesson-slug>/` (e.g., `p1-panel1-....png`) by staging each generated file from the Cloud VM (`stage_for_device`) and writing it to the Mac repo with `client:write_to_file(TargetFile=..., ContribUri=...)`.
- **HTML Overlays**: Crisp white `SpeechBubble` (`#ffffff`, `#1b1915` 2px border) + warm parchment `NarrationTag` (`#fff4d4`, `#1b1915` 2px border). Max 2 bubbles per panel; **never** cover character faces.

### B. Open Explanation & Question Area (Below Panels — NO Nested Boxes)
Separated by a single hairline (`border-t border-[var(--line)] pt-7`), strictly in this 4-part order:
1. **Concept Strip**: `<MarketStateIcon />` (or lesson icon in its single accent color) + **ICT Term:** + one line of **at most 8 easy words**.
2. **One Large Full-Width SVG Diagram**:
   - Minimalist price path (or 3-candle structure when required, e.g., FVG) showing only essential levels and at most 1 character marker.
   - **Outside Labels Only**: Left lane for prices, right lane for level names, top/bottom lanes for callouts/legends — **zero overlapping or clipped text** in both English and Telugu.
   - **Interactive Diagram Feedback**: Tapping a wrong answer draws what goes wrong **directly on the diagram** (red marker + red path + 1-line explanation) and shows a gold `"Try again"` button. Tapping the right answer confirms in green directly on the diagram.
   - Where honest market nuance helps (e.g., `"What if the gap breaks?"` or `"What if it keeps rising? (Extra)"`), add a single clean toggle button below the diagram.
3. **Tool Row**: Open hairline row (`border-y border-[var(--line)] py-3.5`) with icon + `Use: <Tool>` on the left and gold `Do: <2–4 words>` on the right (plus at most 1 plain helper line underneath if needed).
4. **Question**: Circular `CharacterAvatar` (cropped from `character-sheet.png`) + short question + **3 large plausible picture-and-icon choice buttons** (never an obvious right/wrong pair).

---

## 6. ENDING AND PRACTICE

### Final Page (Ending)
1. **Closing Panel**: Full-width `16:9` panel of Paramanandayya and his sishyulu reflecting together (e.g., `p5-panel1-under-tree.png`).
2. **Mistake Recap**: Open hairline grid where each sishya states his mistake in one short sentence (and Chinna states what worked).
3. **Moral**: Editorial left-gold-bar callout (`border-l-4 border-[var(--gold)] pl-5`), one crisp sentence in English & spoken Telugu.
4. **Open Visual Recap**: One hairline-separated grid summarizing every idea from the lesson (icon, mini SVG shape, `<= 6`-word meaning, `Use:` + `Do:`).
5. **Mixed Review Questions**:
   - One question per core idea in a **new shuffled order** with **brand-new SVG pictures** and **fresh rupee prices** (never reuse story prices or diagrams).
   - **Missed → Practice Queue**: Any wrong tap immediately calls `enqueuePracticeItem({ lessonId, ideaId, ideaTitle, reason: "missed" })` in `src/lib/practice/learn-store.ts` (`localStorage` key `edgebook:learn:v2`) and shows a subtle `"Added to Practice"` / `"ప్రాక్టీస్‌లో చేర్చాం"` pill.
6. **Golden `"Let's practice"` Button**:
   - Prominent gold pill (`bg-[var(--gold-strong)] text-[var(--on-gold)]`) labeled `"Let's practice"` / `"ప్రాక్టీస్ చేద్దాం"`.
   - Calls `onOpenPractice?.()` (closes reader and switches to the `Practice` tab) or navigates to `/practice?tab=practice`.

### Practice Tab (Approved Real Charts Only)
- Implemented in `src/components/practice/unified-practice-tab.tsx` using `CandidateReviewChart` (`src/components/practice/candidate-review-chart.tsx`).
- Loads real-candle candidates from `public/practice/<lesson>-candidates.json` (M1L1: `/practice/m1l1-candidates.json`) and review decisions from `localStorage` (`edgebook_m1l1_candidate_review_v1` for M1L1; use `edgebook_<lessonId>_candidate_review_v1` for new lessons).
- **Strict Approved-Only Rule**: Filter strictly to `decisions[id]?.status === "approved"`. **NEVER** show unapproved or rejected examples.
- **Empty Approved State**: If 0 examples are approved yet, display a simple, honest message (`"No approved real-chart examples yet."`), list any missed concepts saved from the lesson, and link to `/practice/review` (`"Review real charts"`) + `"Back to Learn"`.
- **Priority Order**: When approved examples exist, put concepts the student missed in the lesson first, hide chart marks (`showMarks={false}`) until answered, and reveal marks (`showMarks={true}`) on check.

---

## 7. LOOK

- **Theme Tokens (`src/app/globals.css` + `useTheme` from `@/lib/theme`)** — never hardcode dark-only backgrounds; wire the `Light | Dark` toggle using `const { resolved, setChoice } = useTheme()` so the reader and Practice tab stay in sync with Edgebook's theme:
  - Light: `--canvas: #f7f4ee`, `--surface: #fcfaf5`, `--line: #e7e1d4`, `--ink: #26221a`, `--muted: #6e6657`, `--gold: #8c6d2e`, `--gold-strong: #b78e3e`, `--on-gold: #231a09`, `--profit: #40795b`, `--loss: #ac5157`.
  - Dark: `--canvas: #0b0b0e`, `--surface: #131317`, `--line: #26262f`, `--ink: #f4f1ea`, `--muted: #a8a399`, `--gold: #d8b36a`, `--gold-strong: #cfa556`, `--on-gold: #18130a`, `--profit: #49b675`, `--loss: #e06c75`.
- **Colour Restraint**:
  - Gold = important labels, active toggles, primary CTA buttons.
  - One small accent per concept, used **only** on its icon and diagram line (e.g., blue `#6ea8fe`/`#2563eb`, green `#49b675`/`#2f7d53`, gold `#d8b36a`/`#9a6f1a`, red `#e06c75`/`#c2414b`).
  - Green/Red (`--profit` / `--loss`) = right/wrong feedback and up/down price moves only.
- **Full-Screen Reader**: `fixed inset-0 z-50 overflow-y-auto bg-[var(--canvas)] text-[var(--ink)]` with slim sticky header (Close, Lesson label + title, `English | తెలుగు` toggle, `Light | Dark` toggle). App sidebar is completely hidden while reading.
- **Iconography**: Single consistent SVG icon set in `src/components/practice/learn-icons.tsx`.
- **Wiring New Lessons**:
  - Create `src/components/practice/<lesson-slug>-reader.tsx` (following `mango-santha-reader.tsx`).
  - Optional direct preview route: `src/app/(workspace)/practice/<lesson-slug>/page.tsx` passing `onClose={() => router.push("/practice")}` and `onOpenPractice={() => router.push("/practice?tab=practice")}`.
  - Register the lesson card/entry in `src/components/practice/learn-tab.tsx` without breaking existing lessons.

---

## 8. SELF-REVIEW GATES

Run all 4 gates **before** opening Safari:

1. **Teaching Gate**:
   - Every ICT concept, tool, and rule matches the transcript timestamp.
   - Zero invented ICT rules; any realism/continuation note is tagged `"Extra: not from this lesson"` / `"అదనపు: ఈ పాఠంలో లేదు"`.
   - Price numbers stay consistent across all story pages, and mixed-quiz prices are completely fresh.
2. **Story Gate**:
   - Fresh Andhra village setting; warm, funny, never preachy.
   - One clear mistake per sishya; Chinna learns calmly; sharp 1-sentence moral.
   - English is super simple (`<= 8` words per concept line / bubble); Telugu sounds like natural spoken Andhra Telugu.
3. **Art Gate**:
   - Visually inspect every generated panel image (`view_file` or `client:view_file`) before wiring it in.
   - Confirm 100% character/outfit continuity with `public/learn/mango-santha/character-sheet.png`.
   - Confirm **zero** baked-in text, letters, numbers, or speech bubbles in any panel.
   - Confirm clean negative space where HTML bubbles sit.
4. **Fresh-Eyes & Build Pass**:
   - Run `npm run typecheck` (must exit `0`).
   - Check SVG `viewBox` widths so long right-side labels (especially in Telugu) have generous margin and never clip.

---

## 9. SAFARI CHECK LOOP

Always verify the live rendered lesson in **Safari** (never rely on code or typecheck alone):

1. **Start Local Dev Server**:
   - Export Node PATH:
     `export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.nvm/versions/node/$(ls $HOME/.nvm/versions/node 2>/dev/null | tail -n 1)/bin:$PATH"`
   - Run `npx next dev -H 127.0.0.1 -p 3005` (use port `3005` if `3000` is occupied; browse `http://localhost:3005/...` — NOT `127.0.0.1` — so Safari reuses the signed-in `localhost` session cookie).
   - **Important**: Watchpack may log `EMFILE: too many open files, watch`, which disables hot reload. After any code edit, **stop and restart** the port `3005` dev server before reloading Safari.
2. **Full End-to-End Walkthrough**:
   - Open `http://localhost:3005/practice/<lesson-slug>` (and also test launching from `/practice` → `Learn` tab).
   - Play the **entire lesson from Page 1 through the Ending**, then click **`"Let's practice"`** into `/practice?tab=practice`.
   - Test all combinations:
     - **Light & Dark themes** (both reader and Practice tab).
     - **English & Telugu (`తెలుగు`)** on every page, diagram, and button.
     - **Right & Wrong answers** on page questions and Ending mixed questions (confirm wrong tap highlights on diagram, shows `"Added to Practice"`, and increments the `Practice` tab badge).
     - **Practice tab**: confirm approved-only behavior (empty state if 0 approved; real chart with hidden marks until answered if >= 1 approved).
3. **Visual Defect Checklist**:
   - Character faces clear of speech bubbles?
   - Price levels consistent from Page 1 to final story page?
   - Zero overlapping or right-edge-clipped SVG labels in both English and Telugu?
   - Natural spoken Telugu with zero broken glyphs or stiff phrasing?
4. **Fix & Re-Verify**: If any defect appears, fix it in code, run `npm run typecheck`, restart port `3005` dev server, re-check in Safari, and capture final verification screenshots (`deliverable=true`).

---

## 10. FINAL REPORT ONLY

When all gates and the Safari Check Loop pass, deliver **one concise final report** containing only:

1. **Lesson Map** (ideas, transcript timestamps, and any transcript nuances or `"Extra"` notes).
2. **Files Created / Updated** (exact clickable workspace paths).
3. **Safari Check Loop Summary** (themes, languages, right/wrong flows, Practice transition, and any visual defects caught and fixed).
4. **Final Verification Screenshots** (attached via `deliverable=true`).

Then **STOP**. Do not start the next lesson, and do not commit, push, or deploy.
