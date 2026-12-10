# Pending Dashboard (Classic Service & Maintenance)

```
wrangler.jsonc        Cloudflare settings (web files are served from ./public)
worker.js             Cloudflare Worker: /api/data, /api/overtime, /api/chat (do not move)
server.js             Local test server (node server.js)
functions/api/        Older Pages Function (kept for reference)
data.js, data.mjs     Older data helpers (kept)
public/               Everything the browser loads
  index.html
  css/                styles.css, overtime.css, assess.css, notice.css, techprod.css, revenue.css, chat.css
  js/                 app.js, target.js, overtime.js, revenue.js, assess.js, notice.js, techprod.js, chat.js
  img/                logo.png, top.png
```

Upload a changed file into the same folder it lives in (open the folder on GitHub, then Add file > Upload files).
