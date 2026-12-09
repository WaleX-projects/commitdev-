# CommitDev Brand & UI System

A practical reference for creating product screens, motion graphics, and promotional video that feel like CommitDev. The UI tokens below are taken from the web app; the video directions are production recommendations.

## Brand in one sentence

CommitDev turns the work in your Git commits into reviewable developer posts, so you can keep shipping and still build in public.

**Product line:** You ship code. The posts write themselves.

**Brand character:** Developer-native, calm, capable, transparent, and respectful of the developer's control.

## Logo and wordmark

- Write the name as **CommitDev**: “Commit” in foreground white and “Dev” in emerald.
- The current app mark is a simple terminal glyph inside a rounded square with a subtle emerald tint and outline.
- Pair the mark with a small monospace `cdv inbox` label when a product/UI context helps.
- Keep the wordmark clean and compact. Do not add a mascot, bevel, chrome, or a complex gradient.
- If recreating the mark for motion, use a terminal prompt/cursor motif; do not imply that the Lucide terminal icon is a custom registered logo.

## Color palette

| Role            | Token                |     Value | Use                                          |
| --------------- | -------------------- | --------: | -------------------------------------------- |
| Main background | `--background`       | `#09090B` | App canvas and video backplates              |
| Surface         | `--surface`          | `#0F0F12` | Navigation, terminal window, cards           |
| Panel           | `--color-panel`      | `#111114` | Secondary UI panels                          |
| Raised surface  | `--surface-raised`   | `#16161A` | Drafts, inputs, selected panels              |
| Primary emerald | `--primary`          | `#10B981` | Main CTA, active controls                    |
| Accent emerald  | `--accent`           | `#34D399` | Wordmark accent, highlights, terminal output |
| Mint            | `--mint`             | `#6EE7B7` | Soft highlight; use sparingly                |
| Main text       | `--foreground`       | `#FAFAFA` | Headlines and primary content                |
| Secondary text  | `--muted-foreground` | `#A1A1AA` | Supporting copy                              |
| Dim text        | `--dim`              | `#71717A` | Timestamps and quiet metadata                |
| Border          | `--border`           | `#27272A` | Card and input outlines                      |
| Strong border   | `--border-strong`    | `#3F3F46` | Hover/focus-adjacent details                 |
| Success         | `--success`          | `#4ADE80` | Completed/published states                   |
| Warning         | `--warning`          | `#FBBF24` | Review-needed or sample labels               |
| Destructive     | `--destructive`      | `#F87171` | Errors only                                  |
| Info            | `--info`             | `#60A5FA` | LinkedIn/info accents                        |

**Color balance:** Keep most frames dark neutral. Emerald is the action signal, not a background wash. Use status colors only to communicate status. Keep body text high contrast and avoid long copy in dim gray.

## Typography

- **UI and headlines:** Inter, falling back to the system sans-serif stack.
- **Code, terminal, and IDs:** JetBrains Mono, falling back to the system monospace stack.
- Use compact, semibold headings with slightly tight tracking. Keep paragraphs relaxed and readable.
- For video, use sentence case and short lines. Use monospace only for terminal commands, commit messages, and machine output.
- Suggested screen hierarchy: 12–13 px metadata, 14–16 px body/UI, 24–32 px section titles, 48–64 px hero headlines. Scale to the frame and preserve legibility on mobile.

## UI building blocks

- **Cards:** 1 px `#27272A` border, `12 px` radius, dark surface; use a raised surface only for the selected or nested content.
- **Buttons:** 8–12 px radius. Primary actions use `#10B981` with dark text (`#04130D`); secondary actions use a quiet border and foreground text.
- **Inputs:** Raised dark surface, subtle border, readable placeholder, emerald focus ring.
- **Badges:** Small, quiet pills. Use platform color as a restrained label, not a large block.
- **Icons:** Simple 16–20 px outline icons. Use emerald to call attention to the current step.
- **Spacing:** Use an 8 px rhythm where possible. Give draft text and terminal output enough breathing room.
- **Shadows and glow:** Low contrast. Use a soft emerald glow only for a hero or active moment, not on every card.

## Motion and editing language

- Use quick, deliberate transitions: approximately 150–250 ms, with a gentle ease-out.
- Reveal UI in the order the user experiences it: commit → analysis → question → draft → approval.
- Animate terminal output by line, not by rapidly typing every character. Pause on the meaningful command/tag.
- Use a subtle emerald cursor/pulse to guide the eye. Keep the rest of the interface still.
- Show a real approval action before any “published” state. Do not depict automatic publishing as the default.
- Respect reduced motion in product demos; avoid strobing, glitch effects, and fast zooms that make text unreadable.

## Product story and approved messaging

### The workflow

1. Add `[post]` to a commit message.
2. Push as usual.
3. CommitDev reads the relevant commits and diff, and asks a question when context is missing.
4. Review and edit the draft in the terminal or web app.
5. Approve before publishing.

### Trust points worth showing

- Nothing publishes without approval by default.
- Users can edit the draft.
- Private-repository content is handled with privacy safeguards.
- Credentials are encrypted server-side.

### Keep claims grounded

- Say “drafts a post from your commits,” not “writes perfect posts.”
- Say “asks when context is missing,” not “understands everything automatically.”
- Do not show credentials, real customer data, private code, or a real user's repository name in a promotional capture.
- Avoid implying that publishing is available without the destination platform's own account, permissions, or plan requirements.

## Promotional video template

Use this as a 30-second master. Frame the UI in the center so it can be cropped to 9:16, 1:1, and 16:9.

| Time   | Picture / UI                                                                                      | Voiceover or on-screen copy                                                       |
| ------ | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 0–3s   | Dark screen. A cursor blinks; a short commit appears.                                             | **VO:** “You shipped the fix. Did anyone hear about it?”                          |
| 3–7s   | Show `git commit -m "Fix session expiry [post]"`, then `git push`. Highlight `[post]` in emerald. | **On-screen:** “Keep your workflow.”                                              |
| 7–12s  | Terminal-style progress: “Reading 3 commits…” then one concise question.                          | **VO:** “Tag a commit. CommitDev finds the story—and asks when it needs context.” |
| 12–19s | Cut to a polished draft card. Show a short, editable post and an understated platform badge.      | **VO:** “It turns the work into a draft you can actually make your own.”          |
| 19–24s | Cursor edits one line, then selects **Approve & Publish**.                                        | **On-screen:** “You review. You approve.”                                         |
| 24–27s | Brief status change to “Published,” then return to the product overview.                          | **VO:** “Nothing goes out until you say so.”                                      |
| 27–30s | CommitDev wordmark, emerald terminal cursor, CTA.                                                 | **VO / On-screen:** “Keep shipping. Tell the story. Get started with `cdv init`.” |

### Audio and pacing

- Start with a quiet keyboard/terminal sound; keep effects subtle and brief.
- Use a warm, confident voice. Avoid exaggerated “AI magic” language.
- Let the `[post]` tag, question, draft, and approval each remain readable for at least a beat.
- Keep music low enough that narration and UI cues remain clear.

## Quick visual checklist

- Dark zinc/charcoal base; emerald for action and brand emphasis.
- White headline, muted supporting copy, monospace only for developer artifacts.
- One focal action per scene.
- UI corners consistently rounded; borders subtle and crisp.
- Show the human review/approval step.
- No invented controls, fake analytics, exposed secrets, or unreadable tiny UI.





