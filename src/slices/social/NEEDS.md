# What social needs from the spine

- A hosted video URL for Studio's MP4s. Buffer only takes media by public URL, so Instagram, TikTok and YouTube Posts can't go out until a Draft's `payload.videoUrl` points at a hosted file (an upload step or a share link the spine owns).
- Nothing else is blocking. The dev platform's `openUrl` uses `window.open`, which is fine for "Open it in X".
