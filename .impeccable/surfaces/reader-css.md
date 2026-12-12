---
version: 2
slug: "reader-css"
primary_target: "reader.css"
related_targets: ["reader.js", "explain_view.css"]
---

# Surface brief: lecture reader page (every LectureThread reader; first shipped on the Memorage CE6154 site)

Mode: read. Audience and job: see PRODUCT.md (students reading lecture notes first, checking the lecturer's words or video when unsure).
Scope: the reader page frame (top bar, chapter rail, slide pane, chapter openers, section cards, tips, transcript bar and paragraphs, paging, menus, help, 白話對照 view). The notes text, transcript text and 白話對照 content stay as they are.
User pick (2026-12-11, second): the user sent their own mock and said 「我想改成這樣」. It replaces the exam-paper look (v1) and keeps the earlier choice of a persistent left chapter rail that can be collapsed.
Constraints: PRODUCT.md capabilities list; slides left / notes right; no size slider or mode menu; nothing floats over text; collapsed controls stay findable; position survives reload, paging and Back.

## Direction contract

- THESIS: A calm study workspace: white page, soft grey panes, rounded cards, and one indigo accent that always means "where you are now". Progress is green, tips are amber. Everything else stays neutral, so the notes read first.
- OWN-WORLD: White paper and a light grey slide pane; 1px light rules; 8px controls and 12px cards; one stroke icon set (reader.js `svgIcon`, 1.8 stroke, 24px grid) on every button. Indigo fills the pressed 閱讀稿/白話對照 buttons and the current chapter circle, tints the 第 N 章 badge and the active rail row, and underlines the slide tab. Read chapters get a green check, the current unread one an amber dot; the rail footer shows a green progress bar. `>` tip blocks become amber cards with a bulb. Time chips (clock) are read-only; play buttons carry a ▶.
- STORY: A student sees the course, chapter and this chapter's time in the top bar, reads the notes card by card, glances at the rail to see progress, plays a section from its ▶ time, checks the lecturer's words in the 閱讀稿 below (or searches them), and moves on with the round arrows, the end-of-chapter card, a rail circle, or the browser's Back.
- FIRST VIEWPORT: 60px top bar = [rail toggle (+ brand when the rail is open)] [課程: code box + short name] [第 N 章／共 M 章 + title] … [clock time chip][白話對照][閱讀稿][⋯]. Below: rail 272px (64px collapsed: search button, numbered circles, progress, help), slide pane 45% with a tab strip (投影片 tab, slide name, 隱藏/還原/放大), notes opening with the 第 N 章 badge and title, transcript bar (title, hint, time chip, 對應 N 句, follow state | search, 觀看影片, ⋯) over time-gutter paragraphs.
- FORM: the user's own mock (`images/7.webp` in the 2026-12-11 session); deliberate deviations: product words kept (閱讀稿, 投影片, 播放此章), section chips keep ▶, the collapsed rail's top icon is search (not a second collapse toggle), the tip card appears only on `>` blocks, the rail opens expanded above 1360px unless the reader collapsed it.
- FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
