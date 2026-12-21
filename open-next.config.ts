// Adapter settings for running the Next.js build on Cloudflare Workers, which
// is what Webflow Cloud runs. The defaults are enough: every page here is
// rendered per request, so no cache bindings are needed.

import { defineCloudflareConfig } from "@opennextjs/cloudflare";

export default defineCloudflareConfig();
