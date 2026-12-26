# Edgebook Learn — Story Style Bible (`STORY-STYLE.md`)

Approved visual, narrative, language, and UI standard for **The Mango Santha** (*మామిడి సంత*) and all future Edgebook ICT story lessons.

---

## 1. World, Art Style & Character Continuity

- **Setting**: Realistic Andhra Pradesh village — weekly *santha* (open-air market) under spreading banyan/tamarind trees, wooden bullock carts loaded with golden Banganapalli mangoes, whitewashed mud/tiled-roof village houses and ashram, woven bamboo baskets, brass weighing scales, everyday cotton *panchas*, kurtas, and sarees.
- **Visual Style**: Full-colour expressive anime/manga webtoon (Studio Ghibli warmth meets crisp modern webtoon ink outlines and subtle manga action/speed lines). Bright natural daylight, believable people and places, expressive comedic timing.
- **Zero Baked-In Text**: Every generated panel image MUST contain **no text, no words, no numbers, no letters, and no speech bubbles**. All speech bubbles, narration captions, and SFX live in HTML so the **English ↔ తెలుగు** toggle switches every word cleanly.
- **Character Sheet (Locked Reference)**: `public/learn/mango-santha/character-sheet.png`
  1. **Paramanandayya** (*పరమానందయ్య గురువు*) — Calm, wise elderly guru; long white hair in neat *jata* topknot, flowing white beard & moustache, subtle vertical tilak, saffron/ochre cotton *pancha*, rudraksha mala, wooden walking stick, **no cloth over left shoulder**.
  2. **Chinna** (*చిన్న*) — Youngest sishya (~11 yrs); bright curious anime eyes, small black *pilaka*, cream cotton half-sleeve kurta & *pancha*, golden-amber cloth shoulder bag. Watches, asks, and learns.
  3. **Raju** (*రాజు*) — Tall restless sishya; messy dark hair, mustard-brown cotton kurta & cream *pancha*. Mistake: jumps in early inside Consolidation.
  4. **Bheemudu** (*భీముడు*) — Stocky loud sishya; short dark hair, round expressive face, olive-green cotton kurta & cream *pancha*. Mistake: chases late after Expansion has already sped away.
  5. **Subbu** (*సుబ్బు*) — Lanky eager sishya; brick-red cotton kurta & cream *pancha*. Mistake: greedily grabs the top right before Reversal.
  6. **Venkayya** (*వెంకయ్య*) — Broad-shouldered jovial wholesale mango merchant; thick moustache, crisp white cotton shirt, gold-bordered *pancha*, red cotton towel on shoulder. Represents institutional order flow / market maker.
- **Continuity Rule**: Pass the locked character sheet as the visual reference for every panel so faces, hair, builds, and outfits never drift.

---

## 2. Storytelling, Tone & Bilingual Language Rules

- **Tone**: Warm, funny, gentle village folk-tale — never preachy or dry. Each sishya makes one mistake the reader can *feel* in their stomach; the youngest (Chinna) learns by watching calmly with Guru Paramanandayya.
- **Order of Teaching**: Show the village event first → show the same price path as a simple line → name the ICT term **only after** the story and line have shown what it means.
- **Simple English**: Words a 5-year-old knows. Short sentences (`<= 8` words). Max 2 speech bubbles per panel, placed in quiet negative space — never over character faces.
- **Natural Spoken Telugu**: Warm, everyday Andhra spoken Telugu (*మాట్లాడే తెలుగు*), never stiff textbook/Sanskritized prose. Keep bubbles short and idiomatic (e.g., `"ఆగు చిన్నా"`, `"ధర ఒక పెట్టెలోనే ఊగుతోంది"`, `"వెంటపడకు చిన్నా"`).
- **Transcript Fidelity**: Every concept and paired tool MUST match the ICT mentorship transcript directly (never invent rules).

---

## 3. Full-Screen Layout & Explanation/Question Section

- **True Full-Screen**: Lesson opens full-screen (`fixed inset-0 z-50 overflow-y-auto`) with **no app sidebar** and **no developer preview banners or disabled buttons**.
- **Webtoon Panel Rhythm**: Vertical scroll, full width up to comfortable reading container (`max-w-5xl`), varied panel sizes (full-width `16:9` establishing/mentor panels alternating with 2-column `4:3` action/reaction splits).
- **Speech Bubbles**: Crisp white (`#ffffff`) with dark manga ink outline (`#1b1915`) and subtle shadow so they read cleanly in both light and dark themes.
- **Redesigned Explanation & Question Area (under each page's manga panels)**:
  - **One clean, open section — NO boxes inside boxes**, strictly in this 4-part order:
    1. **Concept Strip**: Market-state icon + ICT Name + one line of **at most 8 easy words** (e.g., `Consolidation: price stays in a box.`).
    2. **One Large Simple Diagram (Full Width)**: Minimalist price-path SVG with labels placed **outside** the lines so nothing ever overlaps. Show only the essential levels (e.g., floor, middle, roof + 1 character marker; or box, last push down, jump + 1 character marker).
    3. **Tool Row**: Clean open row (no nested card) with icon + `Use: <Tool>` + action in 2–4 words (`Wait.` / `Wait for return.`).
    4. **Question**: Small character face asking the question + **3 large picture-and-icon choices** (all 3 plausible, never an obvious pair). Tapping a **wrong** choice highlights **what goes wrong directly on the diagram above** (red marker + red path) and invites retry; tapping the **right** choice confirms in green on the diagram.

---

## 4. Colour & Theme Token Rules (Edgebook Parity)

- **Theme Tokens (`src/app/globals.css`)**:
  - Background: `var(--canvas)` (`#f7f4ee` light / `#0b0b0e` dark)
  - Subtle surface (only where needed, never nested boxes): `var(--surface)`
  - Hairlines: `var(--line)`
  - Text: `var(--ink)` primary, `var(--muted)` secondary
  - **Gold (`var(--gold)` / `var(--gold-strong)` / `var(--on-gold)`)**: Important labels, active toggles, and primary buttons.
- **Market State Accents (Restrained)**:
  - One small accent per state, used **only** on its icon and diagram line:
    - Consolidation: `#6ea8fe` (light: `#2563eb`)
    - Expansion: `#49b675` (light: `#2f7d53`)
    - Retracement: `#d8b36a` (light: `#9a6f1a`)
    - Reversal: `#e06c75` (light: `#c2414b`)
- **Green / Red (`var(--profit)` / `var(--loss)`)**: Strictly reserved for right/wrong feedback and up/down price direction.
- **Iconography**: Single consistent icon set (`src/components/practice/learn-icons.tsx`).
