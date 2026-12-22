---
title: Privacy
description: What this site collects, why and for how long.
lede: What this site collects, why and for how long.
rows:
  head:
    - [What, Why, How long]
  collected:
    - ["Server logs, kept by Cloudflare", Keep the site secure and running, "[Set by Cloudflare](https://www.cloudflare.com/privacypolicy/)"]
    - [Page counts, See what people read, "Kept by Cloudflare, with no cookies, for six months"]
    - ["Your light or dark theme choice, in your browser's storage", Show the theme you picked on your next visit, Until you clear your browser's data. It never leaves your browser]
    - ["A private gallery link you open, in your browser's storage", Open your gallery again from Studio, "Until you use Forget on this browser or clear your browser's data"]
    - ["A cookie for each private gallery link you open", "Let your browser load that gallery's photos. It goes only to this site's gallery addresses", "30 days from your last visit, or until the link expires if that's sooner"]
    - ["Your choices on a recipe, in your browser's storage", "Keep your scale, units and swaps, and the recipes, steps and timers in your cooking dock", Until you clear your browser's data. They never leave your browser]
strings:
  fonts: The fonts are served from this site, not from a font service.
  search: Search runs in your browser. What you type isn't sent anywhere.
  map: The map is drawn by this site, so no map company sees your visit.
---

## Who else sees a visit

- **Cloudflare Workers** hosts the site, so it sees each page request: your IP address and browser. It also checks private gallery and share links. A share link's address is in Cloudflare's edge logs, like any page's address; the Worker keeps no logs of its own. A gallery link from me keeps its key out of them.
- **Cloudflare Web Analytics** counts page views without cookies and without tracking you across sites. It never runs on a private gallery or share page.
- **Cloudflare R2** serves the photos and films, and sees the same when one loads.
- **YouTube** serves the thumbnail on every video card, so it sees the same when a page with a video loads. The player loads from YouTube's privacy-enhanced domain, and only after you press play.
