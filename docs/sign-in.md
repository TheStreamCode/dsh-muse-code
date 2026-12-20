# Sign-in plumbing

DSH 0.3.0-rc.4 exposes no generic Remote method for starting a provider OAuth flow,
so the Settings page cannot call the authorization seam directly. The bundle
therefore registers exact local Web routes on the Host's own HTTP server:

- `POST /muse-code/login` starts the sign-in and answers with the code and the
  Meta URL;
- `GET /muse-code/status` reports `pending`, `authorized`, `failed`, or `idle`,
  which is what lets the **Muse Code OAuth** settings page flip to **Signed in**
  without a reload.

Both routes are authenticated by the Host Web server and accept only the owner
principal. Anonymous requests and non-owner Peers receive 403, and the routes
send no cross-origin allow headers.

`GET /muse-code/login` is a side-effect-free page. Loading it reads the status
and either adopts a sign-in that is already running (showing its code and Meta
link) or offers an explicit **Start sign-in** button, which POSTs to the login
route. A navigation therefore cannot start a device flow on its own: browser
prefetching and two open tabs cannot race two attempts for the same credential.

DSH allows one authorization attempt per credential. A second start while one
runs is answered with `409` (`reason: "busy"`) and leaves the first attempt
untouched; it is never cancelled, replaced, or overwritten. The page stops its
own status timer when it is closed or navigated away. The running flow itself
is owned by DSH and continues until Meta approves, the user cancels it, or the
device code expires, so a later start in that window reports "busy" until the
flow settles.

The Settings page calls both routes with same-origin, document-relative URLs.
In Desktop the page is served from `dsh-app://app` and its app protocol handler
forwards the request to the Host with the session cookie; a direct fetch to
the loopback origin would be cross-origin and the Host's origin fence would
refuse it. Served Web pages use their own HTTP origin.

The `/muse-login` command runs the same flow and waits for Meta's confirmation
before answering, so the chat shows the final state instead of leaving the
prompt waiting. The **Settings → Muse Code OAuth** page calls the two routes
above and falls back to that command when its origin cannot reach the Host.
The page states and actions are documented in
[settings-page.md](settings-page.md).

The credential lives in the DSH credential store as the `llm-pi-ai/meta`
record. It is never written to `cordis.patch.yml`, which carries only the
route's display name and its model list.
