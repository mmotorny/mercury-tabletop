# Agent Instructions

## Instruction & Context Persistence

- **Primary instructions file (`AGENTS.md`):** Store all persistent, harness-agnostic agent instructions, project conventions, and architectural decisions in `AGENTS.md` so they live in Git and move cleanly across machines and agent tools.
- **Harness-specific instructions:** Place instructions or settings that apply only to a specific agent harness in that harness's dedicated file or directory (for example, `GEMINI.md`, `CLAUDE.md`, `.agents/`, `.claude/`), never duplicating general project rules there.
- **No machine-local memory:** Do not store project knowledge, user preferences, or workflow rules in machine-local agent memory systems. All durable context must be committed to the repository.

## Git & Project Workflow

- **Parallelize work:** Parallelize execution to the maximum extent possible—batch independent tool calls in a single turn and delegate independent workstreams to parallel subagents across non-overlapping files or workspaces.
- **Autonomous commits and pushes:** Commit and push completed changes to the remote repository autonomously without waiting for explicit confirmation.
- **Roadmap tracking:** Track the project roadmap, planned features, and tasks in **GitHub Issues** rather than local roadmap/TODO markdown files.
- **No GitHub CI (except Pages deployment):** Do not create or use GitHub Actions workflows for general CI (tests, linting, typechecking, PR checks); run verification locally before committing. The **only** permitted GitHub Actions workflow is publishing the application to **GitHub Pages**.

## Project Context

- **Concept:** An English-language digital adaptation, built with creative freedom, of the classic ~1990 tabletop maritime logistics and economic game *"Меркурий. На судоходных линиях мира"* (*Mercury: Shipping Lines of the World*).
- **Target platforms:** Mobile Web and Desktop Web.
- **Hosting & publishing:** Published as a static web application on **GitHub Pages** (`https://mmotorny.github.io/mercury-tabletop/`); keep build outputs and asset paths compatible with GitHub Pages subpath hosting.
- **License:** BSD 3-Clause (`LICENSE`).
- **Documentation:**
  - `docs/original-rules-reference.md` — Historical reference specification of the original physical tabletop game's components, board layout, port tariffs, vessel registers, surprise events, and rule modules.

## Game Experience & Aesthetic Pillars

- **Tactile 3D tabletop replica, NOT a 2D software tool:** The application must feel like sitting at a table playing a physical board game, never like a GIS dashboard, spreadsheet, or SaaS utility.
- **3D presentation:** Render the game world in 3D—tabletop surface, lighting, shadows, physical game pieces, and tactile camera movement across mobile touch and desktop pointer controls.
- **Printed paper map:** The board must look like an unfolded physical paper map resting on the table (warm paper fiber grain, subtle fold creases, offset-ink cartography, and board-printed port certificate slots and ship hold silhouettes).
- **Dice are physical 3D dice:** Rolling must use actual 3D six-sided dice that tumble, bounce, and settle on the tabletop, with the movement value read directly from the settled top face—never abstract number buttons or disembodied RNG widgets.
- **Diegetic, world-integrated UI (*Splinter Cell: Conviction* style):** Integrate prompts, port labels, tariffs, event text, and state directly into the 3D game world—projected onto the map/table surfaces or anchored spatially to physical objects (dice, ships, ports, cards). Avoid flat 2D HUD sidebars, form dropdowns, and inspector tabs.
- **No non-tabletop helper tools:** Do not invent analytical tools that were absent from the original tabletop game (such as automated route planners or toll calculators). Players read the map and judge routes visually, just as on the physical board.
