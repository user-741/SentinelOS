# SentinelOS design

SentinelOS is a work tool for people who look after other people's computers. It should feel calm, exact and dependable, like good Windows administration software, not like a template.

## Brand

- **Mark:** two corner brackets keeping one machine (the amber square) in view. Source files are in `desktop/brand`: `mark.svg` for 48 px and up, `mark-32.svg` and `mark-16.svg` hand-drawn for small sizes, `mark-mono.svg` for use on a colour. Run `npm run desktop:icons` after changing them.
- **Name:** SentinelOS, one word, capital S and OS.
- **Colours:** navy `#14243F` (app icon, sidebar, sign-in), signal amber `#F0A429` (only in the mark and the active navigation marker), Sentinel blue for actions and links.

## Type

IBM Plex Sans for everything, IBM Plex Mono only for things people copy: IP addresses, IDs, paths, commands. Body text is 14 px, tables and controls 13 to 13.5 px, page titles 22 px. Numbers use tabular figures.

## Colour

Light theme by default with warm neutrals; dark theme follows Windows or the switch in the top bar. All colours are tokens in `src/app/globals.css`; components never use raw colour values.

- Blue means "you can act here". One primary button per area.
- Green, amber and red only mean status. A number is coloured only when it needs action.
- No gradients, glows or coloured shadows.

## Layout

- Pages start with a title, one plain sentence and the page's actions, above a rule.
- Group related figures in one summary strip instead of a grid of separate cards.
- Lead with what needs doing. The overview opens with "Needs attention", ordered by urgency, each line linking to the list that fixes it.
- Tables are the default way to show many things. Rows are 36 to 44 px.
- Corners are 4 to 6 px. Panels have a hairline border and no shadow; only dialogs float.

## Writing

Plain, specific and short. Say what happened and what to do next ("Protection is off on 3 PCs", "Show PCs"), never "Unlock insights". Sentence case everywhere, no all-caps labels, no exclamation marks, no emoji.

## Checklist for new screens

- [ ] Uses tokens and primitives, no new colours or font sizes
- [ ] One primary action
- [ ] Empty state says what will appear and how to make it appear
- [ ] Works in light and dark, at 390 px wide, and with the keyboard
- [ ] Passes the axe-core scan (WCAG 2.1 AA)
