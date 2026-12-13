# Melodi: first-use UI audit

Audited the GitHub Pages release from `db758991` and the unchanged UI at
`d706b3b` in Chromium 153. This is a synthetic task walkthrough, not a
user study or an accessibility conformance claim.

## What got in the way

- Ideas asked people to read duplicate instructions before making a sound.
  On 360×740 the piano started at y=842, below the dock at y=652. On
  390×844 it started at y=800, below the dock at y=756. Neither initial
  viewport showed a complete white key.
- Opening Edit from Irama on a nonempty phone project could leave Select
  active with no obvious Draw control. A blank Edit grid can already begin
  drawing on the first gesture; the missing affordance applies especially
  after returning to a project. A blank Score also gave no clear way to
  enter the first note.
- The drum grid still exposes individual cells as Tab stops (288 at the
  default snap in the audited empty view), and arrow keys did not move
  between cells. This is a separate keyboard navigation follow-up, not
  addressed by changing onset, copy, or layout.

## Reference patterns

- [Ableton Learning Music](https://learningmusic.ableton.com/) puts playable
  patterns before explanation. Apply that principle to Record and Try a
  sample: give both an obvious place beside playable keys.
- [Chrome Music Lab Song Maker](https://blog.google/products-and-platforms/products/education/simple-music-making-everyone/)
  makes listening and remixing immediately available across devices. Keep a
  sample playable without adding it to the song until the user chooses to.
- [Flat's note entry](https://help.flat.io/en/music-notation-software/inputting-your-first-notes/)
  uses an explicit touch note-entry mode. Keep Select and Draw understandable
  and avoid writing notes from the mode switch itself.
- [W3C's grid pattern](https://www.w3.org/WAI/ARIA/apg/patterns/grid/)
  is a reference for fewer Tab stops and arrow navigation, not a reason to
  add grid roles without implementing their behavior.

Use these interaction patterns, not their assets or branding. Preserve
Melodi's theme, song format, and advanced controls.
