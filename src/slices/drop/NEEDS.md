# drop needs

- The Tauri `http` plugin must allow any `https://` URL (the site, its inner pages, CSS, robots.txt, rival home pages). Only tried through the dev bridge.
- `HttpRequest` takes no `signal`, so Stop cannot cancel a page that is still loading; the run drops it and the request ends on its own `timeoutMs`.
