---
title: Privacy
description: What this site collects, why and for how long.
kicker: Engineer · Builder · Maintainer
lede: What this site collects, why and for how long.
rows:
  head:
    - [What, Why, How long]
  collected:
    - ["Server logs, kept by GitHub", Keep the site secure and running, "[Set by GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)"]
    - [Page counts, See what people read, "Kept by Cloudflare, with no cookies, for six months"]
    - ["Your light or dark theme choice, in your browser's storage", Show the theme you picked on your next visit, Until you clear your browser's data. It never leaves your browser]
    - ["A private gallery link you open, in your browser's storage", Open your gallery again from Your photos, "Until you use Forget on this browser or clear your browser's data"]
strings:
  fonts: The fonts are served from this site, not from a font service.
---

## Who else sees a visit

- **GitHub Pages** hosts the site, so it sees each page request: your IP address and browser.
- **Cloudflare Web Analytics** counts page views without cookies and without tracking you across sites.
- **Cloudflare R2** serves the photos and films, and sees the same when one loads.
- **Cloudflare Workers** checks private gallery and share links, and sees the same when a private gallery or one of its photos loads. A share link's address is in its request logs, like any page's address. A gallery link from Mark keeps its key out of them.
- **YouTube** serves the thumbnail on every video card, so it sees the same when a page with a video loads. The player loads from YouTube's privacy-enhanced domain, and only after you press play.
